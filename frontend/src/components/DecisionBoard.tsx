import { motion, useReducedMotion } from "motion/react";
import type { AlternativeKind, DecisionComparison } from "../api/types";

interface DecisionBoardProps {
  comparison: DecisionComparison;
  selectedKind: AlternativeKind | null;
  onSelect: (kind: AlternativeKind) => void;
  partial: boolean;
  current: boolean;
  busy: boolean;
}

const strategyLabels: Record<AlternativeKind, string> = {
  leave: "Leave on schedule",
  hold: "Hold for cargo",
  spare: "Use confirmed spare",
  smart_heuristic: "Smart heuristic",
  cp_sat: "CP-SAT optimizer",
};

function actionText(value: string): string {
  return value.replaceAll("_", " ");
}

export function DecisionBoard({
  comparison,
  selectedKind,
  onSelect,
  partial,
  current,
  busy,
}: DecisionBoardProps) {
  const reduceMotion = useReducedMotion();
  const recommended = comparison.alternatives.find(
    (alternative) =>
      alternative.kind === comparison.recommended_alternative_kind,
  );

  return (
    <section
      className="panel decision-panel"
      aria-labelledby="alternatives-heading"
    >
      <div className="panel-heading">
        <div>
          <p className="eyebrow">SERVICE & CASH COST</p>
          <h2 id="alternatives-heading">
            {current ? "Compare alternatives" : "Previous comparison"}
          </h2>
        </div>
        <span
          className={`completion-chip${partial ? " completion-chip--partial" : ""}`}
        >
          <span className="status-dot" />
          {partial
            ? "Partial · timeout"
            : comparison.is_complete
              ? "All strategies returned"
              : "Incomplete"}
        </span>
      </div>
      {partial && (
        <p className="inline-notice" role="status">
          The time limit interrupted some searches. Checked results may be
          suboptimal. A timeout without a plan leaves availability unknown.
        </p>
      )}
      {!comparison.is_fresh && (
        <p className="inline-notice inline-notice--warning" role="status">
          This comparison is not marked fresh by the backend. Run it again
          before saving a plan.
        </p>
      )}
      {!current && comparison.is_fresh && (
        <p className="inline-notice inline-notice--warning" role="status">
          Current controls, scenario version, or approval revision differ from
          this comparison. Refresh it before selecting or saving an alternative.
        </p>
      )}

      <div
        className="alternative-list"
        role="radiogroup"
        aria-label="Recovery alternative"
      >
        {comparison.alternatives.map((alternative, index) => {
          const plan = alternative.plan;
          const available = alternative.status === "available" && plan !== null;
          const isRecommended =
            current && alternative.kind === recommended?.kind;
          const selected = alternative.kind === selectedKind;
          const card = (
            <label
              className={[
                "alternative-card",
                selected ? "alternative-card--selected" : "",
                isRecommended ? "alternative-card--recommended" : "",
                !available ? "alternative-card--disabled" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              key={alternative.kind}
            >
              <input
                type="radio"
                name="recovery-alternative"
                value={alternative.kind}
                checked={selected}
                disabled={
                  busy ||
                  !alternative.is_fresh ||
                  !available ||
                  !comparison.is_fresh ||
                  !current
                }
                onChange={() => onSelect(alternative.kind)}
              />
              <span className="alternative-card-main">
                <span className="alternative-card-topline">
                  <strong>{strategyLabels[alternative.kind]}</strong>
                  {isRecommended && current && (
                    <span className="recommendation-badge">Recommended</span>
                  )}
                  {alternative.status === "timeout" && (
                    <span className="timeout-badge">Availability unknown</span>
                  )}
                </span>
                <span className="alternative-action">
                  {plan
                    ? `Executes ${alternative.executed_actions.map(actionText).join(" + ")}`
                    : (alternative.unavailable_reason ??
                      "This option has no feasible checked plan.")}
                </span>
                {plan ? (
                  <span className="alternative-metrics">
                    <span>{plan.metrics.on_time_count} on time</span>
                    <span>{plan.metrics.late_count} late</span>
                    <span>{plan.metrics.unassigned_count} unassigned</span>
                  </span>
                ) : (
                  <span className="alternative-metrics alternative-metrics--muted">
                    {alternative.status === "timeout"
                      ? "No result returned before the shared comparison deadline."
                      : "Unavailable under this scenario and its confirmed resources."}
                  </span>
                )}
              </span>
              <span className="alternative-cost">
                <span className="solver-status">
                  {alternative.solver_status?.replaceAll("_", " ") ?? "—"}
                </span>
                {plan ? (
                  <>
                    <strong>
                      ₹{plan.metrics.cash_cost_rupees.toLocaleString("en-IN")}
                    </strong>
                    <span>cash cost</span>
                  </>
                ) : (
                  <span className="alternative-status">
                    {alternative.status}
                  </span>
                )}
              </span>
            </label>
          );
          return reduceMotion ? (
            card
          ) : (
            <motion.div
              key={alternative.kind}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.26, delay: index * 0.035 }}
            >
              {card}
            </motion.div>
          );
        })}
      </div>
      {recommended?.plan && current && (
        <p className="recommendation-note">
          Recommended by the backend for the selected policy among returned
          checked plans.
          {partial && " Some strategies may be incomplete."}
        </p>
      )}
    </section>
  );
}
