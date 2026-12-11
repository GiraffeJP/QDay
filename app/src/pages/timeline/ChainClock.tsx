export function ChainClock({ timestamp }: { timestamp: bigint }) {
  const time = new Date(Number(timestamp) * 1000).toISOString();
  return <div className="clock">Chain time <time dateTime={time}>{time}</time></div>;
}
