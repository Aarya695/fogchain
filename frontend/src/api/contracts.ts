import { z } from "zod";
import type * as T from "./types";

const text = z.string().trim().min(1);
const time = z.iso.datetime({ offset: true });
const count = z.int().nonnegative();
const version = z.int().positive();
const policy = z.enum(["economy", "balanced", "service_first"]);
const kind = z.enum(["leave", "hold", "spare", "smart_heuristic", "cp_sat"]);
const action = z.enum(["leave", "hold", "spare", "rollover"]);
const recommendation = action.or(z.enum(["combined", "unassigned"]));
const shipmentState = z.enum(["ready", "inbound", "in_transit", "delivered"]);
const unique = (values: string[]) => new Set(values).size === values.length;
const provenance = z
  .object({
    kind: z.enum(["synthetic", "observed", "forecast", "operator", "derived"]),
    source: text,
    source_url: z.url({ protocol: /^https?$/ }).nullable(),
    observed_at: time.nullable(),
    fetched_at: time.nullable(),
    valid_for: time.nullable(),
    seed: count.nullable(),
    generator_version: text.nullable(),
    quality_notes: z.array(text),
  })
  .refine((p) => p.kind !== "synthetic" || p.seed !== null);
const windowSchema = z
  .object({ start: time, end: time })
  .refine((w) => Date.parse(w.start) < Date.parse(w.end));
const scenario = z
  .object({
    scenario_id: text,
    seed: count,
    state_version: version,
    created_at: time,
    provenance,
    warehouses: z
      .array(
        z.object({
          warehouse_id: text,
          name: text,
          timezone: text.refine((zone) => {
            try {
              new Intl.DateTimeFormat("en", { timeZone: zone });
              return true;
            } catch {
              return false;
            }
          }),
          loading_docks: version,
          receiving_docks: version,
          dock_slot_minutes: version,
          loading_windows: z.array(windowSchema).nonempty(),
          receiving_windows: z.array(windowSchema).nonempty(),
          provenance,
        }),
      )
      .nonempty(),
    vehicles: z
      .array(
        z.object({
          vehicle_id: text,
          current_warehouse_id: text,
          capacity_kg: version,
          volume_capacity_l: version.nullable(),
          available_from: time,
          available_until: time,
          status: z.enum(["available", "confirmed_spare", "unavailable"]),
          fixed_commitments: z.array(windowSchema),
          provenance,
        }),
      )
      .nonempty(),
    shipments: z
      .array(
        z.object({
          shipment_id: text,
          origin_warehouse_id: text,
          destination_warehouse_id: text,
          weight_kg: version,
          volume_l: version.nullable(),
          estimated_ready_at: time,
          deadline_at: time,
          priority: version.max(5),
          state: shipmentState,
          locked_departure_id: text.nullable(),
          original_departure_id: text.nullable(),
          inbound_trip_id: text.nullable(),
          provenance,
        }),
      )
      .nonempty(),
    departures: z.array(
      z.object({
        departure_id: text,
        pattern_id: text,
        vehicle_id: text,
        origin_warehouse_id: text,
        destination_warehouse_id: text,
        action,
        load_start: time,
        load_end: time,
        depart_at: time,
        arrive_at: time,
        vehicle_release_at: time,
        original_departure_at: time.nullable(),
        receiving_unload_minutes: count,
        activation_cost_rupees: count,
        hold_cost_rupees_per_minute: count,
        hold_duration_minutes: count,
        permitted: z.boolean(),
        provenance,
      }),
    ),
    disruption: z.object({
      event_id: text,
      affected_trip_id: text,
      scheduled_arrival_at: time,
      estimated_delay_minutes: count.max(1440),
      transfer_minutes: count,
      recorded_at: time,
      latest_hold_until: time.nullable(),
      source: text,
      provenance,
    }),
    operating_budget_rupees: count,
    cost_policy: z.object({
      policy,
      hold_cost_rupees_per_minute: count,
      spare_activation_cost_rupees: count,
      late_penalty_rupees_by_priority: z.array(count).length(5),
      unassigned_penalty_rupees_by_priority: z.array(count).length(5),
      tardiness_rupees_per_minute: count,
      change_penalty_rupees: count,
      economy_service_weight_percent: count.max(100),
    }),
  })
  .refine(
    (s) =>
      unique(s.shipments.map((x) => x.shipment_id)) &&
      unique(s.departures.map((x) => x.departure_id)),
  );

const metrics = z
  .object({
    shipment_count: version,
    on_time_count: count,
    late_count: count,
    unassigned_count: count,
    delivered_count: count,
    total_tardiness_minutes: count,
    cash_cost_rupees: count,
    service_penalty_rupees: count,
    change_penalty_rupees: count,
    budget_rupees: count,
  })
  .refine(
    (m) =>
      m.cash_cost_rupees <= m.budget_rupees &&
      m.shipment_count ===
        m.on_time_count + m.late_count + m.unassigned_count + m.delivered_count,
  );
const assignment = z
  .object({
    shipment_id: text,
    departure_id: text.nullable(),
    unassigned_reason: text.nullable(),
    shipment_state: shipmentState,
  })
  .refine((a) =>
    a.shipment_state === "delivered"
      ? !a.departure_id && !a.unassigned_reason
      : Boolean(a.departure_id) !== Boolean(a.unassigned_reason),
  );
const plan = z
  .object({
    plan_id: text,
    scenario_id: text,
    scenario_version: version,
    base_approval_revision: count,
    policy,
    solver_status: z.enum([
      "OPTIMAL",
      "FEASIBLE",
      "HEURISTIC",
      "HEURISTIC_BOUNDED",
      "HEURISTIC_TIMEOUT_PARTIAL",
      "FALLBACK_HEURISTIC",
      "FALLBACK_HEURISTIC_PARTIAL",
    ]),
    recommended_action: recommendation,
    checked: z.literal(true),
    selected_departure_ids: z.array(text).refine(unique),
    assignments: z.array(assignment),
    metrics,
    objective_value: z.number().nonnegative().refine(Number.isInteger),
    explanation_codes: z.array(text),
    created_at: time,
  })
  .refine((p) => {
    const used = new Set(
      p.assignments.flatMap((a) => (a.departure_id ? [a.departure_id] : [])),
    );
    return (
      p.assignments.length === p.metrics.shipment_count &&
      unique(p.assignments.map((a) => a.shipment_id)) &&
      p.assignments.filter((a) => a.unassigned_reason).length ===
        p.metrics.unassigned_count &&
      p.assignments.filter((a) => a.shipment_state === "delivered").length ===
        p.metrics.delivered_count &&
      used.size === p.selected_departure_ids.length &&
      p.selected_departure_ids.every((id) => used.has(id))
    );
  });
const alternative = z
  .object({
    kind,
    status: z.enum(["available", "timeout", "unavailable"]),
    available: z.boolean().nullable(),
    permitted_actions: z.array(action),
    executed_actions: z.array(action),
    solver_status: text.nullable(),
    timed_out: z.boolean(),
    is_fresh: z.boolean(),
    approval_eligible: z.literal(false),
    unavailable_reason: text.nullable(),
    plan: plan.nullable(),
  })
  .refine((a) => {
    if (a.status === "available")
      return (
        a.available === true &&
        a.is_fresh &&
        a.plan !== null &&
        a.plan.solver_status === a.solver_status &&
        !a.unavailable_reason &&
        a.executed_actions.every((x) => a.permitted_actions.includes(x)) &&
        (a.kind === "cp_sat" ||
          a.kind === "smart_heuristic" ||
          a.executed_actions.includes(a.kind))
      );
    return (
      !a.plan &&
      !!a.unavailable_reason &&
      (a.status === "timeout"
        ? a.available === null && a.timed_out && a.solver_status === "TIMEOUT"
        : a.available === false && !a.timed_out)
    );
  });
export const comparisonSchema = z
  .object({
    base_state_version: version,
    base_approval_revision: count,
    comparison: z.object({
      scenario_id: text,
      scenario_version: version,
      estimated_delay_minutes: count,
      budget_rupees: count,
      recommended_plan_id: text.nullable(),
      recommended_alternative_kind: kind.nullable(),
      alternatives: z.array(alternative).length(5),
      provenance,
      is_fresh: z.boolean(),
      is_complete: z.boolean(),
    }),
  })
  .refine(
    ({ comparison: c, base_state_version: v, base_approval_revision: r }) => {
      const selected = c.alternatives.find(
        (a) => a.kind === c.recommended_alternative_kind,
      );
      return (
        unique(c.alternatives.map((a) => a.kind)) &&
        [v, v + 1].includes(c.scenario_version) &&
        c.is_complete === c.alternatives.every((a) => !a.timed_out) &&
        c.alternatives.every(
          (a) =>
            !a.plan ||
            (a.plan.scenario_id === c.scenario_id &&
              a.plan.scenario_version === c.scenario_version &&
              a.plan.metrics.budget_rupees === c.budget_rupees &&
              a.plan.base_approval_revision === r),
        ) &&
        (c.recommended_alternative_kind === null
          ? c.recommended_plan_id === null
          : !!selected?.plan && selected.plan.plan_id === c.recommended_plan_id)
      );
    },
  ) satisfies z.ZodType<T.ComparisonResponse>;

const status = z.object({
  plan,
  is_current: z.boolean(),
  is_approved: z.boolean(),
  stale: z.boolean(),
  approval_eligible: z.boolean(),
});
const validStatus = (s: T.PlanDetailResponse) =>
  (!s.stale || !s.approval_eligible) &&
  (s.is_current || s.stale) &&
  s.approval_eligible === (s.is_current && !s.is_approved && !s.stale);
export const detailSchema = status.refine(
  validStatus,
) satisfies z.ZodType<T.PlanDetailResponse>;
export const solveSchema = status
  .extend({
    selected_alternative_kind: kind,
    state_version: version,
    approved_revision: count,
    deduplicated: z.boolean(),
  })
  .refine(
    (s) =>
      validStatus(s) &&
      s.is_current === (s.plan.scenario_version === s.state_version) &&
      (!s.approval_eligible ||
        s.plan.base_approval_revision === s.approved_revision),
  ) satisfies z.ZodType<T.SolveResponse>;
export const approvalSchema = z
  .object({
    session_id: text,
    plan_id: text,
    approved: z.literal(true),
    human_approval_only: z.literal(true),
    state_version: version,
    approval_revision: version,
    deduplicated: z.boolean(),
    current_state_version: version,
    current_approval_revision: version,
    current_approved_plan_id: text,
  })
  .refine(
    (a) =>
      a.current_state_version >= a.state_version &&
      a.current_approval_revision >= a.approval_revision &&
      (a.approval_revision !== a.current_approval_revision ||
        a.plan_id === a.current_approved_plan_id),
  ) satisfies z.ZodType<T.ApprovalResponse>;
export const sessionSchema = z
  .object({
    session_id: text,
    state_version: version,
    approved_revision: count,
    expires_at: time,
    draft_plan_id: text.nullable(),
    approved_plan_id: text.nullable(),
    scenario,
  })
  .refine(
    (s) =>
      s.state_version === s.scenario.state_version &&
      s.approved_revision > 0 === !!s.approved_plan_id &&
      (!s.draft_plan_id || s.draft_plan_id !== s.approved_plan_id),
  ) satisfies z.ZodType<T.SessionDetailResponse>;
export const createdSchema = z.object({
  session_id: text,
  scenario_id: text,
  state_version: version,
  approved_revision: count,
  shipment_count: version,
  provenance,
  expires_at: time,
}) satisfies z.ZodType<T.CreateSessionResponse>;
export const catalogSchema = z.object({
  scenarios: z
    .array(
      z.object({
        catalog_id: z.enum(["CANONICAL-30", "SEEDED-100"]),
        scenario_id: text,
        shipment_count: version,
        provenance,
      }),
    )
    .nonempty(),
}) satisfies z.ZodType<T.ScenarioCatalogResponse>;
export const healthSchema = z.object({
  status: z.literal("ok"),
  service: z.literal("fogchain-api"),
  api_version: z.literal("1"),
});
export const weatherSchema = z.object({
  weather: z
    .object({
      provider: text,
      location_label: text,
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      current_time: time,
      retrieved_at: time,
      visibility_m: z.number().nonnegative(),
      weather_code: count.max(99),
      temperature_c: z.number(),
      relative_humidity_percent: z.number().min(0).max(100),
      availability: z.enum(["live_forecast", "cached_forecast"]),
      stale: z.boolean(),
      attribution: text,
      provenance,
    })
    .refine(
      (w) =>
        w.provenance.kind === "forecast" &&
        !!w.provenance.source_url &&
        !!w.provenance.valid_for &&
        !!w.provenance.fetched_at,
    ),
}) satisfies z.ZodType<T.WeatherResponse>;
const point = z.object({
  recommended_action: recommendation,
  solver_status: text,
  plan,
});
const validPoint = (p: T.DelaySensitivityPoint | T.BudgetSensitivityPoint) =>
  p.plan.recommended_action === p.recommended_action &&
  p.plan.solver_status === p.solver_status;
const flip = z.object({
  from_action: recommendation,
  to_action: recommendation,
});
const grid = z.object({ scenario_id: text, scenario_version: version, policy });
const samples = z
  .object({
    scenario_id: text,
    scenario_version: version,
    delay: grid.extend({
      budget_rupees: count,
      method: text,
      points: z
        .array(
          point.extend({ estimated_delay_minutes: count }).refine(validPoint),
        )
        .min(1)
        .max(17),
      flip_points: z.array(
        flip
          .extend({ lower_delay_minutes: count, upper_delay_minutes: count })
          .refine((f) => f.lower_delay_minutes < f.upper_delay_minutes),
      ),
    }),
    budget: grid.extend({
      points: z
        .array(
          point
            .extend({ budget_rupees: count, dominated: z.boolean() })
            .refine(validPoint),
        )
        .min(1)
        .max(10),
      flip_points: z.array(
        flip
          .extend({ lower_budget_rupees: count, upper_budget_rupees: count })
          .refine((f) => f.lower_budget_rupees < f.upper_budget_rupees),
      ),
    }),
  })
  .refine(
    (s) =>
      [s.delay, s.budget].every(
        (g) =>
          g.scenario_id === s.scenario_id &&
          g.scenario_version === s.scenario_version &&
          g.points.every(
            (p) =>
              p.plan.scenario_id === s.scenario_id &&
              p.plan.policy === g.policy,
          ),
      ) &&
      s.budget.points.every(
        (p) => p.plan.metrics.budget_rupees === p.budget_rupees,
      ),
  );
export const sensitivitySchema = z.union([
  z.object({
    available: z.literal(false),
    is_current: z.literal(false),
    sensitivity: z.null(),
  }),
  z.object({
    available: z.literal(true),
    is_current: z.literal(true),
    sensitivity: samples,
  }),
]) satisfies z.ZodType<T.SensitivityResponse>;
