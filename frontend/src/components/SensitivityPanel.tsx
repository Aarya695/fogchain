import type { Props } from "./UI";
import { action } from "../logistics";
export function SensitivityPanel({ controller: c }: Props) {
  const { ui: u, session, scenario: s, sensitivity: r } = c,
    { t } = u;
  if (!s || !session) return null;
  const data =
    r?.available &&
    r.is_current &&
    r.sensitivity?.scenario_version === session.state_version &&
    r.sensitivity.scenario_id === s.scenario_id
      ? r.sensitivity
      : null;
  return (
    <details className="sheet samples">
      <summary>
        {t("samples")}{" "}
        {data &&
          " · " +
            t("sampleCount", {
              n: data.delay.points.length + data.budget.points.length,
            })}
      </summary>
      <button
        disabled={!!c.busy}
        onClick={() => c.loadSensitivity(session.session_id)}
      >
        {t(c.busy === "sensitivity" ? "loading" : "refresh")}
      </button>
      {!data ? (
        <p>{t("emptySamples")}</p>
      ) : (
        <>
          <p>{t("evidenceHint")}</p>
          <p className="sensitivity-version">
            {s.scenario_id} · {t("currentGrid")} v{data.scenario_version} ·{" "}
            {t(data.delay.policy)}
          </p>
          {(data.delay.flip_points.length > 0 ||
            data.budget.flip_points.length > 0) && <p>{t("brackets")}</p>}
          <div className="sample-grids">
            {([data.delay, data.budget] as const).map((grid, i) => (
              <section key={i}>
                <h3>{t(i ? "budget" : "delay")}</h3>
                {!grid.flip_points.length && <p>{t("stable")}</p>}
                {grid.flip_points.map((fp, j) => (
                  <p key={j} className="safe">
                    {"lower_delay_minutes" in fp
                      ? u.duration(fp.lower_delay_minutes) +
                        " – " +
                        u.duration(fp.upper_delay_minutes)
                      : u.money(fp.lower_budget_rupees) +
                        " – " +
                        u.money(fp.upper_budget_rupees)}{" "}
                    · {t(fp.from_action)} → {t(fp.to_action)}
                  </p>
                ))}
                {grid.points.map((point, j) => (
                  <div className="sample-row" key={j}>
                    <b>
                      {"estimated_delay_minutes" in point
                        ? u.duration(point.estimated_delay_minutes)
                        : u.money(point.budget_rupees)}
                    </b>{" "}
                    · {action(s, point.plan, u)} · {point.solver_status}
                  </div>
                ))}
              </section>
            ))}
          </div>
        </>
      )}
    </details>
  );
}
