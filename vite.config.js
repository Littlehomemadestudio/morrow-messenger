import { defineConfig } from "vite";

export default defineConfig({
  server: {
    host: "100.82.114.28",
    port: 5188,
    strictPort: true,
    allowedHosts: ["100.82.114.28"],
    proxy: {
      "/api": { target: "http://127.0.0.1:5189", changeOrigin: true },
      "/socket.io": { target: "http://127.0.0.1:5189", ws: true, changeOrigin: true }
    }
  }
});