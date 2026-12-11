import type { BadgeKind } from "@fund/shared";

const STYLE: Record<BadgeKind, { background: string; color: string }> = {
  FINAL: { background: "#e6f4ea", color: "#137333" },
  PROVISIONAL: { background: "#fef7e0", color: "#b06000" },
  STALE: { background: "#fce8e6", color: "#c5221f" },
};

/** FINAL／PROVISIONAL／STALE 徽章。跨頁共用：Timeline 的時點與 LP Portal 的池子狀態。 */
export function Badge({ kind }: { kind: BadgeKind }) {
  return (
    <span className="badge" style={STYLE[kind]}>
      {kind}
    </span>
  );
}
