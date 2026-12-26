import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, MicOff, Phone, PhoneCall, PhoneOff, Video, VideoOff } from "lucide-react";
import { API_BASE_URL, apiUrl } from "./network.js";

// Voice and video calls for Morrow.
// Media flows directly between the two browsers (WebRTC). Morrow's server only
// relays the signalling (offer / answer / ICE candidates) over Socket.IO and
// writes a small "call" entry into the conversation when a call ends.

const RING_TIMEOUT = 45000;      // caller gives up when nobody answers
const INCOMING_FALLBACK_TIMEOUT = 60000; // callee stops ringing even if events are lost
const ICE_FAILURE_WAIT = 6000;   // "disconnected" ICE state tolerated this long
const ANSWER_CONNECT_TIMEOUT = 15000;    // ICE must connect this long after answering
const SOCKET_FAILSAFE = 15000;   // socket down this long during a call ends it
const MAX_RESTARTS = 3;

async function callApi(path) {
  const response = await fetch(apiUrl(path), { credentials: API_BASE_URL ? "include" : "same-origin", signal: AbortSignal.timeout(8000) });
  const result = response.status === 204 ? {} : await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Something went wrong.");
  return result;
}

function initials(name = "") { return name.split(/\s+/).slice(0, 2).map((part) => part[0] || "").join("").toUpperCase() || "?"; }
function avatarColor(name = "") { return ["sage", "blue", "peach", "lavender", "mint", "yellow"][name.split("").reduce((n, c) => n + c.charCodeAt(0), 0) % 6]; }
function fmtDuration(seconds) { const n = Math.max(0, Math.floor(seconds || 0)); return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0"); }
function newCallId() { try { return crypto.randomUUID(); } catch { return "c-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10); } }

export function useCallSystem({ socketRef, user, notify }) {
  const [ui, setUi] = useState({ status: "idle" });
  const callRef = useRef(null);
  const uiRef = useRef(ui);
  const notifyRef = useRef(notify);
  const userRef = useRef(user);
  const iceRef = useRef(null);
  const ringRef = useRef(null);
  const vibRef = useRef(null);

  useEffect(() => { uiRef.current = ui; });
  useEffect(() => { notifyRef.current = notify; userRef.current = user; });

  const patch = (partial) => setUi((current) => ({ ...current, ...partial }));
  const notifyNow = (message) => { if (message && notifyRef.current) notifyRef.current(message); };

  // ---- ring tone and vibration ----
  function ringStop() {
    const state = ringRef.current;
    if (!state) return;
    state.stopped = true;
    clearTimeout(state.timer);
    try { state.ctx.close(); } catch { /* ignore */ }
    ringRef.current = null;
  }
  function ringStart(mode) {
    ringStop();
    let ctx = null;
    try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
    const state = { ctx, timer: null, stopped: false };
    ringRef.current = state;
    const onTime = mode === "incoming" ? 2000 : 1000;
    const offTime = mode === "incoming" ? 4000 : 3000;
    const burst = () => {
      if (state.stopped || ctx.state === "closed") return;
      try {
        if (ctx.state === "suspended") ctx.resume().catch(() => {});
        const start = ctx.currentTime;
        for (const freq of [440, 480]) {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.frequency.value = freq;
          gain.gain.setValueAtTime(0, start);
          gain.gain.linearRampToValueAtTime(0.075, start + 0.04);
          gain.gain.setValueAtTime(0.075, start + onTime / 1000 - 0.04);
          gain.gain.linearRampToValueAtTime(0, start + onTime / 1000);
          osc.connect(gain).connect(ctx.destination);
          osc.start(start);
          osc.stop(start + onTime / 1000);
        }
      } catch { /* ignore */ }
      state.timer = setTimeout(burst, onTime + offTime);
    };
    burst();
  }
  function vibrateStop() {
    if (vibRef.current) { clearInterval(vibRef.current); vibRef.current = null; }
    try { navigator.vibrate && navigator.vibrate(0); } catch { /* ignore */ }
  }
  function vibrateStart() {
    if (!navigator.vibrate) return;
    vibrateStop();
    const buzz = () => { try { navigator.vibrate([600, 800, 600, 800]); } catch { /* ignore */ } };
    buzz();
    vibRef.current = setInterval(buzz, 3200);
  }

  // ---- helpers ----
  function emitAck(event, payload, timeoutMs = 8000) {
    return new Promise((resolve) => {
      const socket = socketRef.current;
      if (!socket || !socket.connected) return resolve({ ok: false, error: "Morrow is reconnecting. Try again in a moment." });
      let settled = false;
      const timer = setTimeout(() => { if (!settled) { settled = true; resolve({ ok: false, error: "The server did not respond in time." }); } }, timeoutMs);
      try {
        socket.timeout(timeoutMs).emit(event, payload, (err, response) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (err) resolve({ ok: false, error: "The server did not respond in time." });
          else resolve(response && typeof response === "object" ? response : { ok: false, error: "Unexpected server response." });
        });
      } catch (error) {
        clearTimeout(timer);
        resolve({ ok: false, error: error.message });
      }
    });
  }
  async function getIceServers() {
    if (iceRef.current) return iceRef.current;
    let servers = [{ urls: ["stun:stun.l.google.com:19302"] }];
    try {
      const result = await callApi("/api/call/config");
      if (Array.isArray(result.iceServers) && result.iceServers.length) servers = result.iceServers;
    } catch { /* fall back to default STUN */ }
    iceRef.current = servers;
    return servers;
  }
  function clearTimers(call) {
    clearTimeout(call.ringTimer);
    clearTimeout(call.iceTimer);
    clearTimeout(call.failsafeTimer);
    clearTimeout(call.answerTimeout);
    clearTimeout(call.restartTimer);
    call.ringTimer = call.iceTimer = call.failsafeTimer = call.answerTimeout = call.restartTimer = null;
  }
  function disposeCall(call) {
    clearTimers(call);
    try { call.pc && call.pc.close(); } catch { /* ignore */ }
    try { call.pc && ["icecandidate", "track", "iceconnectionstatechange", "connectionstatechange"].forEach((name) => call.pc.removeEventListener && call.pc.removeEventListener(name)); } catch { /* ignore */ }
    try { call.localStream && call.localStream.getTracks().forEach((track) => track.stop()); } catch { /* ignore */ }
    ringStop();
    vibrateStop();
  }

  // ---- state transitions ----
  function markConnected(call) {
    if (call.connected) return;
    call.connected = true;
    call.startedAt = call.startedAt || Date.now();
    ringStop();
    vibrateStop();
    clearTimers(call);
    patch({ status: "active", startedAt: call.startedAt, note: null });
  }
  function finishLocal(note) {
    const call = callRef.current;
    ringStop();
    vibrateStop();
    let duration = 0;
    if (call) { duration = call.startedAt ? Math.max(1, Math.round((Date.now() - call.startedAt) / 1000)) : 0; disposeCall(call); }
    callRef.current = null;
    setUi((current) => (current.status === "ended" ? current : { ...current, status: "ended", note: note || (duration ? "Call ended" : null), duration, endedAt: Date.now() }));
    setTimeout(() => setUi((current) => (current.status === "ended" ? { status: "idle" } : current)), 2000);
  }
  function closeSilently() {
    const call = callRef.current;
    if (call) disposeCall(call);
    callRef.current = null;
    ringStop();
    vibrateStop();
    setUi({ status: "idle" });
  }

  // ---- WebRTC wiring ----
  function wirePeer(pc, call) {
    pc.onicecandidate = (event) => {
      if (event.candidate && callRef.current === call) {
        try { socketRef.current && socketRef.current.emit("call:ice", { callId: call.callId, candidate: event.candidate }); } catch { /* ignore */ }
      }
    };
    pc.ontrack = (event) => {
      if (callRef.current !== call) return;
      const stream = event.streams && event.streams[0];
      if (!stream) return;
      call.remoteStream = stream;
      patch({ remoteStream: stream });
    };
    pc.onconnectionstatechange = () => {
      if (callRef.current !== call) return;
      if (pc.connectionState === "connected") markConnected(call);
      if (pc.connectionState === "failed") attemptRestart(call);
    };
    pc.oniceconnectionstatechange = () => {
      if (callRef.current !== call) return;
      const state = pc.iceConnectionState;
      if (state === "connected" || state === "completed") markConnected(call);
      else if (state === "failed") attemptRestart(call);
      else if (state === "disconnected") {
        if (call.iceTimer) return;
        call.iceTimer = setTimeout(() => {
          call.iceTimer = null;
          if (callRef.current !== call) return;
          if (pc.iceConnectionState === "disconnected" || pc.iceConnectionState === "failed") attemptRestart(call);
        }, ICE_FAILURE_WAIT);
      }
    };
  }
  async function attemptRestart(call) {
    if (callRef.current !== call) return;
    // Only the caller re-offers, so a restart can never collide with the
    // other side (glare-free). The callee just waits; the caller fixes it.
    if (!call.isCaller) { patch({ note: "Connection interrupted..." }); return; }
    if (call.restarts >= MAX_RESTARTS) return finishLocal("Connection lost");
    call.restarts += 1;
    patch({ note: "Reconnecting..." });
    try {
      const offer = await call.pc.createOffer({ iceRestart: true });
      await call.pc.setLocalDescription(offer);
      const ack = await emitAck("call:renegotiate", { callId: call.callId, sdp: { type: "offer", sdp: offer.sdp } }, 8000);
      if (!ack.ok) throw new Error(ack.error);
      clearTimeout(call.restartTimer);
      call.restartTimer = setTimeout(() => {
        if (callRef.current !== call || call.connected) return;
        if (call.pc.iceConnectionState !== "connected" && call.pc.iceConnectionState !== "completed") attemptRestart(call);
      }, 12000);
    } catch { finishLocal("Connection lost"); }
  }

  // ---- public actions ----
  async function start(conversation, video) {
    if (callRef.current) return notifyNow("You are already on a call.");
    if (!conversation || conversation.isGroup) return;
    const peer = (conversation.members || []).find((member) => member.id !== userRef.current?.id);
    if (!peer) return notifyNow("There is nobody to call in this conversation.");
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return notifyNow("Calling needs a secure browser connection (HTTPS) and microphone access.");
    let localStream;
    try {
      localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: video ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" } : false });
    } catch {
      return notifyNow(video ? "Camera or microphone access was not available. Check your browser permissions." : "Microphone access was not available. Check your browser permissions.");
    }
    let iceServers;
    try { iceServers = await getIceServers(); } catch { iceServers = [{ urls: ["stun:stun.l.google.com:19302"] }]; }
    const call = { callId: newCallId(), conversationId: conversation.id, peer: { id: peer.id, name: peer.name, avatarUrl: peer.avatarUrl || null }, video: !!video, isCaller: true, answered: false, connected: false, restarts: 0, localStream, pc: null, iceQueue: [] };
    call.pc = new RTCPeerConnection({ iceServers, bundlePolicy: "max-bundle", rtcpMuxPolicy: "require" });
    callRef.current = call;
    try {
      localStream.getTracks().forEach((track) => call.pc.addTrack(track, localStream));
      wirePeer(call.pc, call);
      const offer = await call.pc.createOffer();
      await call.pc.setLocalDescription(offer);
      const ack = await emitAck("call:offer", { callId: call.callId, conversationId: conversation.id, calleeId: peer.id, video: call.video, sdp: { type: "offer", sdp: offer.sdp } });
      if (!ack.ok) throw new Error(ack.error);
      setUi({ status: "outgoing", callId: call.callId, video: call.video, peerName: peer.name, peerAvatarUrl: peer.avatarUrl || null, muted: false, camOn: call.video, localStream, remoteStream: null, note: null });
      ringStart("outgoing");
      call.ringTimer = setTimeout(() => { if (callRef.current === call && !call.answered) hangup(); }, RING_TIMEOUT);
    } catch (error) {
      disposeCall(call);
      callRef.current = null;
      setUi({ status: "idle" });
      notifyNow(error.message || "The call could not be started.");
    }
  }
  async function answer() {
    const call = callRef.current;
    if (!call || call.isCaller || call.answered) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      try { socketRef.current && socketRef.current.emit("call:decline", { callId: call.callId, reason: "error" }); } catch { /* ignore */ }
      closeSilently();
      return notifyNow("Calling needs a secure browser connection (HTTPS) and microphone access.");
    }
    patch({ status: "connecting" });
    try {
      const localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: call.video ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" } : false });
      call.localStream = localStream;
      const iceServers = await getIceServers();
      call.pc = new RTCPeerConnection({ iceServers, bundlePolicy: "max-bundle", rtcpMuxPolicy: "require" });
      localStream.getTracks().forEach((track) => call.pc.addTrack(track, localStream));
      wirePeer(call.pc, call);
      await call.pc.setRemoteDescription(call.offer);
      const queued = call.iceQueue.splice(0, call.iceQueue.length);
      for (const candidate of queued) { try { await call.pc.addIceCandidate(candidate); } catch { /* skip bad candidate */ } }
      const answer = await call.pc.createAnswer();
      await call.pc.setLocalDescription(answer);
      const ack = await emitAck("call:answer", { callId: call.callId, sdp: { type: "answer", sdp: answer.sdp } });
      if (!ack.ok) throw new Error(ack.error);
      call.answered = true;
      clearTimeout(call.ringTimer);
      call.ringTimer = null;
      ringStop();
      vibrateStop();
      // Guard: if ICE already reported "connected" while the acknowledgement
      // travelled back (possible on higher-latency links), keep the active state
      // but still store the stream and control flags.
      setUi(current => current.status === "active"
        ? { ...current, localStream, muted: false, camOn: call.video }
        : { ...current, status: "connecting", localStream, muted: false, camOn: call.video, note: null });
    } catch (error) {
      try { socketRef.current && socketRef.current.emit("call:decline", { callId: call.callId, reason: "error" }); } catch { /* ignore */ }
      disposeCall(call);
      callRef.current = null;
      setUi({ status: "idle" });
      notifyNow(error.message || "The call could not be answered.");
    }
  }
  function decline(reason = "user") {
    const call = callRef.current;
    if (!call || call.isCaller) return;
    try { socketRef.current && socketRef.current.emit("call:decline", { callId: call.callId, reason }); } catch { /* ignore */ }
    finishLocal(reason === "user" ? "Declined" : "Call ended");
  }
  function hangup() {
    const call = callRef.current;
    if (!call) return;
    const wasAnswered = call.answered || call.connected;
    try { socketRef.current && socketRef.current.emit(call.isCaller && !wasAnswered ? "call:cancel" : "call:hangup", { callId: call.callId }); } catch { /* ignore */ }
    finishLocal(wasAnswered ? null : "No answer");
  }
  function toggleMute() {
    const call = callRef.current;
    if (!call || !call.localStream) return;
    const next = !uiRef.current.muted;
    call.localStream.getAudioTracks().forEach((track) => { track.enabled = !next; });
    patch({ muted: next });
  }
  function toggleCamera() {
    const call = callRef.current;
    if (!call || !call.video || !call.localStream) return;
    const next = !uiRef.current.camOn;
    call.localStream.getVideoTracks().forEach((track) => { track.enabled = next; });
    patch({ camOn: next });
  }
  function dismissEnded() { setUi((current) => (current.status === "ended" ? { status: "idle" } : current)); }

  // ---- socket events ----
  function showCallNotification(title, body, tag) {
    try {
      if ("Notification" in window && Notification.permission === "granted") {
        const notification = new Notification(title, { body, tag, requireInteraction: true });
        notification.onclick = () => { try { window.focus(); } catch { /* ignore */ } notification.close(); };
      }
    } catch { /* ignore */ }
  }
  function handleIncoming(payload) {
    if (!payload || typeof payload !== "object" || !payload.callId || !payload.offer) return;
    if (callRef.current) { try { socketRef.current && socketRef.current.emit("call:decline", { callId: payload.callId, reason: "busy" }); } catch { /* ignore */ } return; }
    const caller = payload.caller || {};
    const call = {
      callId: payload.callId, conversationId: payload.conversationId,
      peer: { id: caller.id, name: caller.name || payload.conversationName || "Someone", avatarUrl: caller.avatarUrl || null },
      video: Boolean(payload.video), isCaller: false, answered: false, connected: false, restarts: 0,
      offer: payload.offer, pc: null, localStream: null, iceQueue: []
    };
    callRef.current = call;
    setUi({ status: "incoming", callId: call.callId, video: call.video, peerName: call.peer.name, peerAvatarUrl: call.peer.avatarUrl, muted: false, camOn: call.video, localStream: null, remoteStream: null, note: null });
    ringStart("incoming");
    vibrateStart();
    showCallNotification(call.peer.name, (call.video ? "Incoming video call" : "Incoming voice call") + " · Morrow", "morrow-call-" + call.callId);
    call.ringTimer = setTimeout(() => { if (callRef.current === call && !call.answered) closeSilently(); }, INCOMING_FALLBACK_TIMEOUT);
  }
  async function handleAnswered(payload) {
    const call = callRef.current;
    if (!call || !payload || payload.callId !== call.callId || !call.isCaller || call.answered) return;
    call.answered = true;
    ringStop();
    setUi(current => current.status === "active" ? current : { ...current, status: "connecting" });
    try {
      await call.pc.setRemoteDescription(payload.sdp);
      const queued = call.iceQueue.splice(0, call.iceQueue.length);
      for (const candidate of queued) { try { await call.pc.addIceCandidate(candidate); } catch { /* skip bad candidate */ } }
      clearTimeout(call.ringTimer);
      call.ringTimer = null;
      call.answerTimeout = setTimeout(() => {
        if (callRef.current === call && !call.connected) attemptRestart(call);
      }, ANSWER_CONNECT_TIMEOUT);
    } catch {
      try { socketRef.current && socketRef.current.emit("call:hangup", { callId: call.callId }); } catch { /* ignore */ }
      finishLocal("Connection failed");
    }
  }
  function handleRemoteIce(payload) {
    const call = callRef.current;
    if (!call || !payload || payload.callId !== call.callId || !payload.candidate) return;
    if (call.pc && call.pc.remoteDescription) { try { call.pc.addIceCandidate(payload.candidate).catch(() => {}); } catch { /* ignore */ } }
    else call.iceQueue.push(payload.candidate);
  }
  async function handleRemoteRenegotiate(payload) {
    const call = callRef.current;
    if (!call || !payload || payload.callId !== call.callId || !payload.sdp) return;
    try {
      await call.pc.setRemoteDescription(payload.sdp);
      const answer = await call.pc.createAnswer();
      await call.pc.setLocalDescription(answer);
      try { socketRef.current && socketRef.current.emit("call:renegotiate-answer", { callId: call.callId, sdp: { type: "answer", sdp: answer.sdp } }); } catch { /* ignore */ }
    } catch { finishLocal("Connection lost"); }
  }
  async function handleRenegotiateAnswer(payload) {
    const call = callRef.current;
    if (!call || !payload || payload.callId !== call.callId || !payload.sdp) return;
    try { await call.pc.setRemoteDescription(payload.sdp); patch({ note: null }); }
    catch { finishLocal("Connection lost"); }
  }
  const attach = useCallback((socket) => {
    if (!socket) return;
    socket.on("call:incoming", handleIncoming);
    socket.on("call:answered", handleAnswered);
    socket.on("call:declined", () => finishLocal("Declined"));
    socket.on("call:canceled", () => { if (callRef.current && !callRef.current.isCaller) finishLocal(null); });
    socket.on("call:ended", () => finishLocal("Call ended"));
    socket.on("call:expired", () => finishLocal("No answer"));
    socket.on("call:taken", () => { const call = callRef.current; if (call && !call.answered && !call.connected) closeSilently(); });
    socket.on("call:ice", handleRemoteIce);
    socket.on("call:renegotiate", handleRemoteRenegotiate);
    socket.on("call:renegotiate-answer", handleRenegotiateAnswer);
    socket.on("disconnect", () => {
      const call = callRef.current;
      if (!call) return;
      if (call.answered || call.connected) {
        patch({ note: "Reconnecting..." });
        clearTimeout(call.failsafeTimer);
        call.failsafeTimer = setTimeout(() => {
          if (callRef.current === call && !(socketRef.current && socketRef.current.connected)) finishLocal("Connection lost");
        }, SOCKET_FAILSAFE);
      }
    });
    socket.on("connect", () => {
      const call = callRef.current;
      if (!call) return;
      clearTimeout(call.failsafeTimer);
      call.failsafeTimer = null;
      if (call.connected || call.answered) patch({ note: null });
    });
  }, []);

  useEffect(() => {
    const onUnload = () => {
      const call = callRef.current;
      if (!call) return;
      try { socketRef.current && socketRef.current.emit(call.isCaller && !call.answered ? "call:cancel" : "call:hangup", { callId: call.callId }); } catch { /* ignore */ }
    };
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      const call = callRef.current;
      if (call) {
        try { socketRef.current && socketRef.current.emit(call.isCaller && !call.answered ? "call:cancel" : "call:hangup", { callId: call.callId }); } catch { /* ignore */ }
        disposeCall(call);
        callRef.current = null;
      }
    };
  }, []);

  return { ui, attach, start, answer, decline, hangup, toggleMute, toggleCamera, dismissEnded };
}

function CallAvatar({ name = "", avatarUrl, video }) {
  return <span className={"call-avatar avatar--" + avatarColor(name) + (video ? " call-avatar--video" : "")}>
    {avatarUrl ? <img src={avatarUrl} alt="" /> : initials(name)}
  </span>;
}

export function CallOverlay({ ui, onAnswer, onDecline, onHangup, onToggleMute, onToggleCamera, onClose }) {
  const remoteVideoRef = useRef(null);
  const localVideoRef = useRef(null);
  const audioRef = useRef(null);
  const [tick, setTick] = useState(0);
  const live = ui.status === "active";
  useEffect(() => { if (!live) return; const timer = setInterval(() => setTick((value) => value + 1), 1000); return () => clearInterval(timer); }, [live]);
  useEffect(() => {
    const element = remoteVideoRef.current;
    if (element && ui.remoteStream) { element.srcObject = ui.remoteStream; try { element.play().catch(() => {}); } catch { /* ignore */ } }
  }, [ui.remoteStream, ui.status]);
  useEffect(() => {
    const element = localVideoRef.current;
    if (element && ui.localStream) { element.srcObject = ui.localStream; try { element.play().catch(() => {}); } catch { /* ignore */ } }
  }, [ui.localStream, ui.status]);
  useEffect(() => {
    const element = audioRef.current;
    if (element && ui.remoteStream && !(live && ui.video)) { element.srcObject = ui.remoteStream; try { element.play().catch(() => {}); } catch { /* ignore */ } }
  }, [ui.remoteStream, ui.status, live, ui.video]);
  // Mobile browsers and WebViews can pause remote media when the app is
  // backgrounded or the tab is restored. Resume playback the moment the
  // surface becomes visible again so a live call never stays silent.
  useEffect(() => {
    const resume = () => {
      [remoteVideoRef.current, audioRef.current, localVideoRef.current].forEach((element) => {
        if (element && element.srcObject && element.paused) { try { element.play().catch(() => {}); } catch { /* ignore */ } }
      });
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("focus", resume);
    window.addEventListener("pageshow", resume);
    return () => {
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("focus", resume);
      window.removeEventListener("pageshow", resume);
    };
  }, []);
  if (ui.status === "idle") return null;

  const duration = Math.max(0, Math.floor(((live ? Date.now() : (ui.endedAt || Date.now())) - (ui.startedAt || ui.endedAt || Date.now())) / 1000));
  const showVideoStage = live && ui.video && ui.remoteStream;
  const statusLine =
    ui.status === "incoming" ? (ui.video ? "Incoming video call" : "Incoming voice call") :
    ui.status === "outgoing" ? "Calling..." :
    ui.status === "connecting" ? (ui.note || "Connecting...") :
    ui.status === "active" ? fmtDuration(duration) :
    (ui.note || "Call ended") + (ui.status === "ended" && duration > 0 && !ui.note ? "" : "");

  const activeControls = ui.status === "active" && <>
    <button className={"call-control" + (ui.muted ? " call-control--active" : "")} aria-label={ui.muted ? "Unmute microphone" : "Mute microphone"} onClick={onToggleMute}>{ui.muted ? <MicOff size={20} /> : <Mic size={20} />}</button>
    {ui.video && <button className={"call-control" + (ui.camOn ? "" : " call-control--active")} aria-label={ui.camOn ? "Turn camera off" : "Turn camera on"} onClick={onToggleCamera}>{ui.camOn ? <Video size={20} /> : <VideoOff size={20} />}</button>}
    <button className="call-control call-control--decline" aria-label="End call" onClick={onHangup}><PhoneOff size={20} /></button>
  </>;

  return <div className={"call-overlay call-overlay--" + ui.status + (ui.video ? " call-overlay--video" : "")} role="dialog" aria-modal="true" aria-label={"Call with " + (ui.peerName || "someone")}>
    <audio ref={audioRef} autoPlay playsInline />
    {showVideoStage ? <>
      <video className="call-video-remote" ref={remoteVideoRef} autoPlay playsInline />
      <div className="call-scrim call-scrim--top" />
      <div className="call-scrim call-scrim--bottom" />
      <video className={"call-video-local" + (ui.camOn ? "" : " call-video-local--off")} ref={localVideoRef} autoPlay playsInline muted />
      <header className="call-topbar">
        <CallAvatar name={ui.peerName || "?"} avatarUrl={ui.peerAvatarUrl} />
        <span className="call-topbar-copy">
          <b>{ui.peerName || "Morrow call"}</b>
          <span>{statusLine}</span>
        </span>
      </header>
      <footer className="call-dock">
        <div className="call-controls call-controls--dock">{activeControls}</div>
      </footer>
    </> : <div className="call-stage">
      {ui.status !== "active" && <span className="call-ring-wave"><i /><i /></span>}
      {ui.status !== "active" && <CallAvatar name={ui.peerName || "?"} avatarUrl={ui.peerAvatarUrl} video={ui.video} />}
      <b className="call-peer-name">{ui.peerName || "Morrow call"}</b>
      <span className="call-status-line">{statusLine}</span>
      {ui.status === "active" && !ui.video && <span className="call-live-bars"><i /><i /><i /></span>}
      <div className="call-controls">
        {ui.status === "incoming" && <>
          <button className="call-control call-control--decline" aria-label="Decline call" onClick={onDecline}><PhoneOff size={20} /></button>
          <button className="call-control call-control--answer" aria-label={ui.video ? "Answer video call" : "Answer voice call"} onClick={onAnswer}>{ui.video ? <Video size={22} /> : <PhoneCall size={22} />}</button>
        </>}
        {(ui.status === "outgoing" || ui.status === "connecting") && <button className="call-control call-control--decline" aria-label="Cancel call" onClick={onHangup}><PhoneOff size={20} /></button>}
        {ui.status === "active" && activeControls}
        {ui.status === "ended" && <button className="call-control call-control--close" aria-label="Close call summary" onClick={onClose}><Phone size={18} /></button>}
      </div>
      {ui.status === "ended" && duration > 0 && <span className="call-ended-duration">{fmtDuration(duration)}</span>}
    </div>}
  </div>;
}
