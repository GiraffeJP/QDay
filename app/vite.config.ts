import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// 開發時 /registrar-sim 代理到本機 registrar-sim（pnpm --filter @fund/registrar-sim dev）。
// compose 環境改用 VITE_SIM_URL 指向服務名（見 compose.yaml）。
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
