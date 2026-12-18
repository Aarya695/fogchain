import { Icon, type Props } from "./UI";
import type { ServicePolicy } from "../api/types";
import { Counts } from "./Recovery";
import { snapshot, action, difference } from "../logistics";
export function OpeningPanel({ controller: c }: Props) {
  const { t, date, duration } = c.ui;
  const locked = !!c.busy || !c.apiOnline;
  const s = c.scenario;
  if (!s)
    return (
      <section className="sheet mission-card">
        <span className="kicker">
          {t(c.winter ? "mission" : "practice")} · {t("demo")}
        </span>
        <h2>{t("choose")}</h2>
        <form onSubmit={c.createMission} noValidate>
          <label>
            {t("scenario")}
            <select
              id="scenario-choice"
              value={c.scenarioRequestId}
              onChange={(e) =>
                c.setScenarioRequestId(
                  e.target.value as typeof c.scenarioRequestId,
                )
              }
              disabled={locked}
            >
              {c.scenarioCatalog.map((it) => (
                <option value={it.catalog_id} key={it.catalog_id}>
                  {it.shipment_count} {t("shipments")} ·{" "}
                  {t(it.catalog_id === "CANONICAL-30" ? "small" : "large")}
                </option>
              ))}
            </select>
          </label>
          <details>
            <summary>{t("advanced")}</summary>
            <label>
              {t("seed")}
              <input
                id="scenario-seed"
                type="number"
                disabled={locked}
                min="0"
                max="2147483647"
                value={Number.isFinite(c.seed) ? c.seed : ""}
                onChange={(e) => c.setSeed(e.target.valueAsNumber)}
              />
            </label>
            <small>{c.selectedCatalogItem?.provenance.source}</small>
          </details>
          <button
            className="primary-button"
            disabled={locked || !c.scenarioCatalog.length}
          >
            {t(c.busy === "creating" ? "loading" : c.winter ? "open" : "start")}
            <Icon name="arrow" />
          </button>
        </form>
        <form className="resume" onSubmit={c.resumeMission}>
          <label htmlFor="session-id">{t("resumeHint")}</label>
          <div className="row">
            <input
              id="session-id"
              placeholder="SESSION-…"
              autoComplete="off"
              value={c.sessionIdDraft}
              disabled={locked}
              onChange={(e) => c.setSessionIdDraft(e.target.value)}
            />
            <button disabled={locked}>{t("resume")}</button>
          </div>
        </form>
      </section>
    );
  const { zone } = snapshot(s);
  const { plan, phase, before, isRecommended } = c.recovery;
  return (
    <section id="adjust" tabIndex={-1} className="sheet mission-controls">
      <div className="row">
        <h2>{t("planInputs")}</h2>
        <span className="tag">
          {s.shipments.length} {t("shipments")}
        </span>
      </div>
      <label htmlFor="delay-range" className="row">
        {t("delay")}
        <strong>{duration(c.estimatedDelay)}</strong>
      </label>
      <input
        type="range"
        id="delay-range"
        min="0"
        max="1440"
        aria-valuetext={duration(c.estimatedDelay)}
        value={Number.isFinite(c.estimatedDelay) ? c.estimatedDelay : 0}
        onChange={(e) => c.setEstimatedDelay(e.target.valueAsNumber)}
        disabled={locked}
      />
      <div className="pair">
        <label>
          {t("minutes")}
          <input
            type="number"
            min="0"
            max="1440"
            id="delay-number"
            value={Number.isFinite(c.estimatedDelay) ? c.estimatedDelay : ""}
            onChange={(e) => c.setEstimatedDelay(e.target.valueAsNumber)}
            disabled={locked}
          />
        </label>
        <label>
          {t("budget")}
          <input
            type="number"
            id="budget-number"
            min="0"
            max="100000000"
            value={Number.isFinite(c.budgetRupees) ? c.budgetRupees : ""}
            onChange={(e) => c.setBudgetRupees(e.target.valueAsNumber)}
            disabled={locked}
          />
        </label>
      </div>
      {c.estimatedArrival && (
        <small>
          {t("eta")} · {date(c.estimatedArrival, zone)} · {t("transfer")}{" "}
          {duration(s.disruption.transfer_minutes)}
        </small>
      )}
      <label>
        {t("policy")}
        <select
          id="policy-select"
          value={c.policy}
          disabled={locked}
          onChange={(e) => c.setPolicy(e.target.value as ServicePolicy)}
        >
          {(["balanced", "economy", "service_first"] as const).map((key) => (
            <option key={key} value={key}>
              {t(key)}
            </option>
          ))}
        </select>
      </label>
      {(c.estimatedDelay !== s.disruption.estimated_delay_minutes ||
        c.budgetRupees !== s.operating_budget_rupees ||
        c.policy !== s.cost_policy.policy) && (
        <small>{t(c.comparisonIsCurrent ? "scope" : "pendingChanges")}</small>
      )}
      <button
        className="primary-button compare-button"
        onClick={c.runComparison}
        disabled={locked}
      >
        {t(c.busy === "comparing" ? "planning" : "find")}
        <Icon name="arrow" />
      </button>
      {c.winter && plan && c.scene.stage !== "PLANNING" && (
        <div className="winter-next">
          <span className="kicker">
            {t(
              phase === "Approved"
                ? "approved"
                : phase === "Saved draft"
                  ? "draft"
                  : isRecommended
                    ? "recommended"
                    : "yourChoice",
            )}
          </span>
          <h3>{action(s, plan, c.ui)}</h3>
          <Counts p={plan} u={c.ui} />
          <p>
            {before
              ? difference(before, plan, c.ui)
              : t("cost") + " · " + c.ui.money(plan.metrics.cash_cost_rupees)}
          </p>
          <a
            className="primary-button"
            href={phase === "Preview" ? "#impact" : "#review"}
          >
            {t(
              phase === "Preview"
                ? "openChoices"
                : phase === "Approved"
                  ? "instructions"
                  : "reviewTitle",
            )}{" "}
            <Icon name="arrow" />
          </a>
        </div>
      )}
    </section>
  );
}
