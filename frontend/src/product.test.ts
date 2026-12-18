import { describe, expect, it } from "vitest";
import { fleet } from "./world/useWorld";
import { localize } from "./locale";
import { messages } from "./messages";
import { mission } from "./mission";
import { grouped, snapshot, limit } from "./logistics";
import { recoveryView } from "./recovery";
import type {
  LogisticsScenario,
  DecisionComparison,
  RecoveryAlternative,
  RecoveryPlan,
} from "./api/types";

const en = localize("en"),
  hi = localize("hi");
const scenario = {
  disruption: { affected_trip_id: "in" },
  shipments: [
    { state: "inbound", inbound_trip_id: "in" },
    { state: "inbound", inbound_trip_id: "elsewhere" },
  ],
  vehicles: [{ status: "available" }],
  departures: [],
  warehouses: [],
} as unknown as LogisticsScenario;
const view = recoveryView({
  comparison: null,
  current: false,
  partial: false,
  selection: null,
  preview: false,
  saved: null,
  approved: false,
});
const inputs = {
  scenario,
  delay: 90,
  started: true,
  busy: null,
  failed: false,
  comparison: null,
  view,
};
const unavailable = {
  kind: "spare",
  status: "unavailable",
  plan: null,
  unavailable_reason:
    "No permitted departure exists for the confirmed spare in this scenario.",
} as RecoveryAlternative;
describe("Planning presentation", () => {
  it("does not fall back to an older approval when a new comparison has no recommendation", () => {
    const empty = recoveryView({
      comparison: null,
      current: true,
      partial: true,
      selection: null,
      preview: true,
      saved: { plan_id: "old" } as RecoveryPlan,
      approved: true,
    });
    expect(empty.plan).toBeNull();
    expect(empty.phase).toBe("Preview");
  });

  it("keeps all substitution fields aligned across languages", () => {
    for (const [k, [e, h]] of Object.entries(messages)) {
      expect(h.trim(), k).not.toBe("");
      expect((h.match(/{\w+}/g) ?? []).sort(), k).toEqual(
        (e.match(/{\w+}/g) ?? []).sort(),
      );
    }
    expect(hi.duration(130)).toBe("2 घंटे 10 मिनट");
    expect(en.money(1800)).toBe("₹1,800");
  });
  it("does not invent a spare or include another trip's cargo", () => {
    expect(fleet(scenario, null).filter((t) => t.spare)).toHaveLength(0);
    expect(snapshot(scenario)).toMatchObject({ spare: [], inbound: 1 });
    expect(mission(en, inputs).caption).not.toContain("spare");
    expect(mission(hi, inputs).caption).not.toContain("अतिरिक्त");
  });
  it("explains infeasibility without suggesting an unavailable spare", () => {
    const comparison = {
      alternatives: [unavailable],
      is_complete: true,
    } as DecisionComparison;
    const scene = mission(en, { ...inputs, comparison });
    expect(scene.mood).toBe("concerned");
    expect(scene.caption).toContain(en.t("none"));
    expect(scene.caption).toContain(en.t("noSlot"));
    expect(
      limit(
        {
          ...unavailable,
          unavailable_reason:
            "The least expensive permitted spare departure costs 1800 rupees, exceeding the 0 rupee operating budget.",
        },
        en,
      ),
    ).toContain("₹1,800");
  });
  it("distinguishes missing search results from proved infeasibility", () => {
    const comparison = {
      alternatives: [{ ...unavailable, status: "timeout" }],
      is_complete: false,
    } as DecisionComparison;
    const scene = mission(hi, { ...inputs, comparison });
    expect(scene.caption).toContain(hi.t("unknown"));
    expect(scene.caption).not.toContain(hi.t("none"));
  });
  it("groups exact allocation ties but preserves the strategy that won", () => {
    const a = (kind: string, id: string) =>
      ({
        kind,
        plan: {
          selected_departure_ids: ["d"],
          assignments: [{ shipment_id: id, departure_id: "d" }],
          objective_value: 1,
        } as RecoveryPlan,
      }) as RecoveryAlternative;
    const groups = grouped(
      [a("smart_heuristic", "A"), a("cp_sat", "A"), a("hold", "B")],
      "cp_sat",
    );
    expect(groups.map((g) => g.map((x) => x.kind))).toEqual([
      ["cp_sat", "smart_heuristic"],
      ["hold"],
    ]);
  });
  it("never introduces an approval from an error or planning event", () => {
    expect(mission(en, { ...inputs, busy: "comparing" })).toMatchObject({
      stage: "PLANNING",
      mood: "thinking",
    });
    expect(mission(hi, { ...inputs, failed: true })).toMatchObject({
      stage: "ERROR",
      mood: "failed",
    });
  });
});
