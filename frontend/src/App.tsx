import { useFogChain } from "./useFogChain";

import { Recovery, Progress } from "./components/Recovery";
import { WinterVillage } from "./components/WinterVillage";
import { OperationsOverview } from "./components/OperationsOverview";
import { OpeningPanel } from "./components/OpeningPanel";
import { ConnectionPanel } from "./components/ConnectionPanel";

import { ComparisonSection } from "./components/ComparisonSection";
import { PlanReview } from "./components/PlanReview";
import { Insights } from "./components/Insights";
import { ApprovalDialog } from "./components/ApprovalDialog";

export default function App() {
  const controller = useFogChain();
  const {
    setMode,
    winter,
    reduceMotion,
    connection,
    session,
    scenario,
    missionStarted,
  } = controller;
  return (
    <div
      className={`app-shell ${winter ? "winter" : "operations"}${reduceMotion ? " app-shell--reduced-motion" : ""}`}
    >
      <header className="topbar">
        <a
          className="brand-lockup"
          href="#top"
          aria-label="FogChain dispatch room home"
        >
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 34 34">
              <path
                d="M17 3 29 10v14L17 31 5 24V10Z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
              />
              <path
                d="M17 8v18M8 13l18 10M26 13 8 23"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.2"
                opacity=".8"
              />
              <circle cx="17" cy="17" r="3" fill="#dfb769" />
            </svg>
          </span>
          <span>
            <strong>FOGCHAIN</strong>
            <small>{winter ? "WINTER DISPATCH ROOM" : "OPERATIONS"}</small>
          </span>
        </a>
        <nav className="mode-switch" aria-label="Visual mode">
          <button
            type="button"
            aria-pressed={!winter}
            onClick={() => setMode("operations")}
          >
            Operations
          </button>
          <button
            type="button"
            aria-pressed={winter}
            onClick={() => setMode("christmas")}
          >
            Christmas
          </button>
        </nav>
        <div className="topbar-actions">
          <span className={`connection-chip connection-chip--${connection}`}>
            <span className="status-dot" />
            {connection === "online"
              ? "API connected"
              : connection === "needs-auth"
                ? "JWT required"
                : connection === "checking"
                  ? "Connecting"
                  : "API offline"}
          </span>
        </div>
      </header>

      <main
        id="top"
        className={
          session ? "working" : winter && !missionStarted ? "welcome" : "setup"
        }
      >
        {!winter && !session && (
          <div className="ops-heading">
            <div>
              <p className="eyebrow">NETWORK PLANNING / RECOVERY</p>
              <h1>Dispatch workspace</h1>
            </div>
            <span>Decision support only · No vehicle dispatch</span>
          </div>
        )}
        {session && (
          <>
            <h1 className="reader">Shipment recovery workspace</h1>
            <Progress controller={controller} />
          </>
        )}
        {winter && missionStarted && !session && (
          <h1 className="reader">Choose your mission</h1>
        )}
        <section
          className={`hero-layout${session ? " hero-layout--active" : ""}`}
        >
          {winter ? (
            <WinterVillage controller={controller} />
          ) : (
            <OperationsOverview controller={controller} />
          )}
          {(!winter || missionStarted || session) && (
            <aside className="control-deck" aria-label="Planning controls">
              <OpeningPanel controller={controller} />
            </aside>
          )}
        </section>
        {session && scenario && <Recovery controller={controller} />}
        <ConnectionPanel controller={controller} />
        {session && scenario && (
          <>
            {controller.comparisonIsCurrent && (
              <ComparisonSection controller={controller} />
            )}
            <PlanReview controller={controller} />
            {!controller.comparisonIsCurrent && (
              <ComparisonSection controller={controller} />
            )}
            <Insights controller={controller} />
          </>
        )}
      </main>

      <ApprovalDialog controller={controller} />
      <footer className="site-footer">
        <span>FOGCHAIN · {winter ? "WINTER OPERATIONS" : "OPERATIONS"}</span>
        <span>
          Human decision support · synthetic logistics scenarios · no vehicle
          dispatch
        </span>
        <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
          Weather data attribution: Open-Meteo
        </a>
      </footer>
    </div>
  );
}
