// End-to-end call signalling test for Morrow.
// Registers two users over HTTP, connects two real Socket.IO clients, and
// walks through the full call lifecycle: offer -> incoming -> answer -> ICE ->
// hangup, plus decline, cancel, busy, offline-callee and disconnect-grace paths.
import { io } from "socket.io-client";

const BASE = process.env.TEST_BASE || "http://127.0.0.1:3000";
let failures = 0;
const results = [];
function pass(name) { results.push(["PASS", name]); console.log("PASS " + name); }
function fail(name, detail) { results.push(["FAIL", name + " :: " + detail]); failures++; console.log("FAIL " + name + " :: " + detail); }

async function api(path, { method = "GET", body, cookie } = {}) {
  const response = await fetch(BASE + path, {
    method,
    headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const setCookie = response.headers.get("set-cookie") || "";
  const token = (setCookie.match(/morrow_session=([^;]+)/) || [])[1];
  const result = await response.json().catch(() => ({}));
  return { status: response.status, cookie: token ? "morrow_session=" + token : cookie, result };
}
function connectSocket(cookie) {
  return new Promise((resolve, reject) => {
    const socket = io(BASE, { transports: ["websocket"], extraHeaders: { Cookie: cookie }, reconnection: false });
    const timer = setTimeout(() => reject(new Error("socket connect timeout")), 8000);
    socket.on("connect", () => { clearTimeout(timer); resolve(socket); });
    socket.on("connect_error", (error) => { clearTimeout(timer); reject(error); });
  });
}
function waitFor(socket, event, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout waiting for " + event)), timeoutMs);
    socket.once(event, (payload) => { clearTimeout(timer); resolve(payload); });
  });
}
function emitAck(socket, event, payload, timeoutMs = 6000) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ ok: false, error: "ack timeout " + event }), timeoutMs);
    socket.timeout(timeoutMs).emit(event, payload, (err, response) => {
      clearTimeout(timer);
      resolve(err ? { ok: false, error: "emit error " + event } : response);
    });
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = Date.now().toString(36);
const fakeSdp = (type) => ({ type, sdp: "v=0\r\no=- test " + stamp + "\r\ns=-\r\n" });
const fakeCandidate = (i) => ({ candidate: "candidate:" + i + " 1 udp 2130706431 192.168.1." + i + " 54321 typ host", sdpMid: "0", sdpMLineIndex: 0, usernameFragment: "u" + i });

async function main() {
  // ---- setup: two users, one direct conversation ----
  const alice = await api("/api/auth/register", { method: "POST", body: { name: "caller" + stamp, password: "testpassword1" } });
  const bob = await api("/api/auth/register", { method: "POST", body: { name: "callee" + stamp, password: "testpassword1" } });
  if (alice.status !== 201 || bob.status !== 201) return fail("register users", "statuses " + alice.status + "/" + bob.status);
  pass("registered two users over HTTP");

  const config = await api("/api/call/config", { cookie: alice.cookie });
  if (config.status !== 200 || !Array.isArray(config.result.iceServers) || !config.result.iceServers.length) return fail("call config", JSON.stringify(config.result).slice(0, 120));
  pass("GET /api/call/config returns iceServers (" + config.result.iceServers[0].urls.length + " STUN urls)");

  const conversation = await api("/api/conversations", { method: "POST", body: { type: "direct", memberIds: [bob.result.user.id] }, cookie: alice.cookie });
  if (conversation.status !== 201) return fail("create conversation", JSON.stringify(conversation.result));
  const conversationId = conversation.result.conversation.id;
  pass("created direct conversation");

  const aliceSocket = await connectSocket(alice.cookie);
  const bobSocket = await connectSocket(bob.cookie);
  pass("connected both socket.io clients with auth cookies");

  // ---- 1. successful answered call with ICE exchange ----
  const bobIncoming = waitFor(bobSocket, "call:incoming");
  const aliceAnswered = waitFor(aliceSocket, "call:answered");
  const bobMessage = waitFor(bobSocket, "message:new");
  const offer = await emitAck(aliceSocket, "call:offer", { conversationId, calleeId: bob.result.user.id, video: true, sdp: fakeSdp("offer") });
  if (!offer.ok) return fail("call:offer accepted", JSON.stringify(offer));
  const incoming = await bobIncoming;
  if (incoming.callId !== offer.callId || incoming.video !== true || !incoming.offer || !incoming.caller || incoming.caller.id !== alice.result.user.id) return fail("call:incoming payload", JSON.stringify(incoming).slice(0, 200));
  pass("callee received call:incoming with offer + caller info");
  const answer = await emitAck(bobSocket, "call:answer", { callId: offer.callId, sdp: fakeSdp("answer") });
  if (!answer.ok) return fail("call:answer accepted", JSON.stringify(answer));
  const answered = await aliceAnswered;
  if (!answered.sdp || answered.callId !== offer.callId) return fail("call:answered payload", JSON.stringify(answered).slice(0, 200));
  pass("caller received call:answered with SDP answer");

  const bobIce = waitFor(bobSocket, "call:ice");
  const aliceIce = waitFor(aliceSocket, "call:ice");
  aliceSocket.emit("call:ice", { callId: offer.callId, candidate: fakeCandidate(1) });
  bobSocket.emit("call:ice", { callId: offer.callId, candidate: fakeCandidate(2) });
  const iceToBob = await bobIce;
  const iceToAlice = await aliceIce;
  if (!iceToBob.candidate || !iceToAlice.candidate) return fail("call:ice relay", "candidate missing");
  pass("ICE candidates relayed both directions");

  // renegotiation (ICE restart) round-trip
  const bobRenego = waitFor(bobSocket, "call:renegotiate");
  aliceSocket.emit("call:renegotiate", { callId: offer.callId, sdp: fakeSdp("offer") });
  const renego = await bobRenego;
  if (!renego.sdp) return fail("call:renegotiate relay", JSON.stringify(renego).slice(0, 120));
  const aliceRenegoAnswer = waitFor(aliceSocket, "call:renegotiate-answer");
  bobSocket.emit("call:renegotiate-answer", { callId: offer.callId, sdp: fakeSdp("answer") });
  const renegoAnswer = await aliceRenegoAnswer;
  if (!renegoAnswer.sdp) return fail("call:renegotiate-answer relay", "missing sdp");
  pass("renegotiation round-trip relayed");

  const aliceEnded = waitFor(aliceSocket, "call:ended");
  bobSocket.emit("call:hangup", { callId: offer.callId });
  await aliceEnded;
  const message = await bobMessage;
  if (message.message.kind !== "call") return fail("call log message kind", JSON.stringify(message.message).slice(0, 200));
  let logInfo = {};
  try { logInfo = JSON.parse(message.message.content); } catch { /* unexpected */ }
  if (logInfo.type !== "video" || logInfo.status !== "answered" || !logInfo.duration) return fail("call log content", JSON.stringify(logInfo));
  pass("call:hangup -> both sides notified and 'call' message logged with duration " + logInfo.duration + "s");

  // ---- 2. decline ----
  {
    const bobIncoming2 = waitFor(bobSocket, "call:incoming");
    const aliceDeclined = waitFor(aliceSocket, "call:declined");
    const aliceLogged = waitFor(aliceSocket, "message:new");
    const offer2 = await emitAck(aliceSocket, "call:offer", { conversationId, calleeId: bob.result.user.id, video: false, sdp: fakeSdp("offer") });
    if (!offer2.ok) return fail("second call:offer", JSON.stringify(offer2));
    await bobIncoming2;
    bobSocket.emit("call:decline", { callId: offer2.callId, reason: "user" });
    const declined = await aliceDeclined;
    if (declined.callId !== offer2.callId) return fail("call:declined payload", JSON.stringify(declined));
    const logged = await aliceLogged;
    let info2 = {};
    try { info2 = JSON.parse(logged.message.content); } catch { /* unexpected */ }
    if (info2.status !== "declined" || info2.type !== "voice") return fail("declined call log", JSON.stringify(info2));
    pass("declined call -> call:declined to caller, 'declined' logged");
  }

  // ---- 3. caller cancels before answer ----
  {
    const bobIncoming3 = waitFor(bobSocket, "call:incoming");
    const bobCanceled = waitFor(bobSocket, "call:canceled");
    const aliceLogged3 = waitFor(aliceSocket, "message:new");
    const offer3 = await emitAck(aliceSocket, "call:offer", { conversationId, calleeId: bob.result.user.id, video: false, sdp: fakeSdp("offer") });
    await bobIncoming3;
    const cancelAck = await emitAck(aliceSocket, "call:cancel", { callId: offer3.callId });
    if (!cancelAck && cancelAck !== undefined) { /* cancel has no ack; server responds only to offer/answer */ }
    aliceSocket.emit("call:cancel", { callId: offer3.callId });
    await bobCanceled;
    const logged3 = await aliceLogged3;
    let info3 = {};
    try { info3 = JSON.parse(logged3.message.content); } catch { /* unexpected */ }
    if (info3.status !== "missed") return fail("cancelled call log", JSON.stringify(info3));
    pass("caller cancel -> call:canceled to callee, 'missed' logged");
  }

  // ---- 4. busy ----
  {
    const bobIncoming4 = waitFor(bobSocket, "call:incoming");
    const offer4 = await emitAck(aliceSocket, "call:offer", { conversationId, calleeId: bob.result.user.id, video: false, sdp: fakeSdp("offer") });
    if (!offer4.ok) return fail("busy setup offer", JSON.stringify(offer4));
    await bobIncoming4;
    // while ringing, Bob tries to call Alice: Alice is already in the ringing call
    const reverse = await emitAck(bobSocket, "call:offer", { conversationId, calleeId: alice.result.user.id, video: false, sdp: fakeSdp("offer") });
    if (reverse.ok) { fail("busy detection", "reverse offer was accepted but Alice is mid-call"); }
    else pass("busy detection: second offer rejected (" + (reverse.error || "").slice(0, 40) + ")");
    const bobCanceled4 = waitFor(bobSocket, "call:canceled");
    aliceSocket.emit("call:cancel", { callId: offer4.callId });
    await bobCanceled4;
  }

  // ---- 5. offline callee ----
  {
    const offlineUser = await api("/api/auth/register", { method: "POST", body: { name: "offline" + stamp, password: "testpassword1" } });
    await api("/api/conversations", { method: "POST", body: { type: "direct", memberIds: [offlineUser.result.user.id] }, cookie: alice.cookie });
    const offlineOffer = await emitAck(aliceSocket, "call:offer", { conversationId: (await api("/api/bootstrap", { cookie: alice.cookie })).result.conversations.find((c) => c.members.some((m) => m.id === offlineUser.result.user.id)).id, calleeId: offlineUser.result.user.id, video: false, sdp: fakeSdp("offer") });
    if (offlineOffer.ok) fail("offline callee rejection", "offer accepted for offline user");
    else pass("offline callee: offer rejected with '" + offlineOffer.error + "'");
  }

  // ---- 6. socket disconnect grace during an active call ----
  {
    const bobIncoming6 = waitFor(bobSocket, "call:incoming");
    const offer6 = await emitAck(aliceSocket, "call:offer", { conversationId, calleeId: bob.result.user.id, video: false, sdp: fakeSdp("offer") });
    if (!offer6.ok) return fail("grace setup offer", JSON.stringify(offer6));
    await bobIncoming6;
    const bobAnswer6 = emitAck(bobSocket, "call:answer", { callId: offer6.callId, sdp: fakeSdp("answer") });
    const aliceEnded6 = waitFor(aliceSocket, "call:ended", 35000);
    await bobAnswer6;
    pass("grace test: call answered, now disconnecting callee socket");
    bobSocket.disconnect();
    const ended6 = await aliceEnded6;
    if (ended6.reason !== "unavailable") fail("grace call:ended reason", JSON.stringify(ended6));
    else pass("callee socket dropped -> after grace, caller got call:ended (reason unavailable)");
    bobSocket.close && bobSocket.close();
  }

  // ---- 7. invalid payloads rejected ----
  {
    const bad = await emitAck(aliceSocket, "call:offer", { conversationId, calleeId: "not-a-user", video: false, sdp: fakeSdp("offer") });
    if (bad.ok) fail("invalid callee validation", "accepted nonsense");
    else pass("invalid call:offer rejected gracefully");
    const noSdp = await emitAck(aliceSocket, "call:offer", { conversationId, calleeId: bob.result.user.id });
    if (noSdp.ok) fail("missing sdp validation", "accepted empty offer");
    else pass("offer without SDP rejected");
  }

  // ---- 8. bootstrap shows the call history ----
  {
    const boot = await api("/api/bootstrap", { cookie: bob.cookie });
    const target = boot.result.conversations.find((c) => c.id === conversationId);
    const callMessages = (target.messages || []).filter((m) => m.kind === "call");
    if (callMessages.length < 3) fail("call history in bootstrap", "found " + callMessages.length + " call messages");
    else pass("call history visible in conversation bootstrap (" + callMessages.length + " entries)");
  }

  aliceSocket.disconnect();
  console.log("\n==== " + (failures ? failures + " FAILURES" : "ALL TESTS PASSED") + " ====");
  process.exit(failures ? 1 : 0);
}

main().catch((error) => { console.error("TEST CRASH:", error.message); process.exit(1); });
