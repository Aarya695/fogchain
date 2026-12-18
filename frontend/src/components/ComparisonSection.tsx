import { DecisionBoard } from "./DecisionBoard";
import type { FogChainController } from "../useFogChain";

export function ComparisonSection({
  controller,
}: {
  controller: FogChainController;
}) {
  const {
    comparison,
    selectedKind,
    setSelectedKind,
    setSantaMood,
    busy,
    session,
    scenario,
    comparisonIsCurrent,
    comparisonIsPartial,
    selectedComparisonAlternative,
    saveSelectedPlan,
  } = controller;
  if (!session || !scenario) return null;
  return (
    <>
      {comparison && (
        <section
          id="choices"
          className="decision-section"
          aria-label="Plan comparison"
        >
          <DecisionBoard
            comparison={comparison}
            selectedKind={selectedKind}
            busy={busy !== null}
            onSelect={(kind) => {
              setSelectedKind(kind);
              setSantaMood("explaining");
            }}
            partial={comparisonIsPartial}
            current={comparisonIsCurrent}
          />

          <div className="decision-actions">
            <div>
              <p className="eyebrow">OPERATOR SELECTION</p>
              <strong>
                {selectedComparisonAlternative?.plan
                  ? selectedComparisonAlternative.plan.recommended_action.replaceAll(
                      "_",
                      " ",
                    )
                  : "Choose an available alternative"}
              </strong>
              <span>
                Saving recomputes and checks the plan. Human approval is a
                separate step.
              </span>
            </div>
            <button
              className="primary-button"
              type="button"
              onClick={saveSelectedPlan}
              disabled={
                !comparisonIsCurrent ||
                !selectedComparisonAlternative?.plan ||
                selectedComparisonAlternative.status !== "available" ||
                busy !== null
              }
            >
              {busy === "solving"
                ? "Verifying and saving…"
                : "Save selected checked plan"}
              <span aria-hidden="true">→</span>
            </button>
          </div>
        </section>
      )}
    </>
  );
}
