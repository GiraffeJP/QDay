import { CallDuePanel } from "./CallDuePanel";
import { ClaimPanel } from "./ClaimPanel";
import { ReceiptCompare } from "./ReceiptCompare";

/** LP Portal — 合夥人：部位（已確認與在途分開顯示）、認領分配、繳出資、轉讓。 */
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
