import { DecisionBoard } from "./DecisionBoard";
import { grouped, optionTitle } from "../logistics";
import type { Props } from "./UI";
export function ComparisonSection({ controller: c }: Props) {
  const p = c.selectedComparisonAlternative?.plan;
  const { t } = c.ui;
  if (!c.comparison || !c.scenario) return null;
  return (
    <div className="decision-section">
      {c.comparisonIsCurrent ? (
        <DecisionBoard controller={c} />
      ) : (
        !c.approvalReceipt && <p className="warn">{t("changed")}</p>
      )}
      {!c.approvalReceipt && (
        <div className="decision-actions">
          <div>
            <strong>
              {p && c.comparisonIsCurrent
                ? optionTitle(
                    c.scenario,
                    p,
                    grouped(
                      c.comparison.alternatives,
                      c.comparison.recommended_alternative_kind,
                    ),
                    c.ui,
                  ) +
                  " · " +
                  c.ui.money(p.metrics.cash_cost_rupees)
                : t("choosePlan")}
            </strong>
            <small>{t("saveHint")}</small>
            {c.winter && p && c.comparisonIsCurrent && (
              <a href="#top">{t("watch")} ↑</a>
            )}
          </div>
          <button
            className="primary-button"
            disabled={!p || !c.comparisonIsCurrent || !!c.busy || !c.apiOnline}
            onClick={c.saveSelectedPlan}
          >
            {t(c.busy === "solving" ? "saving" : "save")}
          </button>
        </div>
      )}
    </div>
  );
}
