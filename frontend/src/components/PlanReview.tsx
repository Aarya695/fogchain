import { useState } from "react";
import { Instructions, PlanTimeline } from "./PlanTimeline";
import { Disruption } from "./OperationsOverview";
import { difference } from "../logistics";
import { Counts } from "./Recovery";
import { Language, type Props } from "./UI";
export function PlanReview({ controller: c }: Props) {
  const p = c.activePlan,
    u = c.ui,
    { t } = u;
  if (!p || !c.session) return null;
  const recorded = !!c.approvalReceipt;
  const stale = !c.activePlanCurrent || !c.matchesInputs;
  return (
    <section className="plan-summary sheet" tabIndex={-1} id="review">
      <div className="freshness-row">
        <span className="flag">
          {t(
            recorded
              ? "receipt"
              : stale
                ? "stale"
                : c.activePlanEligible
                  ? "eligible"
                  : "disabled",
          )}
        </span>
        <span>{t("checked")}</span>
      </div>
      <div className="row">
        <h2>
          {t(
            recorded ? (c.winter ? "summary" : "instructions") : "reviewTitle",
          )}
        </h2>
        <strong>{u.money(p.metrics.cash_cost_rupees)}</strong>
      </div>
      {recorded && (
        <>
          <Disruption controller={c} />
          {c.recovery.before && (
            <strong>{difference(c.recovery.before, p, u)}</strong>
          )}
          <div className={c.winter ? "celebration-panel" : "receipt"}>
            {t("approved")} · {t("revision")} {c.session.approved_revision}
          </div>
        </>
      )}
      <Counts p={p} u={u} />
      <p>{t("boundary")}</p>
      {(p.metrics.late_count > 0 || p.metrics.unassigned_count > 0) && (
        <p className="warn">{t("alerts")}</p>
      )}
      {stale && <p className="warn">{t("changed")}</p>}
      <Instructions controller={c} />
      <PlanTimeline controller={c} />
      <div className="plan-footer">
        <details>
          <summary>{t("reference")}</summary>
          <span>{p.plan_id}</span>
          <h3 id="plan-heading">{p.recommended_action}</h3>
        </details>
        <div className="buttons">
          {recorded && (
            <>
              <button onClick={c.startNewMission} disabled={!!c.busy}>
                {t("another")}
              </button>
              {!!p.selected_departure_ids.length && (
                <button
                  className="primary-button driver-open"
                  disabled={!!c.busy || !c.apiOnline}
                  onClick={c.openDriver}
                >
                  {t("driver")}
                </button>
              )}
            </>
          )}
          <button
            className={
              recorded ? "approve-button" : "primary-button approve-button"
            }
            disabled={!c.activePlanEligible || !!c.busy || !c.apiOnline}
            onClick={c.openApprovalDialog}
          >
            {t(recorded ? "approved" : "approve")}
          </button>
        </div>
      </div>
    </section>
  );
}
export function Driver({ controller: c }: Props) {
  const p = c.approvalReceipt?.plan;
  const [id, setId] = useState(p?.selected_departure_ids[0] ?? "");
  const { t } = c.ui;
  if (!p || !c.scenario) return null;
  return (
    <main className="driver">
      <div className="row">
        <button onClick={() => c.setDriver(false)}>← {t("back")}</button>
        <Language controller={c} />
      </div>
      <p className="kicker">{t("readOnly")}</p>
      <h1>{t("park")}</h1>
      {p.selected_departure_ids.length > 1 && (
        <label>
          {t("selectVehicle")}
          <select value={id} onChange={(e) => setId(e.target.value)}>
            {p.selected_departure_ids.map((key) => (
              <option key={key} value={key}>
                {
                  c.scenario?.departures.find((x) => x.departure_id === key)
                    ?.vehicle_id
                }{" "}
                · {key}
              </option>
            ))}
          </select>
        </label>
      )}
      <p className="flag">{t("instructions")}</p>
      <Instructions controller={c} only={id} />
      <p className="warn">
        {t("driverNote")} {t("practiceDriver")}
      </p>
    </main>
  );
}
