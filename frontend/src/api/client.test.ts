import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  compareSession,
  approvePlan,
  getWeather,
  getSensitivity,
  type ApiConfig,
} from "./client";

const config: ApiConfig = {
  baseUrl: "http://127.0.0.1:3000",
  bearerToken: "test-token",
};

const fetchMock = vi.fn<typeof fetch>();

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("FogChain API client", () => {
  it("preserves HTTP 206 and partial strategy status", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        {
          base_state_version: 1,
          base_approval_revision: 0,
          comparison: {
            scenario_id: "CANONICAL-30",
            scenario_version: 1,
            estimated_delay_minutes: 120,
            budget_rupees: 3000,
            recommended_plan_id: null,
            recommended_alternative_kind: null,
            alternatives: [
              "leave",
              "hold",
              "spare",
              "smart_heuristic",
              "cp_sat",
            ].map((kind) => ({
              kind,
              status: "timeout",
              available: null,
              permitted_actions: [],
              executed_actions: [],
              solver_status: "TIMEOUT",
              timed_out: true,
              is_fresh: false,
              approval_eligible: false,
              unavailable_reason: "Deadline",
              plan: null,
            })),
            provenance: {
              kind: "synthetic",
              source: "test",
              seed: 1,
              source_url: null,
              observed_at: null,
              fetched_at: null,
              valid_for: null,
              generator_version: null,
              quality_notes: [],
            },
            is_fresh: true,
            is_complete: false,
          },
        },
        206,
      ),
    );

    const result = await compareSession(config, "SESSION-abc", {
      expected_state_version: 1,
      estimated_delay_minutes: 120,
      budget_rupees: 3000,
      policy: "balanced",
      max_solve_time_seconds: 2,
    });

    expect(result.status).toBe(206);
    expect(result.data.comparison.is_complete).toBe(false);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "http://127.0.0.1:3000/sessions/SESSION-abc/compare",
    );
    const request = fetchMock.mock.calls[0]?.[1];
    expect(request?.method).toBe("POST");
    expect(new Headers(request?.headers).get("Authorization")).toBe(
      "Bearer test-token",
    );
  });

  it("encodes the complete session identifier in sensitivity requests", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ available: false, is_current: false, sensitivity: null }),
    );

    await getSensitivity(config, "SESSION/with-trailing-character");

    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:3000/sessions/SESSION%2Fwith-trailing-character/sensitivity",
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("surfaces API authorization errors without success-shaped fallbacks", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        { error: { code: "unauthorized", message: "JWT required" } },
        401,
      ),
    );

    await expect(getSensitivity(config, "SESSION-abc")).rejects.toMatchObject({
      name: "ApiError",
      status: 401,
      code: "unauthorized",
      message: "JWT required",
    } satisfies Partial<ApiError>);
  });

  it("rejects a successful response that violates the API contract", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ available: "maybe" }));

    await expect(getSensitivity(config, "SESSION-abc")).rejects.toMatchObject({
      status: 200,
      code: "invalid_response",
    });
  });

  it("rejects malformed sensitivity samples before the UI renders them", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        available: true,
        is_current: true,
        sensitivity: {
          scenario_id: "CANONICAL-30",
          scenario_version: 1,
          delay: {
            scenario_version: 1,
            policy: "balanced",
            budget_rupees: 3000,
            points: [{ estimated_delay_minutes: 120 }],
            flip_points: [],
          },
          budget: {
            scenario_version: 1,
            policy: "balanced",
            points: [],
            flip_points: [],
          },
        },
      }),
    );

    await expect(getSensitivity(config, "SESSION-abc")).rejects.toMatchObject({
      status: 200,
      code: "invalid_response",
    });
  });

  it("keeps historical receipt and current approval identities separate", async () => {
    const receipt = {
      approved: true,
      human_approval_only: true,
      deduplicated: true,
      session_id: "s",
      plan_id: "first",
      state_version: 1,
      approval_revision: 1,
      current_state_version: 2,
      current_approval_revision: 2,
      current_approved_plan_id: "second",
    };
    const request = {
      request_id: "replay",
      expected_state_version: 1,
      expected_approval_revision: 0,
      plan_id: "first",
    };
    fetchMock.mockResolvedValueOnce(jsonResponse(receipt));
    expect((await approvePlan(config, "s", request)).data).toEqual(receipt);
    for (const invalid of [
      { approval_revision: 2 },
      { plan_id: "second" },
      { human_approval_only: false },
      { current_approval_revision: 1 },
    ]) {
      fetchMock.mockResolvedValueOnce(jsonResponse({ ...receipt, ...invalid }));
      await expect(approvePlan(config, "s", request)).rejects.toMatchObject({
        code: "invalid_response",
      });
    }
  });

  it("rejects invalid weather requests before fetching", () => {
    for (const input of [
      { latitude: NaN },
      { longitude: Infinity },
      { latitude: -91 },
      { longitude: 181 },
      { location_label: " " },
    ]) {
      expect(() =>
        getWeather(config, {
          latitude: 0,
          longitude: 0,
          location_label: "test",
          ...input,
        }),
      ).toThrow(ApiError);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
