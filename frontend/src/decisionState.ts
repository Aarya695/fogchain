import { ApiError } from "./api/client";
import type {
  PlanDetailResponse,
  ServicePolicy,
  SessionDetailResponse,
} from "./api/types";

export function makeRequestId(prefix: string): string {
  if (!globalThis.crypto?.randomUUID) {
    throw new Error(
      "This browser cannot create a safe idempotency request ID.",
    );
  }
  return `${prefix}-${globalThis.crypto.randomUUID()}`;
}

export function inputSignature(
  stateVersion: number,
  approvalRevision: number,
  delay: number,
  budget: number,
  policy: ServicePolicy,
): string {
  return JSON.stringify({
    stateVersion,
    approvalRevision,
    delay,
    budget,
    policy,
  });
}

export function controlsSignature(
  delay: number,
  budget: number,
  policy: ServicePolicy,
): string {
  return JSON.stringify({ delay, budget, policy });
}

export function setSessionControls(
  session: SessionDetailResponse,
  setters: {
    setDelay: (value: number) => void;
    setBudget: (value: number) => void;
    setPolicy: (value: ServicePolicy) => void;
  },
) {
  setters.setDelay(session.scenario.disruption.estimated_delay_minutes);
  setters.setBudget(session.scenario.operating_budget_rupees);
  setters.setPolicy(session.scenario.cost_policy.policy);
}

export function snapshotKey(session: SessionDetailResponse) {
  const s = session.scenario;
  return controlsSignature(
    s.disruption.estimated_delay_minutes,
    s.operating_budget_rupees,
    s.cost_policy.policy,
  );
}

export function ensurePlanIdentity(
  detail: PlanDetailResponse,
  session: SessionDetailResponse,
  id: string,
) {
  const { plan } = detail;
  const scenario = session.scenario;
  const shipments = new Set(scenario.shipments.map((s) => s.shipment_id));
  if (
    plan.plan_id !== id ||
    plan.scenario_id !== scenario.scenario_id ||
    plan.assignments.length !== shipments.size ||
    plan.assignments.some((a) => !shipments.has(a.shipment_id)) ||
    plan.selected_departure_ids.some(
      (key) => !scenario.departures.some((d) => d.departure_id === key),
    )
  ) {
    throw new ApiError(
      "The plan does not match this session.",
      200,
      "invalid_response",
    );
  }
  if (
    detail.is_current !== (plan.scenario_version === session.state_version) ||
    detail.is_approved !== (id === session.approved_plan_id) ||
    (detail.approval_eligible &&
      plan.base_approval_revision !== session.approved_revision)
  ) {
    throw new ApiError(
      "The session changed during review.",
      409,
      "version_conflict",
    );
  }
}
