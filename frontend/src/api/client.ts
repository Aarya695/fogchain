import { hosted, accessToken, clearLogin } from "../cognito";
import type { ZodType } from "zod";
import * as contracts from "./contracts";
import type { AlternativeKind, ApiErrorResponse, ServicePolicy } from "./types";

export const DEFAULT_API_BASE_URL =
  import.meta.env.VITE_FOGCHAIN_API_BASE_URL?.trim() || "http://127.0.0.1:3000";

export interface ApiConfig {
  baseUrl: string;
  bearerToken: string;
}

export interface ApiResult<T> {
  data: T;
  status: number;
}

export interface CompareInput {
  expected_state_version: number;
  estimated_delay_minutes: number;
  budget_rupees: number;
  policy: ServicePolicy;
  max_solve_time_seconds: number;
}

export interface SolveInput extends CompareInput {
  request_id: string;
  expected_approval_revision: number;
  selected_alternative_kind: AlternativeKind;
}

export interface ApproveInput {
  request_id: string;
  plan_id: string;
  expected_state_version: number;
  expected_approval_revision: number;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function normalizedBaseUrl(baseUrl: string): string {
  const normalized = baseUrl.trim().replace(/\/+$/, "");
  if (!normalized) {
    throw new ApiError("Enter an API base URL.", 0, "invalid_api_url");
  }
  try {
    const url = new URL(normalized);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      (url.protocol !== "https:" && !(loopback && url.protocol === "http:"))
    ) {
      throw new Error("unsupported protocol");
    }
  } catch {
    throw new ApiError("The API base URL is not valid.", 0, "invalid_api_url");
  }
  return normalized;
}

async function request<T>(
  config: ApiConfig,
  path: string,
  schema: ZodType<T>,
  options: { method?: "GET" | "POST"; body?: unknown } = {},
): Promise<ApiResult<T>> {
  const headers = new Headers({ Accept: "application/json" });
  const bearerToken = hosted ? await accessToken(config.baseUrl) : config.bearerToken.trim();
  if (bearerToken) headers.set("Authorization", `Bearer ${bearerToken}`);
  if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 20_000);
  let response: Response;
  let bodyText: string;
  try {
    const requestInit: RequestInit = {
      method: options.method ?? "GET",
      headers,
      ...(hosted ? { redirect: "error", credentials: "omit" } : {}),
      signal: controller.signal,
      cache: "no-store",
      ...(options.body === undefined
        ? {}
        : { body: JSON.stringify(options.body) }),
    };
    response = await fetch(`${normalizedBaseUrl(config.baseUrl)}${path}`, {
      ...requestInit,
    });
    if (hosted && response.status === 401) clearLogin();
    bodyText = await response.text();
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new ApiError(
        "The API request timed out. Check the service and try again.",
        0,
        "request_timeout",
      );
    }
    if (error instanceof TypeError) {
      throw new ApiError(
        "FogChain could not reach the API. Confirm SAM is running and the URL is correct.",
        0,
        "network_error",
      );
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }

  let payload: unknown;
  try {
    payload = bodyText ? JSON.parse(bodyText) : null;
  } catch {
    throw new ApiError(
      "The API returned a response that was not valid JSON.",
      response.status,
      "invalid_response",
    );
  }

  if (!response.ok) {
    const errorPayload = payload as ApiErrorResponse;
    const code =
      typeof errorPayload?.error?.code === "string"
        ? errorPayload.error.code
        : "api_error";
    const message =
      typeof errorPayload?.error?.message === "string"
        ? errorPayload.error.message
        : `API request failed (${response.status}).`;
    throw new ApiError(message, response.status, code);
  }

  const result = schema.safeParse(payload);
  if (!result.success) {
    throw new ApiError(
      "The API response did not match the documented FogChain contract.",
      response.status,
      "invalid_response",
    );
  }
  return { data: result.data, status: response.status };
}

function post<T>(
  config: ApiConfig,
  path: string,
  body: unknown,
  schema: ZodType<T>,
): Promise<ApiResult<T>> {
  return request(config, path, schema, { method: "POST", body });
}

export function getHealth(config: ApiConfig) {
  return request(config, "/health", contracts.healthSchema);
}

export function getScenarios(config: ApiConfig) {
  return request(config, "/scenarios", contracts.catalogSchema);
}

export function createSession(
  config: ApiConfig,
  scenarioId: "CANONICAL-30" | "SEEDED-100",
  seed: number,
) {
  return post(
    config,
    "/sessions",
    { scenario_id: scenarioId, seed },
    contracts.createdSchema,
  );
}

export function getSession(config: ApiConfig, sessionId: string) {
  return request(
    config,
    `/sessions/${encodeURIComponent(sessionId)}`,
    contracts.sessionSchema.refine(
      (session) => session.session_id === sessionId,
    ),
  );
}

export function compareSession(
  config: ApiConfig,
  sessionId: string,
  input: CompareInput,
) {
  return post(
    config,
    `/sessions/${encodeURIComponent(sessionId)}/compare`,
    input,
    contracts.comparisonSchema,
  );
}

export function solveSession(
  config: ApiConfig,
  sessionId: string,
  input: SolveInput,
) {
  return post(
    config,
    `/sessions/${encodeURIComponent(sessionId)}/solve`,
    input,
    contracts.solveSchema.refine(
      (s) =>
        s.selected_alternative_kind === input.selected_alternative_kind &&
        s.plan.base_approval_revision === input.expected_approval_revision,
    ),
  );
}

export function getPlan(config: ApiConfig, sessionId: string, planId: string) {
  return request(
    config,
    `/sessions/${encodeURIComponent(sessionId)}/plans/${encodeURIComponent(planId)}`,
    contracts.detailSchema.refine((detail) => detail.plan.plan_id === planId),
  );
}

export function approvePlan(
  config: ApiConfig,
  sessionId: string,
  input: ApproveInput,
) {
  return post(
    config,
    `/sessions/${encodeURIComponent(sessionId)}/approve`,
    input,
    contracts.approvalSchema.refine(
      (r) =>
        r.session_id === sessionId &&
        r.plan_id === input.plan_id &&
        r.state_version === input.expected_state_version &&
        r.approval_revision === input.expected_approval_revision + 1,
    ),
  );
}

export function getSensitivity(config: ApiConfig, sessionId: string) {
  return request(
    config,
    `/sessions/${encodeURIComponent(sessionId)}/sensitivity`,
    contracts.sensitivitySchema,
  );
}

export function getWeather(
  config: ApiConfig,
  query: { latitude: number; longitude: number; location_label: string },
) {
  if (
    !query.location_label.trim() ||
    !Number.isFinite(query.latitude) ||
    !Number.isFinite(query.longitude) ||
    Math.abs(query.latitude) > 90 ||
    Math.abs(query.longitude) > 180
  ) {
    throw new ApiError(
      "Provide both coordinates and a location label.",
      0,
      "invalid_weather_location",
    );
  }
  const parameters = new URLSearchParams({
    latitude: String(query.latitude),
    longitude: String(query.longitude),
    location_label: query.location_label,
  });
  return request(
    config,
    `/weather/current?${parameters.toString()}`,
    contracts.weatherSchema,
  );
}
