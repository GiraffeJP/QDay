// registrar-sim — fund administrator simulator (doc/overview.md, Participants).
// It stands for the off-chain register: it holds REGISTRAR_KEY, keeps an in-memory register,
// signs attestations and serves a read-only register endpoint from which the relayer pulls proofs.
//
// Scaffold: routes exist; actions return 501 Not Implemented.
// Environment: REGISTRAR_KEY (.env, never committed), RPC_URL, REGISTRAR_SIM_PORT.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

const PORT = Number(process.env.REGISTRAR_SIM_PORT ?? 8787);

/** Action endpoints (all 501 while this is a scaffold). */
const ACTIONS: Record<string, string> = {
  "POST /register/ratify": "ratify a transfer (choose effectiveAt, sign the attestation)",
  "POST /register/veto": "veto; after the deadline the opener cancels",
  "POST /register/heartbeat": "send a confirmation heartbeat (same holder, later effectiveAt)",
  "POST /register/stop": "stop responding: heartbeats and ratifications stop, the head turns STALE",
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
      // Read-only register (scaffold: empty list). The relayer polls it for attestations and proofs.
      return send(res, 200, { entries: [] });
    default: {
      const todo = ACTIONS[route];
      if (todo) return send(res, 501, { error: "scaffold: not implemented", route, todo });
      return send(res, 404, { error: "not found", route });
    }
  }
});

server.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EADDRINUSE") {
    console.error(`[registrar-sim] port ${PORT} is in use (set REGISTRAR_SIM_PORT)`);
    process.exit(1);
  }
  throw err;
});

server.listen(PORT, () => {
  console.log(`[registrar-sim] http://localhost:${PORT} — scaffold: routes exist, actions not implemented`);
  console.log("[registrar-sim] TODO: in-memory register, attestation signing with REGISTRAR_KEY, heartbeat cron, stop mode");
});
