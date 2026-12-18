import type { Props } from "./UI";
import type { RecoveryPlan } from "../api/types";
import type { UI } from "../locale";
import { action, difference, reasons } from "../logistics";

export function Counts({ p, u }: { p: RecoveryPlan; u: UI }) {
  const m = p.metrics;
  const nums = [
    m.on_time_count,
    m.late_count,
    m.unassigned_count,
    m.delivered_count,
  ];
  return (
    <div className="counts">
      {(["timely", "late", "unallocated", "delivered"] as const).map((k, i) =>
        i !== 3 || nums[i] ? (
          <span key={k}>
            <b>{nums[i]}</b> {u.t(k)}
          </span>
        ) : null,
      )}
    </div>
  );
}
export function Result({ p, u, title }: { p: RecoveryPlan; u: UI; title: string }) {
  const m = p.metrics;
  return (
    <div className="result-line">
      <strong>{title}</strong>
      <strong>{u.money(m.cash_cost_rupees)}</strong>
      <div aria-hidden="true" className="band">
        {[
          m.on_time_count,
          m.late_count,
          m.unassigned_count,
          m.delivered_count,
        ].map((n, i) => (
          <i key={i} style={{ width: (n * 100) / m.shipment_count + "%" }} />
        ))}
      </div>
      <Counts p={p} u={u} />
    </div>
  );
}
export function Recovery({ controller: c }: Props) {
  const { plan, before, phase, partial, isRecommended } = c.recovery;
  const s = c.scenario;
  const u = c.ui,
    { t } = u;
  if (!s || !plan) return null;
  const preview = phase === "Preview";
  const best = c.comparisonIsCurrent
    ? c.comparison?.alternatives.find(
        (a) => a.kind === c.comparison?.recommended_alternative_kind,
      )?.plan
    : null;
  return (
    <section className="recovery sheet">
      <div className="choice-title">
        <span className="kicker">
          {t(
            preview
              ? isRecommended
                ? "recommended"
                : "yourChoice"
              : phase === "Approved"
                ? "approved"
                : "draft",
          )}
          {partial && preview ? " · " + t("partial") : ""}
        </span>
        <h2>{action(s, plan, u)}</h2>
        <p>{reasons(s, plan, u)}</p>
        {preview && best && !isRecommended && (
          <p className="safe">
            {t("recommended")} · {action(s, best, u)}
          </p>
        )}
        {preview && isRecommended && (
          <p>
            {t("best")}{" "}
            {t(
              (plan.policy + "Why") as
                | "balancedWhy"
                | "economyWhy"
                | "service_firstWhy",
            )}
          </p>
        )}
        <span className="tag">{t("checked")}</span>
      </div>
      <div className="change">
        <span className="kicker">
          {t("prediction")} · {t("cost")}
        </span>
        {before && <Result p={before} title={t("before")} u={u} />}
        <Result p={plan} title={t(before ? "after" : "prediction")} u={u} />
        <p>{before ? difference(before, plan, u) : t("noBaseline")}</p>
      </div>
    </section>
  );
}
