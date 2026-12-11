import { DeclareCapitalCall } from "./DeclareCapitalCall";
import { DeclareDistribution } from "./DeclareDistribution";
import { InFlightList } from "./InFlightList";

/** Fund Console — GP: open the fund, issue units, declare distributions and capital calls, watch in-flight transfers (doc/overview.md, Front end). */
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
