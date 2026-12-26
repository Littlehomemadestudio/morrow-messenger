import { useEffect, useMemo, useRef, useState } from "react";
import { CallOverlay } from "./Call.jsx";

// Visual-development harness for the call screen. Rendered INSTEAD of the app
// only when the build sets VITE_CALL_PREVIEW=1; production builds never
// include it. It mounts CallOverlay with canned state and canvas-generated
// media streams so the incoming / voice / video surfaces can be inspected
// without two real devices.

function fakeCamera(hue) {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 480;
  const ctx = canvas.getContext("2d");
  let frame = 0;
  const draw = () => {
    frame += 1;
    ctx.fillStyle = "hsl(" + hue + ", 62%, " + (34 + 6 * Math.sin(frame / 24)) + "%)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.beginPath();
    ctx.arc(canvas.width / 2, canvas.height / 2, 150, frame / 40, frame / 40 + Math.PI * 1.55);
    ctx.lineTo(canvas.width / 2, canvas.height / 2);
    ctx.fillStyle = "hsl(" + hue + ", 75%, 55%)";
    ctx.fill();
  };
  const stream = canvas.captureStream(24);
  const timer = setInterval(draw, 1000 / 24);
  stream.__stopPreview = () => clearInterval(timer);
  return stream;
}

const noop = () => {};

export default function CallPreview() {
  const [ui, setUi] = useState({ status: "idle" });
  const [badgeMode, setBadgeMode] = useState(true);
  const streams = useRef(null);

  useEffect(() => {
    document.documentElement.classList.toggle("z-badge-clearance", badgeMode);
  }, [badgeMode]);

  useEffect(() => () => { if (streams.current) streams.current.forEach((s) => s.__stopPreview && s.__stopPreview()); }, []);

  const show = (next) => {
    if (!streams.current) streams.current = [fakeCamera(140), fakeCamera(80)];
    const [remote, local] = streams.current;
    const stamp = Date.now();
    setUi(next({ remote, local, stamp }));
  };

  const states = useMemo(() => ({
    incoming: ({ remote }) => ({ status: "incoming", callId: "p1", video: true, peerName: "Ava Bennett", peerAvatarUrl: null, muted: false, camOn: true, localStream: null, remoteStream: remote, note: null }),
    voice: ({ remote, stamp }) => ({ status: "active", callId: "p2", video: false, peerName: "Ava Bennett", peerAvatarUrl: null, muted: false, camOn: false, localStream: null, remoteStream: remote, startedAt: stamp - 79000, note: null }),
    video: ({ remote, local, stamp }) => ({ status: "active", callId: "p3", video: true, peerName: "Ava Bennett", peerAvatarUrl: null, muted: false, camOn: true, localStream: local, remoteStream: remote, startedAt: stamp - 19000, note: null }),
    ended: ({ stamp }) => ({ status: "ended", callId: "p4", video: true, peerName: "Ava Bennett", peerAvatarUrl: null, muted: false, camOn: true, localStream: null, remoteStream: null, startedAt: stamp - 143000, endedAt: stamp, note: null, duration: 143 })
  }), []);

  return <div style={{ minHeight: "100dvh", background: "#f4f7f1" }}>
    <div style={{ position: "fixed", bottom: 110, left: 8, zIndex: 200, display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-start" }}>
      {Object.keys(states).map((key) => (
        <button key={key} onClick={() => show(states[key])} style={{ padding: "6px 10px", borderRadius: 8, border: "1px solid #c9d8c9", background: "#fff", fontWeight: 600, fontSize: 12 }}>
          {key}
        </button>
      ))}
      <button onClick={() => setUi({ status: "idle" })} style={{ padding: "6px 10px", borderRadius: 8, border: "1px solid #c9d8c9", background: "#fff", fontWeight: 600, fontSize: 12 }}>idle</button>
      <button onClick={() => setBadgeMode((v) => !v)} style={{ padding: "6px 10px", borderRadius: 8, border: "1px solid #c9d8c9", background: badgeMode ? "#1c2a20" : "#fff", color: badgeMode ? "#fff" : "#1c2a20", fontWeight: 600, fontSize: 12 }}>
        badge clearance: {badgeMode ? "on" : "off"}
      </button>
    </div>
    <CallOverlay ui={ui} onAnswer={noop} onDecline={noop} onHangup={noop} onToggleMute={noop} onToggleCamera={noop} onClose={noop} />
  </div>;
}
