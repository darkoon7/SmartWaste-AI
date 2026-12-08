import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Dev server proxies the FastAPI backend; production build is served by FastAPI itself.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api": "http://127.0.0.1:8000",
      "/ws": { target: "ws://127.0.0.1:8000", ws: true },
    },
  },
});
