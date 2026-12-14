import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// En desarrollo, todo lo que no es la página se lo pide al servidor de Python (python app.py en el 8080)
const api = "http://localhost:" + (process.env.API_PORT || 8080);
export default defineConfig({
  plugins: [react()],
  server: { proxy: Object.fromEntries(["/api", "/foto", "/stream.mjpg", "/skyline.svg", "/album", "/dijkstra.jpg"].map((p) => [p, api])) },
});
