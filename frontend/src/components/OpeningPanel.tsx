import type { ServicePolicy } from "../api/types";
import { formatTime } from "../format";
import type { FogChainController } from "../useFogChain";

export function OpeningPanel({
  controller,
}: {
  controller: FogChainController;
}) {
  const {
    winter,
    scenarioCatalog,
    scenarioRequestId,
    setScenarioRequestId,
    seed,
    setSeed,
    missionStarted,
    sessionIdDraft,
    setSessionIdDraft,
    session,
    estimatedDelay,
    setEstimatedDelay,
    budgetRupees,
    setBudgetRupees,
    policy,
    setPolicy,
    busy,
    apiOnline,
    scenario,

    createMission,
    resumeMission,
    runComparison,

    sessionProvenance,
    estimatedArrival,
    selectedCatalogItem,
  } = controller;
  return (
    <>
      {(missionStarted || !winter) && !session && (
        <section className="mission-card">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">
                {winter ? "MISSION SELECT" : "SESSION SETUP"}
              </p>
              <h2>Choose a scenario</h2>
            </div>
            <span className="quiet-tag">Synthetic only</span>
          </div>
          {scenarioCatalog.length === 0 ? (
            <div className="empty-note">
              Scenario catalogue is not available. Check the API connection and
              retry.
            </div>
          ) : (
            <form onSubmit={createMission}>
              <label className="field-label" htmlFor="scenario-choice">
                Backend-supported scenario
              </label>
              <select
                id="scenario-choice"
                value={scenarioRequestId}
                disabled={busy !== null}
                onChange={(event) =>
                  setScenarioRequestId(
                    event.target.value as "CANONICAL-30" | "SEEDED-100",
                  )
                }
              >
                {scenarioCatalog.map((item) => (
                  <option key={item.catalog_id} value={item.catalog_id}>
                    {item.catalog_id} · {item.shipment_count} shipments
                  </option>
                ))}
              </select>
              <label className="field-label" htmlFor="scenario-seed">
                Reproducible seed
              </label>
              <input
                id="scenario-seed"
                type="number"
                min="0"
                max="2147483647"
                value={seed}
                disabled={busy !== null}
                onChange={(event) => setSeed(Number(event.target.value))}
                required
              />
              {selectedCatalogItem && (
                <div className="provenance-card">
                  <span className="provenance-seal">SYNTHETIC DATA</span>
                  <strong>{selectedCatalogItem.provenance.source}</strong>
                  <span>
                    {selectedCatalogItem.provenance.quality_notes.join(" ")}
                  </span>
                </div>
              )}
              <button
                className="primary-button"
                type="submit"
                disabled={!apiOnline || busy !== null}
              >
                {busy === "creating"
                  ? "Opening session…"
                  : winter
                    ? "Open this mission"
                    : "Create session"}
                <span aria-hidden="true">→</span>
              </button>
            </form>
          )}
          <form className="resume-form" onSubmit={resumeMission}>
            <label className="field-label" htmlFor="session-id">
              Or resume an exact session ID
            </label>
            <div className="inline-form">
              <input
                id="session-id"
                value={sessionIdDraft}
                onChange={(event) => setSessionIdDraft(event.target.value)}
                disabled={busy !== null}
                placeholder="SESSION-…"
                autoComplete="off"
              />
              <button
                className="secondary-button"
                type="submit"
                disabled={!apiOnline || busy !== null}
              >
                {busy === "resuming" ? "Loading" : "Resume"}
              </button>
            </div>
          </form>
        </section>
      )}
      {session && scenario && (
        <section className="mission-controls">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">SCENARIO INPUTS</p>
              <h2>{scenario.shipments.length} shipments</h2>
            </div>
            <span className="version-pill">
              v{session.state_version} · r{session.approved_revision}
            </span>
          </div>

          <label className="field-label" htmlFor="delay-range">
            Estimated inbound delay
            <strong>
              {Number.isFinite(estimatedDelay) ? estimatedDelay : "—"} min
            </strong>
          </label>
          <input
            id="delay-range"
            className="range-input"
            type="range"
            min="0"
            max="1440"
            step="1"
            value={Number.isFinite(estimatedDelay) ? estimatedDelay : ""}
            disabled={busy !== null}
            onChange={(event) => setEstimatedDelay(Number(event.target.value))}
          />
          <div className="field-pair">
            <label className="field-label" htmlFor="delay-number">
              Delay · minutes
              <input
                id="delay-number"
                type="number"
                min="0"
                max="1440"
                value={Number.isFinite(estimatedDelay) ? estimatedDelay : ""}
                disabled={busy !== null}
                onChange={(event) =>
                  setEstimatedDelay(event.target.valueAsNumber)
                }
              />
            </label>
            <label className="field-label" htmlFor="budget-number">
              Recovery budget · ₹
              <input
                id="budget-number"
                type="number"
                min="0"
                max="100000000"
                step="1"
                value={Number.isFinite(budgetRupees) ? budgetRupees : ""}
                disabled={busy !== null}
                onChange={(event) =>
                  setBudgetRupees(event.target.valueAsNumber)
                }
              />
            </label>
          </div>
          <label className="field-label" htmlFor="policy-select">
            Objective policy
            <select
              id="policy-select"
              value={policy}
              disabled={busy !== null}
              onChange={(event) =>
                setPolicy(event.target.value as ServicePolicy)
              }
            >
              <option value="economy">Economy</option>
              <option value="balanced">Balanced</option>
              <option value="service_first">Service first</option>
            </select>
          </label>
          {estimatedArrival && (
            <p className="estimated-arrival">
              Estimated inbound arrival ·{" "}
              {formatTime(estimatedArrival, scenario.warehouses[0]?.timezone)}
              <span>Planning estimate, not realized outcome.</span>
            </p>
          )}
          {sessionProvenance && (
            <div className="scenario-provenance">
              <span className="provenance-seal">{sessionProvenance.kind}</span>
              <span>{sessionProvenance.source}</span>
            </div>
          )}
          <button
            className="primary-button compare-button"
            type="button"
            onClick={runComparison}
            disabled={!apiOnline || busy !== null}
          >
            {busy === "comparing"
              ? "Comparing feasible plans…"
              : "Compare recovery plans"}
            <span aria-hidden="true">↗</span>
          </button>
        </section>
      )}
    </>
  );
}
