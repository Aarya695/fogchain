import type {
  LogisticsScenario,
  RecoveryPlan,
  RecoveryAlternative,
} from "./api/types";
import type { UI } from "./locale";
export function snapshot(s: LogisticsScenario) {
  const inbound = s.shipments.filter(
    (x) =>
      x.state === "inbound" &&
      x.inbound_trip_id === s.disruption.affected_trip_id,
  ).length;
  const ready = s.shipments.filter((x) => x.state === "ready").length;
  const spare = s.vehicles.filter((x) => x.status === "confirmed_spare");
  const available = s.vehicles.filter((x) => x.status === "available");
  const scheduled = s.departures
    .filter((d) => d.action === "leave" && d.permitted)
    .sort((a, b) => Date.parse(a.depart_at) - Date.parse(b.depart_at))[0];
  return {
    inbound,
    ready,
    spare,
    available,
    scheduled,
    zone:
      s.warehouses.find(
        (w) => w.warehouse_id === scheduled?.origin_warehouse_id,
      )?.timezone ?? s.warehouses[0]?.timezone,
  };
}
export function journeys(s: LogisticsScenario, p: RecoveryPlan) {
  return s.departures
    .filter((d) => p.selected_departure_ids.includes(d.departure_id))
    .sort((a, b) => Date.parse(a.depart_at) - Date.parse(b.depart_at))
    .map((d) => {
      const cargo = p.assignments
        .filter((a) => a.departure_id === d.departure_id)
        .map((a) => s.shipments.find((x) => x.shipment_id === a.shipment_id)!);
      return {
        d,
        cargo,
        weight: cargo.reduce((n, x) => n + x.weight_kg, 0),
        late: cargo.filter(
          (x) => Date.parse(x.deadline_at) < Date.parse(d.arrive_at),
        ).length,
        destination:
          s.warehouses.find(
            (w) => w.warehouse_id === d.destination_warehouse_id,
          )?.name ?? d.destination_warehouse_id,
      };
    });
}
export function action(s: LogisticsScenario, p: RecoveryPlan, u: UI) {
  return (
    [...new Set(journeys(s, p).map(({ d }) => u.t(d.action)))].join(" + ") ||
    u.t("unassigned")
  );
}
export function reasons(s: LogisticsScenario, p: RecoveryPlan, u: UI) {
  const trips = journeys(s, p);
  if (!trips.length) return u.t("noTrip");
  const holds = new Map<number, { count: number; loads: number }>();
  const lines: string[] = [];
  for (const { d, cargo } of trips) {
    if (d.action === "hold") {
      const group = holds.get(d.hold_duration_minutes) ?? {
        count: 0,
        loads: 0,
      };
      group.count++;
      group.loads += cargo.length;
      holds.set(d.hold_duration_minutes, group);
    } else
      lines.push(
        u.t(
          d.action === "spare"
            ? "spareWhy"
            : d.action === "rollover"
              ? "rolloverWhy"
              : "readyLoad",
          { n: cargo.length },
        ),
      );
  }
  for (const [duration, { count, loads }] of holds)
    lines.push(
      u.t(count === 1 ? "holdWhy" : "holdGroup", {
        time: u.duration(duration),
        count,
        n: loads,
      }),
    );
  return lines.join(" ");
}
// Equivalent outcomes alone do not establish that the same cargo goes on the same trucks.
export function allocationKey(p: RecoveryPlan) {
  return JSON.stringify([
    [...p.selected_departure_ids].sort(),
    p.assignments
      .map((x) => JSON.stringify([x.shipment_id, x.departure_id]))
      .sort(),
  ]);
}
export function grouped(
  options: RecoveryAlternative[],
  recommended: string | null,
) {
  const groups = new Map<string, RecoveryAlternative[]>();
  for (const a of options) {
    const key = a.plan ? allocationKey(a.plan) : a.kind;
    const group = groups.get(key) ?? [];
    if (a.kind === recommended) group.unshift(a);
    else group.push(a);
    groups.set(key, group);
  }
  return [...groups.values()].sort(
    (a, b) =>
      Number(b[0]?.kind === recommended) - Number(a[0]?.kind === recommended),
  );
}
export function difference(before: RecoveryPlan, after: RecoveryPlan, u: UI) {
  const n = after.metrics.on_time_count - before.metrics.on_time_count;
  const price =
    after.metrics.cash_cost_rupees - before.metrics.cash_cost_rupees;
  if (u.hi)
    return [
      u.t("baseline"),
      u.t(n > 0 ? "changeMore" : n < 0 ? "changeLess" : "same", {
        n: Math.abs(n),
      }) + "।",
      u.t(price > 0 ? "costMore" : price < 0 ? "costLess" : "sameCost", {
        cash: u.money(Math.abs(price)),
      }) + "।",
    ].join(" ");
  return (
    u.t(n > 0 ? "changeMore" : n < 0 ? "changeLess" : "same", {
      n: Math.abs(n),
    }) +
    " " +
    u.t(price > 0 ? "costMore" : price < 0 ? "costLess" : "sameCost", {
      cash: u.money(Math.abs(price)),
    }) +
    " " +
    u.t("baseline")
  );
}

export function limit(a: RecoveryAlternative, u: UI) {
  if (a.status === "timeout") return u.t("timeout");
  // Only state a specific constraint when the service returned that reason.
  const reason = a.unavailable_reason ?? "";
  const costs = reason.match(
    /costs (\d+) rupees, exceeding the (\d+) rupee operating budget/,
  );
  if (costs)
    return u.t("budgetExceeded", {
      cash: u.money(Number(costs[1])),
      budget: u.money(Number(costs[2])),
    });
  return u.t(reason.startsWith("No permitted") ? "noSlot" : "unavailable");
}

// Name distinct allocations consistently when they have the same action label.
export function optionTitle(
  s: LogisticsScenario,
  p: RecoveryPlan,
  groups: RecoveryAlternative[][],
  u: UI,
) {
  const name = action(s, p, u);
  const matches = groups.filter(
    (g) => g[0]?.plan && action(s, g[0].plan, u) === name,
  );
  if (matches.length < 2) return name;
  const index = matches.findIndex((g) => g.some((a) => a.plan === p));
  return name + " · " + u.t("allocation", { n: index + 1 });
}
