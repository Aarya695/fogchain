import type { FogChainController } from "../useFogChain";
import { difference, cash } from "../recovery";
import type { RecoveryPlan } from "../api/types";

function Result({ plan, title }: { plan: RecoveryPlan; title: string }) {
  const m = plan.metrics;
  const counts = [
    m.on_time_count,
    m.late_count,
    m.unassigned_count,
    m.delivered_count,
  ];
  const labels = ["on time", "late", "unassigned", "delivered"];
  return (
    <div className="result-line">
      <strong>{title}</strong>
      <div className="service-band" aria-hidden="true">
        {counts.map((count, i) => (
          <i
            key={i}
            style={{ width: (count * 100) / m.shipment_count + "%" }}
          />
        ))}
      </div>
      <div className="numbers">
        {counts.map((count, i) =>
          i !== 3 || count > 0 ? (
            <span key={i}>
              <b>{count}</b> {labels[i]}
            </span>
          ) : null,
        )}
      </div>
      <strong>{cash(m.cash_cost_rupees)}</strong>
    </div>
  );
}
export function Recovery({
  controller: c,
}: {
  controller: FogChainController;
}) {
  const { before, plan, phase, recommendation, partial, chosen } = c.recovery;
  if (!plan) return null;
  const preview = phase === "Preview";
  const highlightRecommendation = preview && c.recovery.isRecommended;
  return (
    <section className="recovery" aria-label="Recovery impact" id="impact">
      <div className="choice-title">
        <p className="eyebrow">
          {highlightRecommendation
            ? "Recommended" + (partial ? " · partial results" : "")
            : phase + " · Independently checked"}
        </p>
        <h2>{chosen}</h2>
        {preview && (
          <p>
            {!highlightRecommendation && recommendation
              ? "Recommended · " + recommendation
              : "Checked preview · awaiting review"}
          </p>
        )}
        {!preview && (
          <a href="#plan-heading">
            {phase === "Approved" ? "View approval" : "Review checked draft"} ↓
          </a>
        )}
      </div>
      <div className="change-graph">
        {before && <Result title="Before · Leave" plan={before} />}
        <Result
          title={before ? "After · " + (preview ? "Selection" : phase) : phase}
          plan={plan}
        />
        <p>
          {before
            ? difference(before, plan) + " compared with leaving on schedule."
            : "No matching leave baseline. Compare to see the service and cost difference."}{" "}
          <small>Modeled outcomes · cash cost</small>
        </p>
      </div>
    </section>
  );
}
export function Progress({
  controller: c,
}: {
  controller: FogChainController;
}) {
  return (
    <nav className="progress-links" aria-label="Planning progress">
      <a href="#top">Inputs</a>
      {c.comparison ? (
        <a
          href="#choices"
          aria-current={
            c.comparisonIsCurrent && c.recovery.phase === "Preview"
              ? "step"
              : undefined
          }
        >
          Compare
        </a>
      ) : (
        <span>Compare</span>
      )}
      {c.activePlan ? (
        <a
          href="#plan-heading"
          aria-current={
            c.recovery.plan && c.recovery.phase !== "Preview"
              ? "step"
              : undefined
          }
        >
          {c.activePlanApproved ? "Approval" : "Review"}
        </a>
      ) : (
        <span>Review</span>
      )}
      <a href="#context">Evidence</a>
      <a
        href="#technical"
        onClick={() =>
          document.getElementById("technical")?.setAttribute("open", "")
        }
      >
        Details
      </a>
    </nav>
  );
}
