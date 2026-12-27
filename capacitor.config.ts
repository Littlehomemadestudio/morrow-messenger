import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "studio.littlehomemade.morrow",
  appName: "Morrow",
  webDir: "dist",
  // The Android package is a thin remote-web app shell. The website owns
  // the UI and all application data; no bundled React screen is shown.
  server: {
    url: "https://morrow-messenger-qk6e.zai-ai.site/",
    androidScheme: "https",
    cleartext: false,
    allowNavigation: ["morrow-messenger-qk6e.zai-ai.site"]
  },
  android: {
    allowMixedContent: false,
    backgroundColor: "#f4f7f1"
  }
};

export default config;
