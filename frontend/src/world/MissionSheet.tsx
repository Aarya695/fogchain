import {
  action,
  difference,
  grouped,
  optionTitle,
  reasons,
  limit,
  journeys,
} from "../logistics";
import { Result } from "../components/Recovery";
import { OpeningPanel } from "../components/OpeningPanel";
import { Notice } from "../components/ConnectionPanel";
import { PlanTimeline } from "../components/PlanTimeline";
import { Icon } from "../components/UI";
import { method } from "../components/DecisionBoard";
import type { WorldProps } from "./useWorld";

function Inspect({ controller: c, world: w }: WorldProps) {
  const s = c.scenario,
    u = c.ui,
    { t } = u,
    a = w.vehicle;
  const data = w.disruption;
  if (!s || !data || !w.focus) return null;
  const time = (at: string) => u.date(at, data.zone, true);
  const scheduled = s.departures.find(
    (d) =>
      d.permitted && d.action === "leave" && d.vehicle_id === a?.v.vehicle_id,
  );
  const trip = a?.trip;
  return (
    <article className="inspection">
      <div className="row">
        <h2>
          {t(
            a
              ? a.spare
                ? "confirmed_spare"
                : "mainTruck"
              : w.focus === "inbound"
                ? "inbound"
                : w.focus === "cargo"
                  ? "parcels"
                  : "hubShort",
          )}
        </h2>
        <button
          className="cross"
          aria-label={t("backMap")}
          onClick={() => w.select(null)}
        >
          ×
        </button>
      </div>
      {w.focus === "inbound" ? (
        <>
          <strong>
            {t("delayShort", {
              time: u.duration(c.estimatedDelay),
              n: data.inbound,
            })}
          </strong>
          {c.estimatedArrival && (
            <p>
              {t("eta")} · {time(c.estimatedArrival)}
            </p>
          )}
          <p>
            {t("loadingHint")} {t("transfer")} ·{" "}
            {u.duration(s.disruption.transfer_minutes)}
          </p>
          <small>{s.disruption.affected_trip_id}</small>
        </>
      ) : a ? (
        <>
          <strong>{a.v.vehicle_id}</strong>
          <p>
            {t("truckCapacity")} · {a.v.capacity_kg} {t("kg")}
            {a.v.volume_capacity_l !== null
              ? " · " + a.v.volume_capacity_l + " L"
              : ""}
          </p>
          {scheduled && (
            <p>
              {t("scheduled")} · {time(scheduled.depart_at)}
            </p>
          )}
          {trip ? (
            <>
              <strong>
                {t(
                  w.approved
                    ? "approved"
                    : c.recovery.isRecommended
                      ? "recommended"
                      : "yourChoice",
                )}{" "}
                · {t(trip.d.action)}
              </strong>
              <p>
                {time(trip.d.depart_at)} · {trip.cargo.length} {t("shipments")}{" "}
                · {trip.weight} {t("kg")}
              </p>
              <small>{trip.d.departure_id}</small>
            </>
          ) : (
            c.recovery.plan && <p>{t("notSelected")}</p>
          )}
        </>
      ) : (
        <>
          <strong>
            {t("readyShort", { ready: data.ready, n: data.inbound })}
          </strong>
          <p>
            {t("transfer")} · {u.duration(s.disruption.transfer_minutes)}
          </p>
          {s.warehouses
            .filter(
              (h) => h.warehouse_id === data.scheduled?.origin_warehouse_id,
            )
            .map((h) => (
              <p key={h.warehouse_id}>
                {t("docks")} · {h.loading_docks}/{h.receiving_docks}
                <br />
                {t("loadingWindow")} ·{" "}
                {h.loading_windows
                  .map((d) => time(d.start) + " – " + time(d.end))
                  .join(", ")}
              </p>
            ))}
        </>
      )}
    </article>
  );
}
function Settings({ controller: c }: WorldProps) {
  const { t, duration } = c.ui,
    locked = !!c.busy || !c.apiOnline;
  return (
    <section className="estimates">
      <div className="row">
        <b>{t("delay")}</b>
        <strong>{duration(c.estimatedDelay)}</strong>
      </div>
      <input
        id="delay-range"
        type="range"
        aria-label={t("delay")}
        min="0"
        max="1440"
        disabled={locked}
        value={Number.isFinite(c.estimatedDelay) ? c.estimatedDelay : 0}
        onChange={(e) => c.setEstimatedDelay(e.target.valueAsNumber)}
      />
      <div className="pair">
        <label>
          {t("minutes")}
          <input
            id="delay-number"
            type="number"
            min="0"
            max="1440"
            disabled={locked}
            value={Number.isFinite(c.estimatedDelay) ? c.estimatedDelay : ""}
            onChange={(e) => c.setEstimatedDelay(e.target.valueAsNumber)}
          />
        </label>
        <label>
          {t("budget")}
          <input
            id="budget-number"
            type="number"
            min="0"
            max="100000000"
            disabled={locked}
            value={Number.isFinite(c.budgetRupees) ? c.budgetRupees : ""}
            onChange={(e) => c.setBudgetRupees(e.target.valueAsNumber)}
          />
        </label>
      </div>
      <label>
        {t("policy")}
        <select
          id="policy-select"
          disabled={locked}
          value={c.policy}
          onChange={(e) => c.setPolicy(e.target.value as typeof c.policy)}
        >
          {(["balanced", "economy", "service_first"] as const).map((k) => (
            <option key={k} value={k}>
              {t(k)}
            </option>
          ))}
        </select>
      </label>
      <button
        className={
          "compare-button" + (!c.recovery.plan ? " primary-button" : "")
        }
        disabled={locked}
        onClick={c.runComparison}
      >
        {t(c.busy === "comparing" ? "planning" : "compareShort")}
        <Icon name="arrow" />
      </button>
    </section>
  );
}
function Options({ controller: c }: WorldProps) {
  const { scenario: s, comparison: comp, ui: u } = c,
    { t } = u;
  if (!s || !comp || !c.comparisonIsCurrent) return null;
  const groups = grouped(comp.alternatives, comp.recommended_alternative_kind);
  return (
    <>
      {c.comparisonIsPartial && (
        <p className="warn">
          {t("partial")} · {t("partialSearch")}
        </p>
      )}
      {!comp.recommended_alternative_kind && (
        <p>
          {t(
            comp.is_complete && !comp.alternatives.some((a) => a.plan)
              ? "none"
              : "unknown",
          )}{" "}
          {t("noChoice")}
        </p>
      )}
      <div className="quick-pick" aria-label={t("previewTitle")} role="group">
        {groups.map((g) => {
          const a = g[0]!,
            p = a.plan,
            selected = g.some((x) => x.kind === c.selectedKind);
          const name = p ? optionTitle(s, p, groups, u) : method(a.kind, c);
          return (
            <div key={a.kind} className={"pick" + (selected ? " picked" : "")}>
              <div className="alternative-card">
                <input
                  type="radio"
                  name="recovery-alternative"
                  value={a.kind}
                  disabled={!p || !!c.busy || !a.is_fresh}
                  aria-label={name}
                  checked={a.kind === c.selectedKind}
                  onChange={() => c.setSelectedKind(a.kind)}
                />
                <button
                  aria-pressed={selected}
                  disabled={!p || !!c.busy || !a.is_fresh}
                  onClick={() => c.setSelectedKind(a.kind)}
                >
                  {name}
                  {p && <b>{u.money(p.metrics.cash_cost_rupees)}</b>}
                </button>
              </div>
              {!p && <small>{limit(a, u)}</small>}
              {g.length > 1 && (
                <details>
                  <summary>
                    {t("samePlan")} · {g.length}
                  </summary>
                  {g.slice(1).map((other) => (
                    <label key={other.kind} className="alternative-card">
                      <input
                        type="radio"
                        name="recovery-alternative"
                        value={other.kind}
                        disabled={!!c.busy || !other.is_fresh}
                        checked={other.kind === c.selectedKind}
                        onChange={() => c.setSelectedKind(other.kind)}
                      />
                      {method(other.kind, c)}
                    </label>
                  ))}
                </details>
              )}
            </div>
          );
        })}
      </div>
      <div className="decision-actions">
        <button
          className="primary-button"
          disabled={
            !c.selectedComparisonAlternative?.plan || !!c.busy || !c.apiOnline
          }
          onClick={c.saveSelectedPlan}
        >
          {t(c.busy === "solving" ? "saving" : "save")}
          <Icon name="arrow" />
        </button>
      </div>
    </>
  );
}
function Decision({ controller: c, world: w }: WorldProps) {
  const {
      scenario: s,
      ui: u,
      recovery: { plan: p, phase, before, isRecommended },
    } = c,
    { t } = u;
  if (!s || !p) return null;
  const preview = phase === "Preview",
    approved = !!c.approvalReceipt;
  const best = c.comparison?.alternatives.find(
    (a) => a.kind === c.comparison?.recommended_alternative_kind,
  )?.plan;
  return (
    <section className={"recovery" + (preview ? "" : " plan-summary")}>
      <div className="choice-title">
        <span className="kicker">
          {t(
            approved
              ? "summary"
              : preview
                ? isRecommended
                  ? "recommended"
                  : "yourChoice"
                : "draft",
          )}
        </span>
        <h2>{action(s, p, u)}</h2>
        {preview && !isRecommended && best && (
          <small>
            {t("recommended")} · {action(s, best, u)}
          </small>
        )}
      </div>
      {approved && (
        <strong className="celebration-panel">
          {t("approved")} · {t("revision")} {c.session?.approved_revision}
        </strong>
      )}
      <p>
        {preview
          ? reasons(s, p, u)
          : t("delayShort", {
              n: w.disruption!.inbound,
              time: u.duration(c.estimatedDelay),
            })}
      </p>
      <div className="outlook">
        <small>{t("forecastTag")}</small>
        {before && <Result p={before} title={t("before")} u={u} />}
        <Result p={p} title={t(before ? "after" : "prediction")} u={u} />
        <strong>
          {t("priceOf", {
            cost: u.money(p.metrics.cash_cost_rupees),
            budget: u.money(p.metrics.budget_rupees),
          })}
        </strong>
      </div>
      {before && <p>{difference(before, p, u)}</p>}
      {!preview && (
        <>
          <span className="flag">
            {t("checked")} {c.activePlanEligible && " · " + t("eligible")}
          </span>
          {journeys(s, p).map(({ d, cargo, late }) => (
            <article key={d.departure_id} className="trip-short">
              <b>{d.vehicle_id}</b>
              <span>
                {t(d.action)} · {u.date(d.depart_at, w.disruption?.zone, true)}{" "}
                {d.hold_duration_minutes
                  ? " · " + u.duration(d.hold_duration_minutes)
                  : ""}
              </span>
              <small>
                {cargo.length} {t("shipments")} · {late} {t("late")}
              </small>
            </article>
          ))}
          <details>
            <summary>{t("reference")}</summary>
            <span>{p.plan_id}</span>
            <h3 id="plan-heading">{p.recommended_action}</h3>
          </details>
          <PlanTimeline controller={c} />
          <small>{t("boundary")}</small>
          {approved ? (
            <div className="end-actions">
              {!c.reduceMotion && p.selected_departure_ids.length > 0 && (
                <button
                  className="primary-button replay-route"
                  disabled={w.paused}
                  onClick={w.replay}
                >
                  {t("approvalMap")}
                </button>
              )}
              {!!p.selected_departure_ids.length && (
                <button
                  className="driver-open"
                  disabled={!!c.busy || !c.apiOnline}
                  onClick={c.openDriver}
                >
                  {t("driver")}
                </button>
              )}
              <button disabled={!!c.busy} onClick={c.startNewMission}>
                {t("another")}
              </button>
            </div>
          ) : (
            <button
              className="primary-button approve-button"
              disabled={!c.activePlanEligible || !!c.busy || !c.apiOnline}
              onClick={c.openApprovalDialog}
            >
              {t("approve")}
            </button>
          )}
        </>
      )}
    </section>
  );
}
export function MissionSheet(props: WorldProps) {
  const { controller: c, world: w } = props,
    {
      ui: { t },
    } = c;
  const intro = !c.session && !c.missionStarted;
  return (
    <aside
      className={"mission-sheet" + (intro ? " intro-sheet" : "")}
      ref={w.sheet}
      aria-label={t("mission")}
    >
      <Notice controller={c} />
      {intro ? (
        <>
          <span className="kicker">{t("north")}</span>
          <h1>{t("yardTitle")}</h1>
          <p>{t("worldIntro")}</p>
          <button
            className="primary-button start-mission"
            disabled={!c.apiOnline}
            onClick={c.startMission}
          >
            {t("startMission")}
            <Icon name="arrow" />
          </button>
        </>
      ) : !c.scenario ? (
        <OpeningPanel controller={c} />
      ) : (
        <>
          {w.planning ? (
            <p className="loading" role="status">
              {t(
                c.busy === "comparing"
                  ? "planning"
                  : c.busy === "approving"
                    ? "recording"
                    : "saving",
              )}
            </p>
          ) : (
            <>
              <Inspect {...props} />
              {!w.focus && !c.recovery.plan && (
                <>
                  <h2>{t("inspectTruck")}</h2>
                  <p>{t("inspectTip")}</p>
                </>
              )}
              <Decision {...props} />
            </>
          )}
          {c.recovery.phase === "Preview" && !w.planning && (
            <Options {...props} />
          )}
          {c.recovery.plan && <h3>{t("otherSettings")}</h3>}
          <Settings {...props} />
          {!c.approvalReceipt && (
            <button onClick={c.startNewMission} disabled={!!c.busy}>
              {t("new")}
            </button>
          )}
        </>
      )}
    </aside>
  );
}
