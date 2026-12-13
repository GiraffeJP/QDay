import { useState } from "react";
import { NavLink, Route, Routes } from "react-router-dom";
import { ConsolePage } from "./pages/console/ConsolePage";
import { PortalPage } from "./pages/portal/PortalPage";
import { RegistrarPage } from "./pages/registrar/RegistrarPage";
import { TimelinePage } from "./pages/timeline/TimelinePage";
import { DEMO_MODE } from "./lib/chain";
import { currentRole, setRole, type DemoRole } from "./lib/demo";

const NAV = [
  { to: "/console", label: "Fund Console" },
  { to: "/portal", label: "LP Portal" },
  { to: "/registrar", label: "Registrar Adapter" },
  { to: "/timeline", label: "Timeline" },
];

const ROLES: { id: DemoRole; label: string }[] = [
  { id: "gp", label: "GP" },
  { id: "registrar", label: "Registrar" },
  { id: "lp-a", label: "LP-A" },
  { id: "lp-b", label: "LP-B" },
  { id: "relayer", label: "Relayer" },
];

/** Four routes for the four screens in doc/overview.md (Front end); the default is Timeline (no sign-in, the auditor's view).
 *  Demo mode adds a role switcher; everything else behaves as in live mode. */
export default function App() {
  const [role, setRoleState] = useState<DemoRole>(currentRole());

  return (
    <div className="app">
      <nav className="nav">
        {NAV.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) => (isActive ? "nav-link active" : "nav-link")}
          >
            {item.label}
          </NavLink>
        ))}
      </nav>
      {DEMO_MODE && (
        <div className="demo-bar" role="status">
          <strong>Simulation</strong> — no network calls, state lives in this tab.
          <label>
            Acting as{" "}
            <select
              value={role}
              onChange={(event) => {
                const next = event.target.value as DemoRole;
                setRole(next);
                setRoleState(next);
              }}
            >
              {ROLES.map((item) => (
                <option key={item.id} value={item.id}>{item.label}</option>
              ))}
            </select>
          </label>
        </div>
      )}
      <main>
        <Routes>
          <Route path="/" element={<TimelinePage />} />
          <Route path="/console" element={<ConsolePage />} />
          <Route path="/portal" element={<PortalPage />} />
          <Route path="/registrar" element={<RegistrarPage />} />
          <Route path="/timeline" element={<TimelinePage />} />
        </Routes>
      </main>
    </div>
  );
}
