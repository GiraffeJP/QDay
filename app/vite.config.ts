import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In development /registrar-sim is proxied to the local registrar-sim (pnpm --filter @fund/registrar-sim dev).
// Under Docker Compose, VITE_SIM_URL points at the service name instead (see compose.yaml).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/relayer": {
        target: "http://localhost:8788",
        rewrite: (path) => path.replace(/^\/relayer/, ""),
      },
      "/registrar-sim": {
        target: "http://localhost:8787",
        rewrite: (path) => path.replace(/^\/registrar-sim/, ""),
      },
    },
  },
});
