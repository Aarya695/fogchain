import type { Props } from "./UI";
import { method } from "./DecisionBoard";
export function SessionRecord({ controller: c }: Props) {
  const { session, scenario: s, comparison, ui: u } = c,
    { t } = u;
  if (!session || !s) return null;
  const cp = comparison?.alternatives.find((a) => a.kind === "cp_sat")?.plan;
  const h = comparison?.alternatives.find(
    (a) => a.kind === "smart_heuristic",
  )?.plan;
  return (
    <>
      <div className="mission-strip">
        <div>
          {t("session")} · <strong>{session.session_id}</strong>
        </div>
        <span className="version-pill">
          v{session.state_version} · r{session.approved_revision}
        </span>
        <div>
          {s.scenario_id} · {t("seed")} {s.seed} · {t("source")}{" "}
          {s.provenance.source} · {s.provenance.generator_version}
        </div>
        <div>
          {t("expires")} · {u.date(session.expires_at)}
        </div>
      </div>
      {comparison && (
        <>
          <h3>{t("methods")}</h3>
          {!c.comparisonIsCurrent && <p>{t("changed")}</p>}
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  {(
                    [
                      "algorithm",
                      "status",
                      "checked",
                      "objective",
                      "timely",
                      "late",
                      "unallocated",
                      "cost",
                      "penalty",
                      "changes",
                      "tardy",
                    ] as const
                  ).map((k) => (
                    <th key={k}>{t(k)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {comparison.alternatives.map((a) => {
                  const p = a.plan,
                    m = p?.metrics;
                  return (
                    <tr key={a.kind}>
                      <th>{method(a.kind, c)}</th>
                      <td>{a.solver_status ?? a.status}</td>
                      <td>{p?.checked ? "✓" : "—"}</td>
                      <td>{p?.objective_value ?? "—"}</td>
                      {[
                        m?.on_time_count,
                        m?.late_count,
                        m?.unassigned_count,
                        m?.cash_cost_rupees,
                        m?.service_penalty_rupees,
                        m?.change_penalty_rupees,
                        m?.total_tardiness_minutes,
                      ].map((v, i) => (
                        <td key={i}>{v ?? "—"}</td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {cp && h && cp.objective_value === h.objective_value && (
            <p>
              CP-SAT = Heuristic · {t("objective")} {cp.objective_value}
            </p>
          )}
          {comparison.alternatives.map(
            (a) =>
              a.unavailable_reason && (
                <p key={a.kind}>
                  {method(a.kind, c)} · {a.unavailable_reason}
                </p>
              ),
          )}
        </>
      )}
      {c.activePlan && (
        <p>
          {c.activePlan.solver_status} · {t("objective")}{" "}
          {c.activePlan.objective_value} ·{" "}
          {c.activePlan.explanation_codes.join(" · ")}
        </p>
      )}
      <details>
        <summary>{t("constraints")}</summary>
        {s.vehicles.map((v) => (
          <p key={v.vehicle_id}>
            {v.vehicle_id} ·{" "}
            {u.label(v.status === "available" ? "availableStatus" : v.status)} ·{" "}
            {v.capacity_kg} {t("kg")}{" "}
            {v.volume_capacity_l !== null
              ? " / " + v.volume_capacity_l + " L"
              : ""}{" "}
            · {v.current_warehouse_id} · {u.date(v.available_from)} –{" "}
            {u.date(v.available_until)}
          </p>
        ))}
        {s.warehouses.map((w) => (
          <p key={w.warehouse_id}>
            {w.warehouse_id} · {t("docks")} {w.loading_docks}/
            {w.receiving_docks} · {w.timezone} · {t("loadingWindow")}{" "}
            {w.loading_windows
              .map(
                (x) =>
                  u.date(x.start, w.timezone) +
                  " – " +
                  u.date(x.end, w.timezone),
              )
              .join(", ")}
          </p>
        ))}
      </details>
    </>
  );
}
