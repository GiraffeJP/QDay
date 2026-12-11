import { NavLink, Route, Routes } from "react-router-dom";
import { ConsolePage } from "./pages/console/ConsolePage";
import { PortalPage } from "./pages/portal/PortalPage";
import { RegistrarPage } from "./pages/registrar/RegistrarPage";
import { TimelinePage } from "./pages/timeline/TimelinePage";

const NAV = [
  { to: "/console", label: "Fund Console" },
  { to: "/portal", label: "LP Portal" },
  { to: "/registrar", label: "Registrar Adapter" },
  { to: "/timeline", label: "Timeline" },
];

/** Four routes for the four screens in doc/overview.md (Front end); the default is Timeline (no sign-in, the auditor's view). */
export default function App() {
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
