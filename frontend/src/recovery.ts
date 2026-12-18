import type {
  DecisionComparison,
  RecoveryPlan,
  RecoveryAlternative,
} from "./api/types";
interface View {
  comparison: DecisionComparison | null;
  current: boolean;
  partial: boolean;
  selection: RecoveryAlternative | null;
  preview: boolean;
  saved: RecoveryPlan | null;
  approved: boolean;
}
export function recoveryView({
  comparison,
  current,
  partial,
  selection,
  preview,
  saved,
  approved,
}: View) {
  const options = comparison?.alternatives;
  const isRecommended =
    !!selection?.plan &&
    current &&
    selection.kind === comparison?.recommended_alternative_kind;
  const choosing = current && preview;
  const plan = choosing ? (selection?.plan ?? null) : saved;
  const baseline = options?.find((a) => a.kind === "leave")?.plan;
  // After saving edited inputs the preview's projected version becomes the stored one.
  // Only compare results for that same version, scenario, budget and policy.
  const before =
    plan &&
    baseline &&
    baseline.scenario_version === plan.scenario_version &&
    baseline.scenario_id === plan.scenario_id &&
    baseline.policy === plan.policy &&
    baseline.metrics.budget_rupees === plan.metrics.budget_rupees
      ? baseline
      : null;
  const phase = choosing ? "Preview" : approved ? "Approved" : "Saved draft";
  return {
    plan,
    before,
    phase,
    partial,
    isRecommended,
  };
}
export type RecoveryView = ReturnType<typeof recoveryView>;
