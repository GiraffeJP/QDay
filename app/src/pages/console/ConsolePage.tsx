import { DeclareCapitalCall } from "./DeclareCapitalCall";
import { DeclareDistribution } from "./DeclareDistribution";
import { InFlightList } from "./InFlightList";

/** Fund Console — GP：開基金、發單位、宣告分配與出資、看在途清單（doc/overview.md〈前端〉）。 */
export function ConsolePage() {
  return (
    <section>
      <h1>Fund Console</h1>
      <DeclareDistribution />
      <DeclareCapitalCall />
      <InFlightList />
    </section>
  );
}
