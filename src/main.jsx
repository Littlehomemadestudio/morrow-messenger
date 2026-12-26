import React from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/dm-sans/400.css";
import "@fontsource/dm-sans/500.css";
import "@fontsource/dm-sans/600.css";
import "@fontsource/dm-sans/700.css";
import "@fontsource/manrope/600.css";
import "@fontsource/manrope/700.css";
import "./styles.css";
import "./call-screen.css";
import App from "./App.jsx";
import CallPreview from "./CallPreview.jsx";

// The published Morrow site injects a small "Made with Z.ai" badge pinned to
// the bottom-right corner. When that badge is on the page we lift every
// bottom-anchored surface (navigation dock, composer, toasts, call controls)
// so nothing ends up hidden underneath it. Self-hosted installs and the
// Android shell never get the badge, so they keep their original spacing.
// See the .z-badge-clearance rules at the end of call-screen.css.
(function watchSiteBadge() {
  const root = document.documentElement;
  const apply = () => root.classList.toggle(
    "z-badge-clearance",
    Boolean(document.getElementById("zcode-site-badge")) ||
      /(?:^|\.)zai-ai\.site$/i.test(window.location.hostname)
  );
  apply();
  if (document.body) new MutationObserver(apply).observe(document.body, { childList: true });
  else document.addEventListener("DOMContentLoaded", () => {
    apply();
    new MutationObserver(apply).observe(document.body, { childList: true });
  }, { once: true });
})();

const callPreview = import.meta.env.VITE_CALL_PREVIEW === "1";

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    {callPreview ? <CallPreview /> : <App />}
  </React.StrictMode>
);
