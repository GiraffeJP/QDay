export function RegisterClock({ timestamp }: { timestamp?: bigint }) {
  if (timestamp === undefined) return <div className="clock">Register head unavailable</div>;
  const time = new Date(Number(timestamp) * 1000).toISOString();
  return <div className="clock">Register head <time dateTime={time}>{time}</time></div>;
}
