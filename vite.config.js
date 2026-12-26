import { defineConfig } from "vite";

export default defineConfig({
  server: {
    host: "0.0.0.0",
    port: 5188,
    strictPort: true,
    allowedHosts: ["localhost", "127.0.0.1", "100.82.114.28"],
    proxy: {
      "/api": { target: "http://127.0.0.1:5189", changeOrigin: true },
      "/health": { target: "http://127.0.0.1:5189", changeOrigin: true },
      "/socket.io": { target: "http://127.0.0.1:5189", ws: true, changeOrigin: true }
    }
  }
});