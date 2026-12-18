import type {
  DecisionComparison,
  RecoveryPlan,
  RecoveryAlternative,
  ScheduledDeparture,
} from "./api/types";
export const cash = (value: number) => "₹" + value.toLocaleString("en-IN");
export function actionName(
  plan: RecoveryPlan,
  departures: ScheduledDeparture[],
) {
  const actions = [
    ...new Set(
      departures
        .filter((d) => plan.selected_departure_ids.includes(d.departure_id))
        .map((d) => d.action),
    ),
  ];
  return (
    actions
      .map(
        (x) =>
          ({
            leave: "Leave on schedule",
            hold: "Hold for cargo",
            spare: "Use a confirmed spare",
            rollover: "Roll over",
          })[x],
      )
      .join(" + ") || "No scheduled departure"
  );
}
export function difference(before: RecoveryPlan, after: RecoveryPlan) {
  const change = after.metrics.on_time_count - before.metrics.on_time_count;
  const cost = after.metrics.cash_cost_rupees - before.metrics.cash_cost_rupees;
  return (
    (change === 0
      ? "Same on-time count"
      : Math.abs(change) + (change > 0 ? " more" : " fewer") + " on time") +
    (cost === 0
      ? " at the same cash cost"
      : " for " + cash(Math.abs(cost)) + (cost > 0 ? " more" : " less"))
  );
}
interface View {
  comparison: DecisionComparison | null;
  current: boolean;
  partial: boolean;
  selection: RecoveryAlternative | null;
  preview: boolean;
  saved: RecoveryPlan | null;
  approved: boolean;
  departures: ScheduledDeparture[];
}
export function recoveryView({
  comparison,
  current,
  partial,
  selection,
  preview,
  saved,
  approved,
  departures,
}: View) {
  const options = comparison?.alternatives;
  const isRecommended =
    !!selection?.plan &&
    current &&
    selection.kind === comparison?.recommended_alternative_kind;
  const recommended = current
    ? options?.find((a) => a.kind === comparison?.recommended_alternative_kind)
        ?.plan
    : null;
  const choice = current && preview ? selection?.plan : null;
  const plan = choice ?? saved;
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
  const phase = choice ? "Preview" : approved ? "Approved" : "Saved draft";
  return {
    plan,
    before,
    phase,
    partial,
    isRecommended,
    chosen: plan ? actionName(plan, departures) : "",
    recommendation: recommended ? actionName(recommended, departures) : null,
  };
}
export type RecoveryView = ReturnType<typeof recoveryView>;
export function describeResult(view: RecoveryView) {
  const { plan, phase } = view;
  if (!plan) return "";
  const m = plan.metrics;
  const lead =
    phase === "Approved"
      ? "Approval recorded."
      : phase === "Preview"
        ? "Here’s the selected option."
        : "Here’s your checked draft.";
  const outcome =
    "We expect " +
    m.on_time_count +
    " on time, " +
    m.late_count +
    " late and " +
    m.unassigned_count +
    " unassigned.";
  const trade =
    "The plan costs " + m.cash_cost_rupees.toLocaleString("en-IN") + " rupees.";
  return [lead, outcome, trade].join(" ");
}
