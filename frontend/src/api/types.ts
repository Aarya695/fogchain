export type ServicePolicy = "economy" | "balanced" | "service_first";

export type AlternativeKind =
  | "leave"
  | "hold"
  | "spare"
  | "smart_heuristic"
  | "cp_sat";

export type AlternativeStatus = "available" | "unavailable" | "timeout";
export type DepartureAction = "leave" | "hold" | "spare" | "rollover";
export type RecommendationAction = DepartureAction | "combined" | "unassigned";

export interface DataProvenance {
  kind: "synthetic" | "observed" | "forecast" | "operator" | "derived";
  source: string;
  source_url: string | null;
  observed_at: string | null;
  fetched_at: string | null;
  valid_for: string | null;
  seed: number | null;
  generator_version: string | null;
  quality_notes: string[];
}

export interface TimeWindow {
  start: string;
  end: string;
}

export interface Warehouse {
  warehouse_id: string;
  name: string;
  timezone: string;
  loading_docks: number;
  receiving_docks: number;
  dock_slot_minutes: number;
  loading_windows: TimeWindow[];
  receiving_windows: TimeWindow[];
  provenance: DataProvenance;
}

export interface Vehicle {
  vehicle_id: string;
  current_warehouse_id: string;
  capacity_kg: number;
  volume_capacity_l: number | null;
  available_from: string;
  available_until: string;
  status: "available" | "confirmed_spare" | "unavailable";
  fixed_commitments: TimeWindow[];
  provenance: DataProvenance;
}

export interface Shipment {
  shipment_id: string;
  origin_warehouse_id: string;
  destination_warehouse_id: string;
  weight_kg: number;
  volume_l: number | null;
  estimated_ready_at: string;
  deadline_at: string;
  priority: number;
  state: "ready" | "inbound" | "in_transit" | "delivered";
  locked_departure_id: string | null;
  original_departure_id: string | null;
  inbound_trip_id: string | null;
  provenance: DataProvenance;
}

export interface ScheduledDeparture {
  departure_id: string;
  pattern_id: string;
  vehicle_id: string;
  origin_warehouse_id: string;
  destination_warehouse_id: string;
  action: DepartureAction;
  load_start: string;
  load_end: string;
  depart_at: string;
  arrive_at: string;
  vehicle_release_at: string;
  original_departure_at: string | null;
  receiving_unload_minutes: number;
  activation_cost_rupees: number;
  hold_cost_rupees_per_minute: number;
  hold_duration_minutes: number;
  permitted: boolean;
  provenance: DataProvenance;
}

export interface LogisticsScenario {
  scenario_id: string;
  seed: number;
  state_version: number;
  created_at: string;
  warehouses: Warehouse[];
  vehicles: Vehicle[];
  shipments: Shipment[];
  departures: ScheduledDeparture[];
  disruption: {
    event_id: string;
    affected_trip_id: string;
    scheduled_arrival_at: string;
    estimated_delay_minutes: number;
    transfer_minutes: number;
    recorded_at: string;
    latest_hold_until: string | null;
    source: string;
    provenance: DataProvenance;
  };
  operating_budget_rupees: number;
  cost_policy: {
    policy: ServicePolicy;
    hold_cost_rupees_per_minute: number;
    spare_activation_cost_rupees: number;
    late_penalty_rupees_by_priority: number[];
    unassigned_penalty_rupees_by_priority: number[];
    tardiness_rupees_per_minute: number;
    change_penalty_rupees: number;
    economy_service_weight_percent: number;
  };
  provenance: DataProvenance;
}

export interface ScenarioCatalogItem {
  catalog_id: string;
  scenario_id: string;
  shipment_count: number;
  provenance: DataProvenance;
}

export interface ScenarioCatalogResponse {
  scenarios: ScenarioCatalogItem[];
}

export interface CreateSessionResponse {
  session_id: string;
  scenario_id: string;
  state_version: number;
  approved_revision: number;
  shipment_count: number;
  provenance: DataProvenance;
  expires_at: string;
}

export interface SessionDetailResponse {
  session_id: string;
  state_version: number;
  approved_plan_id: string | null;
  draft_plan_id: string | null;
  approved_revision: number;
  expires_at: string;
  scenario: LogisticsScenario;
}

export interface PlanMetrics {
  shipment_count: number;
  on_time_count: number;
  late_count: number;
  unassigned_count: number;
  delivered_count: number;
  total_tardiness_minutes: number;
  cash_cost_rupees: number;
  service_penalty_rupees: number;
  change_penalty_rupees: number;
  budget_rupees: number;
}

export interface ShipmentAssignment {
  shipment_id: string;
  departure_id: string | null;
  unassigned_reason: string | null;
  shipment_state: Shipment["state"];
}

export interface RecoveryPlan {
  plan_id: string;
  scenario_id: string;
  scenario_version: number;
  base_approval_revision: number;
  policy: ServicePolicy;
  recommended_action: RecommendationAction;
  solver_status: string;
  selected_departure_ids: string[];
  assignments: ShipmentAssignment[];
  metrics: PlanMetrics;
  objective_value: number;
  checked: boolean;
  explanation_codes: string[];
  created_at: string;
}

export interface RecoveryAlternative {
  kind: AlternativeKind;
  status: AlternativeStatus;
  available: boolean | null;
  permitted_actions: DepartureAction[];
  executed_actions: DepartureAction[];
  solver_status: string | null;
  timed_out: boolean;
  is_fresh: boolean;
  approval_eligible: boolean;
  unavailable_reason: string | null;
  plan: RecoveryPlan | null;
}

export interface DecisionComparison {
  scenario_id: string;
  scenario_version: number;
  estimated_delay_minutes: number;
  budget_rupees: number;
  recommended_plan_id: string | null;
  recommended_alternative_kind: AlternativeKind | null;
  alternatives: RecoveryAlternative[];
  provenance: DataProvenance;
  is_fresh: boolean;
  is_complete: boolean;
}

export interface ComparisonResponse {
  base_state_version: number;
  base_approval_revision: number;
  comparison: DecisionComparison;
}

export interface SolveResponse {
  plan: RecoveryPlan;
  selected_alternative_kind: AlternativeKind;
  state_version: number;
  approved_revision: number;
  deduplicated: boolean;
  stale: boolean;
  is_current: boolean;
  is_approved: boolean;
  approval_eligible: boolean;
}

export interface PlanDetailResponse {
  plan: RecoveryPlan;
  is_current: boolean;
  is_approved: boolean;
  stale: boolean;
  approval_eligible: boolean;
}

export interface ApprovalResponse {
  session_id: string;
  plan_id: string;
  approved: boolean;
  human_approval_only: true;
  state_version: number;
  approval_revision: number;
  current_approval_revision: number;
  current_state_version: number;
  current_approved_plan_id: string;
  deduplicated: boolean;
}

export interface DelaySensitivityPoint {
  estimated_delay_minutes: number;
  recommended_action: RecommendationAction;
  solver_status: string;
  plan: RecoveryPlan;
}

export interface BudgetSensitivityPoint {
  budget_rupees: number;
  recommended_action: RecommendationAction;
  solver_status: string;
  dominated: boolean;
  plan: RecoveryPlan;
}

export interface DelayFlipPoint {
  from_action: RecommendationAction;
  to_action: RecommendationAction;
  lower_delay_minutes: number;
  upper_delay_minutes: number;
}

export interface BudgetFlipPoint {
  from_action: RecommendationAction;
  to_action: RecommendationAction;
  lower_budget_rupees: number;
  upper_budget_rupees: number;
}

export interface DecisionSensitivity {
  scenario_id: string;
  scenario_version: number;
  delay: {
    scenario_id: string;
    scenario_version: number;
    policy: ServicePolicy;
    budget_rupees: number;
    points: DelaySensitivityPoint[];
    flip_points: DelayFlipPoint[];
    method: string;
  };
  budget: {
    scenario_id: string;
    scenario_version: number;
    policy: ServicePolicy;
    points: BudgetSensitivityPoint[];
    flip_points: BudgetFlipPoint[];
  };
}

export interface SensitivityResponse {
  available: boolean;
  is_current: boolean;
  sensitivity: DecisionSensitivity | null;
}

export interface WeatherSnapshot {
  provider: string;
  location_label: string;
  latitude: number;
  longitude: number;
  current_time: string;
  retrieved_at: string;
  visibility_m: number;
  weather_code: number;
  temperature_c: number;
  relative_humidity_percent: number;
  availability: string;
  stale: boolean;
  attribution: string;
  provenance: DataProvenance;
}

export interface WeatherResponse {
  weather: WeatherSnapshot;
}

export interface ApiErrorResponse {
  error?: {
    code?: string;
    message?: string;
  };
}
