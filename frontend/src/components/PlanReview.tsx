import { motion } from "motion/react";
import { PlanTimeline } from "./PlanTimeline";

import { explainCode, actionLabel, displayPolicy } from "../format";
import type { FogChainController } from "../useFogChain";

export function PlanReview({ controller }: { controller: FogChainController }) {
  const {
    winter,
    reduceMotion,
    session,
    planDetail,
    busy,
    approvalReceipt,
    scenario,
    activePlan,
    activePlanCurrent,
    activePlanApproved,
    activePlanEligible,
    matchesInputs,
    openApprovalDialog,

    speakCurrentCaption,
  } = controller;
  if (!session || !scenario) return null;
  return (
    <>
      {activePlan && (
        <section className="plan-section" aria-labelledby="plan-heading">
          <div className="panel plan-summary">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">
                  {activePlanApproved
                    ? "HUMAN APPROVAL RECORDED"
                    : "PERSISTED RECOVERY PLAN"}
                </p>
                <h2 id="plan-heading" tabIndex={-1}>
                  {actionLabel(activePlan.recommended_action)}
                </h2>
              </div>
              <span
                className={`check-stamp${activePlan.checked ? "" : " check-stamp--invalid"}`}
              >
                {activePlan.checked ? "INDEPENDENTLY CHECKED" : "NOT VERIFIED"}
              </span>
            </div>
            {planDetail && (
              <div className="freshness-row">
                <span
                  className={activePlanCurrent ? "fresh-state" : "stale-state"}
                >
                  {activePlanCurrent ? "Current plan" : "Stale plan"}
                </span>
                <span>
                  {activePlanApproved
                    ? "Approved by operator"
                    : activePlanEligible
                      ? "Eligible for approval"
                      : "Not eligible for approval"}
                </span>
                <span>Solver · {activePlan.solver_status}</span>
              </div>
            )}
            <div className="outcome-ribbon">
              <div>
                <strong>{activePlan.metrics.on_time_count}</strong>
                <span>on time</span>
              </div>
              <div>
                <strong>{activePlan.metrics.late_count}</strong>
                <span>late</span>
              </div>
              <div>
                <strong>{activePlan.metrics.unassigned_count}</strong>
                <span>unassigned</span>
              </div>
              <div className="outcome-ribbon-cost">
                <strong>
                  ₹{activePlan.metrics.cash_cost_rupees.toLocaleString("en-IN")}
                </strong>
                <span>
                  cash cost · budget ₹
                  {activePlan.metrics.budget_rupees.toLocaleString("en-IN")}
                </span>
              </div>
            </div>
            {!winter && (
              <div className="ops-costs">
                <span>
                  Service penalty{" "}
                  <strong>
                    ₹
                    {activePlan.metrics.service_penalty_rupees.toLocaleString(
                      "en-IN",
                    )}
                  </strong>
                </span>
                <span>
                  Change penalty{" "}
                  <strong>
                    ₹
                    {activePlan.metrics.change_penalty_rupees.toLocaleString(
                      "en-IN",
                    )}
                  </strong>
                </span>
                <span>
                  Total tardiness{" "}
                  <strong>
                    {activePlan.metrics.total_tardiness_minutes.toLocaleString(
                      "en-IN",
                    )}{" "}
                    min
                  </strong>
                </span>
              </div>
            )}
            <div className="explanation-list">
              <span className="eyebrow">WHY THIS PLAN</span>
              {activePlan.explanation_codes.length > 0 ? (
                activePlan.explanation_codes.map((code) => (
                  <p key={code}>
                    <span className="explanation-check" aria-hidden="true">
                      ✓
                    </span>
                    {explainCode(code)}
                  </p>
                ))
              ) : (
                <p>The backend returned no explanation codes.</p>
              )}
            </div>
            <div className="plan-footer">
              <details>
                <summary>Plan reference</summary>
                <span>
                  Plan {activePlan.plan_id} · state v
                  {activePlan.scenario_version} ·{" "}
                  {displayPolicy(activePlan.policy)}
                </span>
              </details>
              <button
                className="primary-button approve-button"
                type="button"
                onClick={openApprovalDialog}
                disabled={
                  !activePlan.checked ||
                  !activePlanEligible ||
                  !activePlanCurrent ||
                  activePlanApproved ||
                  busy !== null
                }
              >
                {activePlanApproved
                  ? "Approval recorded"
                  : "Review and approve"}
                <span aria-hidden="true">✓</span>
              </button>
            </div>
            {activePlanCurrent && !matchesInputs && (
              <p className="inline-notice inline-notice--warning">
                This saved plan uses earlier inputs. Compare and save again
                before approval.
              </p>
            )}
            {!activePlanCurrent && (
              <p className="inline-notice inline-notice--warning">
                This plan is not current. Refresh the session and compare again
                before approval.
              </p>
            )}
          </div>
          <PlanTimeline scenario={scenario} plan={activePlan} />
        </section>
      )}
      {winter && approvalReceipt && (
        <motion.section
          className="celebration-panel"
          aria-live="polite"
          initial={reduceMotion ? false : { opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
        >
          <div className="celebration-mark" aria-hidden="true">
            <svg viewBox="0 0 64 64">
              <path
                d="M32 4 38 24 59 16 45 32 61 43 40 42 39 62 29 44 12 57 21 38 3 30 24 28Z"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              />
              <circle cx="32" cy="33" r="7" fill="#e1b869" />
            </svg>
          </div>
          <div>
            <p className="eyebrow">
              RECOVERY PLAN APPROVED · REVISION{" "}
              {approvalReceipt.approvalRevision}
            </p>
            <h2>Your decision is recorded.</h2>
            <p>
              Review any remaining delays or unassigned cargo. Approval does not
              dispatch vehicles.
            </p>
          </div>
          <div className="celebration-outcome">
            <strong>{approvalReceipt.plan.metrics.on_time_count}</strong>
            <span>on time</span>
            <strong>{approvalReceipt.plan.metrics.late_count}</strong>
            <span>late</span>
            <strong>{approvalReceipt.plan.metrics.unassigned_count}</strong>
            <span>unassigned</span>
          </div>
          <button
            className="secondary-button"
            type="button"
            onClick={speakCurrentCaption}
          >
            Hear Santa celebrate
          </button>
        </motion.section>
      )}
    </>
  );
}
