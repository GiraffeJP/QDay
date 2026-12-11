import { useState } from "react";
import { Badge } from "../../components/Badge";
import { ChainClock } from "./ChainClock";
import { DisputeWindow } from "./DisputeWindow";
import { RegisterClock } from "./RegisterClock";
import { classifyEntry, useProjectionHistory } from "./useProjectionHistory";

export function TimelinePage() {
  const [tokenId, setTokenId] = useState(1n);
  const { snapshot, loading, error } = useProjectionHistory(tokenId);
  const entries = snapshot?.entries ?? [];

  return (
    <section>
      <h1>Timeline</h1>
      <label>
        Fund unit{" "}
        <select value={tokenId.toString()} onChange={(event) => setTokenId(BigInt(event.target.value))}>
          {[1, 2, 3, 4].map((id) => <option key={id} value={id}>#{id}</option>)}
        </select>
      </label>
      {loading && <p role="status">Reading the register…</p>}
      {error && <p role="alert">{error}</p>}
      {snapshot && (
        <>
          <div className="clocks">
            <ChainClock timestamp={snapshot.chainTime} />
            <RegisterClock timestamp={entries.at(-1)?.effectiveAt} />
          </div>
          <DisputeWindow gap={snapshot.gap} />
          <h2>Recent register entries</h2>
          {entries.length === 0 && <p>This fund unit has no register entries.</p>}
          {entries.length > 0 && (
            <ol reversed start={Number(entries.at(-1)?.version)}>
              {[...entries].reverse().map((entry) => (
                <li className="panel" key={entry.version.toString()}>
                  <Badge kind={classifyEntry(entry)} />{" "}
                  <time>{new Date(Number(entry.effectiveAt) * 1000).toISOString()}</time>
                  <div>Holder <code>{entry.holder}</code></div>
                  <div>Commitment <code>{entry.contentCommitment}</code></div>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </section>
  );
}
