import { journeys, optionTitle, grouped, reasons, limit } from "../logistics";
import { Counts } from "./Recovery";
import type { Props } from "./UI";
import type { AlternativeKind } from "../api/types";
export function method(kind: AlternativeKind, c: Props["controller"]) {
  return kind === "cp_sat"
    ? "CP-SAT"
    : kind === "smart_heuristic"
      ? "Heuristic"
      : c.ui.t(kind);
}
export function DecisionBoard({ controller: c }: Props) {
  const { comparison: comp, scenario: s, ui: u } = c;
  const { t } = u;
  if (!comp || !s) return null;
  const options = grouped(comp.alternatives, comp.recommended_alternative_kind);
  const none = !comp.alternatives.some((a) => a.plan);
  return (
    <section className="decision-panel" id="choices">
      <div className="row">
        <h2>{t(c.winter ? "pick" : "choosePlan")}</h2>
        <span className="completion-chip">
          {c.comparisonIsPartial
            ? t("partial")
            : t("options") + " · " + options.length}
        </span>
      </div>
      {c.comparisonIsPartial && <p className="warn">{t("partialSearch")}</p>}
      {none && (
        <p className="warn">
          {t(comp.is_complete ? "none" : "unknown")} {t("noChoice")}
        </p>
      )}
      {!none && !comp.recommended_alternative_kind && <p>{t("unknown")}</p>}
      <div
        className="alternatives"
        role="radiogroup"
        aria-label={t("choosePlan")}
      >
        {options.map((group) => {
          const first = group[0]!;
          const p = first.plan;
          const chosen = group.some((a) => a.kind === c.selectedKind);
          const best = first.kind === comp.recommended_alternative_kind;
          const title = p
            ? optionTitle(s, p, options, u)
            : first.kind === "cp_sat" || first.kind === "smart_heuristic"
              ? method(first.kind, c)
              : t(first.kind);
          return (
            <article
              className={"option sheet" + (chosen ? " picked" : "")}
              key={first.kind}
            >
              {group.map((a, i) => (
                <label
                  key={a.kind}
                  className={
                    "alternative-card" +
                    (i ? " equivalent" : "") +
                    (best && !i ? " alternative-card--recommended" : "")
                  }
                >
                  <input
                    type="radio"
                    name="recovery-alternative"
                    value={a.kind}
                    disabled={
                      !!c.busy ||
                      !a.is_fresh ||
                      !a.plan ||
                      !c.comparisonIsCurrent
                    }
                    checked={c.selectedKind === a.kind}
                    onChange={() => c.setSelectedKind(a.kind)}
                  />
                  {i === 0 ? (
                    <>
                      <span className="name">{title}</span>
                      {best && (
                        <span className="tag">
                          {t("recommended")}
                          <span className="reader"> · {method(a.kind, c)}</span>
                        </span>
                      )}
                      {p ? (
                        <>
                          <p>{reasons(s, p, u)}</p>
                          <Counts p={p} u={u} />
                          <strong>
                            {u.money(p.metrics.cash_cost_rupees)} ·{" "}
                            {t("feasible")}
                          </strong>
                        </>
                      ) : (
                        <p>{limit(a, u)}</p>
                      )}
                    </>
                  ) : (
                    <span>
                      {t("samePlan")} · {method(a.kind, c)}
                    </span>
                  )}
                </label>
              ))}
              {group.length > 1 && <small>{t("equivalent")}</small>}
              {p && (
                <details>
                  <summary>{t("cargo")}</summary>
                  {journeys(s, p).map(({ d, cargo }) => (
                    <p key={d.departure_id}>
                      <b>
                        {d.vehicle_id} · {cargo.length} {t("shipments")}
                      </b>
                      <br />
                      {cargo.map((x) => x.shipment_id).join(", ")}
                    </p>
                  ))}
                </details>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
