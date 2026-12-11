import type { GapView } from "@fund/shared";

export function DisputeWindow({ gap }: { gap: GapView | null }) {
  if (!gap) return <p>No open settlement.</p>;
  return (
    <div className="panel">
      <strong>Open settlement</strong>
      <div>Expected holder <code>{gap.expectedHolder}</code></div>
      <div>Opened <time>{new Date(Number(gap.openedAt) * 1000).toISOString()}</time></div>
      <div>Deadline <time>{new Date(Number(gap.deadline) * 1000).toISOString()}</time></div>
    </div>
  );
}
