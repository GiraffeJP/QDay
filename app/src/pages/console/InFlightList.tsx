import { useState, type FormEvent } from "react";
import { DisputeWindow } from "../timeline/DisputeWindow";
import { useProjectionHistory } from "../timeline/useProjectionHistory";

export function InFlightList() {
  const [tokenId, setTokenId] = useState(1n);
  const { snapshot, error, loading } = useProjectionHistory(tokenId);

  function inspect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get("unit");
    setTokenId(BigInt(String(value)));
  }

  return (
    <section className="panel">
      <h2>In-flight settlement</h2>
      <form onSubmit={inspect}>
        <label>Fund unit <input name="unit" inputMode="numeric" pattern="[1-9][0-9]*" defaultValue="1" required /></label>{" "}
        <button>Inspect</button>
      </form>
      {loading && <p role="status">Reading settlement…</p>}
      {error && <p role="alert">{error}</p>}
      {snapshot && <DisputeWindow gap={snapshot.gap} />}
    </section>
  );
}
