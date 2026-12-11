// registrar-sim — 行政代理模擬器（doc/overview.md〈參與者〉）。
// 「名冊在鏈外」的具體化：本服務持 REGISTRAR_KEY、維護記憶體名冊、
// 簽 attestation，並掛唯讀名冊 HTTP 端點 — relayer 從這裡拉 proof。
//
// 腳手架：路由已立，動作均回 501 未實作。
// 環境變數：REGISTRAR_KEY（.env，不入庫）、RPC_URL、REGISTRAR_SIM_PORT。
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

const PORT = Number(process.env.REGISTRAR_SIM_PORT ?? 8787);

/** 動作端點（腳手架階段全部 501）。 */
const ACTIONS: Record<string, string> = {
  "POST /register/ratify": "追認轉讓（選 effectiveAt，簽 attestation）",
  "POST /register/veto": "否決；deadline 過後由開啟者取消",
  "POST /register/heartbeat": "送確認心跳（同 holder、更晚 effectiveAt 的 entry）",
  "POST /register/stop": "停止回應：心跳與追認停擺，head 轉 STALE",
};

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

const server = createServer((req: IncomingMessage, res: ServerResponse) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  const route = `${req.method ?? "GET"} ${url.pathname}`;
  switch (route) {
    case "GET /health":
      return send(res, 200, { ok: true });
    case "GET /register/entries":
      // 唯讀名冊（腳手架：空清單）。relayer 輪詢此端點拉 attestation / proof。
      return send(res, 200, { entries: [] });
    default: {
      const todo = ACTIONS[route];
      if (todo) return send(res, 501, { error: "scaffold: 未實作", route, todo });
      return send(res, 404, { error: "not found", route });
    }
  }
});

server.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EADDRINUSE") {
    console.error(`[registrar-sim] 端口 ${PORT} 已被占用（用 REGISTRAR_SIM_PORT 改埠）`);
    process.exit(1);
  }
  throw err;
});

server.listen(PORT, () => {
  console.log(`[registrar-sim] http://localhost:${PORT} — 腳手架：路由已立，動作未實作`);
  console.log("[registrar-sim] TODO: 記憶體名冊、REGISTRAR_KEY 簽 attestation、心跳 cron、停止回應");
});
