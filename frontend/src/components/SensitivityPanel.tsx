import type { SensitivityResponse } from "../api/types";

interface SensitivityPanelProps {
  result: SensitivityResponse | null;
  expectedVersion: number | null;
  loading: boolean;
  disabled: boolean;
  onRefresh: () => void;
}

function actionLabel(action: string): string {
  return action.replaceAll("_", " ");
}

export function SensitivityPanel({
  result,
  expectedVersion,
  loading,
  disabled,
  onRefresh,
}: SensitivityPanelProps) {
  const sensitivity = result?.sensitivity ?? null;
  const current =
    result?.available === true &&
    result.is_current &&
    sensitivity !== null &&
    (expectedVersion === null ||
      sensitivity.scenario_version === expectedVersion);

  return (
    <section
      className="panel sensitivity-panel"
      aria-labelledby="sensitivity-heading"
    >
      <div className="panel-heading">
        <div>
          <p className="eyebrow">PRECOMPUTED SCENARIO SAMPLES</p>
          <h2 id="sensitivity-heading">Where the decision changes</h2>
        </div>
        <button
          className="quiet-button"
          type="button"
          onClick={onRefresh}
          disabled={disabled}
        >
          {loading ? "Checking…" : "Refresh"}
        </button>
      </div>

      {result === null && (
        <p className="empty-note">
          Sensitivity has not been checked for this session yet.
        </p>
      )}
      {result !== null && !current && (
        <div className="sensitivity-empty" role="status">
          <span className="empty-mark" aria-hidden="true">
            —
          </span>
          <div>
            <strong>
              {sensitivity
                ? "Stored samples are stale"
                : "No precomputed samples available"}
            </strong>
            <p>
              {sensitivity
                ? `These results belong to scenario version ${sensitivity.scenario_version}; the current version is ${expectedVersion ?? "not loaded"}.`
                : "This endpoint does not calculate sensitivity on demand. Prepare the delay and budget grids in the backend, then refresh."}
            </p>
          </div>
        </div>
      )}

      {current && sensitivity && (
        <>
          <div className="sensitivity-version">
            <span className="status-dot" />
            Current for scenario version {sensitivity.scenario_version}
          </div>
          <div className="sensitivity-columns">
            <div className="sensitivity-column">
              <div className="sensitivity-subhead">
                <h3>Estimated inbound delay</h3>
                <span>{sensitivity.delay.points.length} samples</span>
              </div>
              <p className="micro-copy">
                Each marker is one backend solve; connecting ranges are not
                interpolated thresholds.
              </p>
              <div className="sample-list">
                {sensitivity.delay.points.map((point) => (
                  <div
                    className="sample-row"
                    key={`delay-${point.estimated_delay_minutes}`}
                  >
                    <span>{point.estimated_delay_minutes} min</span>
                    <strong>{actionLabel(point.recommended_action)}</strong>
                    <span className="sample-status">{point.solver_status}</span>
                  </div>
                ))}
              </div>
              <div className="flip-list">
                <span className="eyebrow">SAMPLED DECISION BRACKETS</span>
                {sensitivity.delay.flip_points.length === 0 ? (
                  <p>No action changes were observed across these samples.</p>
                ) : (
                  sensitivity.delay.flip_points.map((flip, index) => (
                    <p key={`delay-flip-${index}`}>
                      {flip.lower_delay_minutes}–{flip.upper_delay_minutes} min
                      <span>
                        {actionLabel(flip.from_action)} →{" "}
                        {actionLabel(flip.to_action)}
                      </span>
                    </p>
                  ))
                )}
              </div>
            </div>

            <div className="sensitivity-column">
              <div className="sensitivity-subhead">
                <h3>Recovery budget</h3>
                <span>{sensitivity.budget.points.length} samples</span>
              </div>
              <p className="micro-copy">
                Cash costs and actions are those returned for each tested
                budget.
              </p>
              <div className="sample-list">
                {sensitivity.budget.points.map((point) => (
                  <div
                    className="sample-row"
                    key={`budget-${point.budget_rupees}`}
                  >
                    <span>₹{point.budget_rupees.toLocaleString("en-IN")}</span>
                    <strong>{actionLabel(point.recommended_action)}</strong>
                    <span className="sample-status">
                      ₹
                      {point.plan.metrics.cash_cost_rupees.toLocaleString(
                        "en-IN",
                      )}
                    </span>
                  </div>
                ))}
              </div>
              <div className="flip-list">
                <span className="eyebrow">SAMPLED DECISION BRACKETS</span>
                {sensitivity.budget.flip_points.length === 0 ? (
                  <p>No action changes were observed across these samples.</p>
                ) : (
                  sensitivity.budget.flip_points.map((flip, index) => (
                    <p key={`budget-flip-${index}`}>
                      ₹{flip.lower_budget_rupees.toLocaleString("en-IN")}–₹
                      {flip.upper_budget_rupees.toLocaleString("en-IN")}
                      <span>
                        {actionLabel(flip.from_action)} →{" "}
                        {actionLabel(flip.to_action)}
                      </span>
                    </p>
                  ))
                )}
              </div>
            </div>
          </div>
        </>
      )}
      <p className="micro-copy sensitivity-footnote">
        Samples are version-bound and precomputed outside the synchronous API.
        Brackets show adjacent tested points, not exact thresholds.
      </p>
    </section>
  );
}
