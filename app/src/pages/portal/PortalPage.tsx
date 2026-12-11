import { CallDuePanel } from "./CallDuePanel";
import { ClaimPanel } from "./ClaimPanel";
import { ReceiptCompare } from "./ReceiptCompare";

/** LP Portal — limited partners: positions (confirmed and in flight shown apart), claim distributions, pay capital calls, transfer. */
export function PortalPage() {
  return (
    <section>
      <h1>LP Portal</h1>
      <ClaimPanel />
      <CallDuePanel />
      <ReceiptCompare />
    </section>
  );
}
