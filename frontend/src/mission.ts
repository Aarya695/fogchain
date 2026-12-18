import type { LogisticsScenario, DecisionComparison } from "./api/types";
import type { UI } from "./locale";
import type { RecoveryView } from "./recovery";
import { snapshot, reasons, limit } from "./logistics";
export type Mood =
  | "greeting"
  | "idle"
  | "thinking"
  | "explaining"
  | "celebrating"
  | "concerned"
  | "failed";
interface State {
  scenario: LogisticsScenario | null;
  delay: number;
  view: RecoveryView;
  started: boolean;
  failed: boolean;
  busy: string | null;
  comparison: DecisionComparison | null;
}
export function mission(
  u: UI,
  { scenario: s, view, started, failed, busy, delay, comparison }: State,
) {
  const { t } = u;
  const state = (
    stage:
      | "WELCOME"
      | "DISRUPTION"
      | "PLANNING"
      | "COMPARISON"
      | "REVIEW"
      | "APPROVED"
      | "ERROR",
    mood: Mood,
    caption: string,
  ) => ({ stage, mood, caption });
  if (failed) return state("ERROR", "failed", t("errorLine"));
  if (busy === "comparing" || busy === "solving" || busy === "approving")
    return state(
      "PLANNING",
      "thinking",
      t(
        busy === "comparing"
          ? "planningLine"
          : busy === "approving"
            ? "recording"
            : "saving",
      ),
    );
  if (!s)
    return state(
      "WELCOME",
      started ? "idle" : "greeting",
      t(started ? "idleLine" : "welcomeLine"),
    );
  if (comparison && !comparison.alternatives.some((a) => a.plan))
    return state(
      "COMPARISON",
      "concerned",
      [
        t(comparison.is_complete ? "none" : "unknown"),
        ...new Set(
          comparison.alternatives
            .filter((a) => a.status === "unavailable")
            .map((a) => limit(a, u)),
        ),
        t("noChoice"),
      ].join(" "),
    );
  const p = view.plan;
  if (!p) {
    if (comparison) return state("COMPARISON", "concerned", t("unknown"));
    const { inbound: n, ready, spare } = snapshot(s);
    const valid = Number.isInteger(delay) && delay >= 0 && delay <= 1440;
    return state(
      "DISRUPTION",
      delay > 0 ? "concerned" : "idle",
      !valid
        ? t("invalid_inputs")
        : t(delay ? "concernLine" : "noDelay", {
            time: u.duration(delay),
            n,
            ready,
          }) + (spare.length ? " " + t("confirmedLine") : ""),
    );
  }
  const m = p.metrics,
    approved = view.phase === "Approved",
    draft = view.phase === "Saved draft";
  const consequence = t(u.hi ? "narrative" : "explainLine", {
    on: m.on_time_count,
    late: m.late_count,
    out: m.unassigned_count,
    remaining: t(m.unassigned_count ? "cargoLeft" : "noLeft", {
      out: m.unassigned_count,
    }),
    cash: m.cash_cost_rupees.toLocaleString("en-IN"),
  });
  const gain =
    m.on_time_count - (view.before?.metrics.on_time_count ?? m.on_time_count);
  if (approved)
    return state(
      "APPROVED",
      "celebrating",
      t(m.late_count || m.unassigned_count ? "approvedLine" : "successLine") +
        " " +
        consequence,
    );
  const lead = draft
    ? t("draft")
    : view.isRecommended
      ? t("recommended")
      : t("yourChoice");
  return state(
    draft ? "REVIEW" : "COMPARISON",
    p.selected_departure_ids.length ? "explaining" : "concerned",
    [
      lead + (u.hi ? "।" : "."),
      reasons(s, p, u),
      consequence,
      gain > 0 ? t("serviceGain", { n: gain }) : "",
      view.partial && !draft ? t("partial") + "." : "",
      draft ? t("reviewTitle") : t("prompt"),
    ]
      .filter(Boolean)
      .join(" "),
  );
}
