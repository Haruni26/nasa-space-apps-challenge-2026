import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

// Keep API requests on the page's origin. Vite forwards them to FastAPI.
const proxy = { "/api": "http://127.0.0.1:8000" };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { proxy, watch: { ignored: ["**/.vercel/**"] } },
  preview: { proxy },
});
