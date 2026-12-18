export function displayPolicy(policy: string): string {
  return policy.replaceAll("_", " ");
}

export function formatTime(value: string, timeZone = "Asia/Kolkata"): string {
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  }).format(new Date(value));
}

export function explainCode(code: string): string {
  const explanations: Record<string, string> = {
    multiple_departure_actions_selected:
      "The checked plan combines more than one permitted departure action.",
    assignments_respect_estimated_readiness:
      "Shipments are assigned only where estimated cargo readiness permits loading.",
    some_shipments_unassigned:
      "Some shipments remain unassigned. Review their individual reasons below.",
    solver_timeout_fallback:
      "A bounded solver timeout triggered the deterministic fallback plan.",
    recommended_leave:
      "The selected departures leave on their scheduled variant.",
    recommended_hold: "A permitted departure is held to wait for cargo.",
    recommended_spare: "A confirmed spare vehicle is included in the plan.",
    recommended_combined: "The plan combines departure actions.",
    recommended_rollover: "The plan uses a permitted rollover departure.",
    recommended_unassigned: "No departure could be selected for this plan.",
  };
  return (
    explanations[code] ??
    code.replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase())
  );
}

export function actionLabel(action: string): string {
  return action.replaceAll("_", " ");
}
