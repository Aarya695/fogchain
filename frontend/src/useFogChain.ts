import { type ApiFailure, errorMessage, isApiError } from "./api/errors";
import {
  makeRequestId,
  inputSignature,
  controlsSignature,
  setSessionControls,
  snapshotKey,
  ensurePlanIdentity,
} from "./decisionState";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useSyncExternalStore } from "react";
const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
function watchMotion(update: () => void) {
  motionQuery.addEventListener("change", update);
  return () => motionQuery.removeEventListener("change", update);
}
import {
  ApiError,
  DEFAULT_API_BASE_URL,
  approvePlan,
  compareSession,
  createSession,
  getHealth,
  getPlan,
  getScenarios,
  getSensitivity,
  getSession,
  getWeather,
  solveSession,
  type ApiConfig,
  type ApproveInput,
  type CompareInput,
  type SolveInput,
} from "./api/client";
import type {
  AlternativeKind,
  DecisionComparison,
  PlanDetailResponse,
  ScenarioCatalogItem,
  SensitivityResponse,
  ServicePolicy,
  SessionDetailResponse,
  WeatherSnapshot,
} from "./api/types";
import { mission } from "./mission";
import { localize, type Language } from "./locale";
import { recoveryView } from "./recovery";
import { useSanta } from "./useSanta";

type SolvePayload = Omit<SolveInput, "request_id">;
type ApprovalPayload = Omit<ApproveInput, "request_id">;

type BusyState =
  | "connecting"
  | "creating"
  | "resuming"
  | "comparing"
  | "solving"
  | "approving"
  | "sensitivity"
  | "driver"
  | "weather"
  | null;

type ConnectionState = "checking" | "online" | "needs-auth" | "offline";

export function useFogChain() {
  const [mode, setMode] = useState<"operations" | "christmas">("operations");
  const winter = mode === "christmas";
  const [language, setLanguage] = useState<Language>("en");
  const [driver, setDriver] = useState(false);
  const ui = useMemo(() => localize(language), [language]);
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  const reduceMotion = useSyncExternalStore(
    watchMotion,
    () => motionQuery.matches,
  );
  const [apiConfig, setApiConfig] = useState<ApiConfig>({
    baseUrl: DEFAULT_API_BASE_URL,
    bearerToken: "",
  });
  const [apiUrlDraft, setApiUrlDraft] = useState(DEFAULT_API_BASE_URL);
  const [tokenDraft, setTokenDraft] = useState("");
  const [connection, setConnection] = useState<ConnectionState>("checking");
  const [scenarioCatalog, setScenarioCatalog] = useState<ScenarioCatalogItem[]>(
    [],
  );
  const [scenarioRequestId, setScenarioRequestId] = useState<
    "CANONICAL-30" | "SEEDED-100"
  >("CANONICAL-30");
  const [seed, setSeed] = useState(20261217);
  const [missionStarted, setMissionStarted] = useState(false);
  const [sessionIdDraft, setSessionIdDraft] = useState("");
  const [session, setSession] = useState<SessionDetailResponse | null>(null);
  const [estimatedDelay, setEstimatedDelay] = useState(120);
  const [budgetRupees, setBudgetRupees] = useState(3000);
  const [policy, setPolicy] = useState<ServicePolicy>("balanced");
  const [comparison, setComparison] = useState<DecisionComparison | null>(null);
  const [preview, setPreview] = useState(false);
  const [comparisonStatus, setComparisonStatus] = useState<number | null>(null);
  const [comparisonSignature, setComparisonSignature] = useState<string | null>(
    null,
  );
  const [selectedKind, setSelectedKind] = useState<AlternativeKind | null>(
    null,
  );
  const [planDetail, setPlanDetail] = useState<PlanDetailResponse | null>(null);
  const [planControlsKey, setPlanControlsKey] = useState<string | null>(null);
  const [sensitivity, setSensitivity] = useState<SensitivityResponse | null>(
    null,
  );
  const [weather, setWeather] = useState<WeatherSnapshot | null>(null);
  const [weatherLocation, setWeatherLocation] = useState({
    label: "",
    latitude: "",
    longitude: "",
  });
  const [weatherDisclosure, setWeatherDisclosure] = useState(false);
  const [busy, setBusy] = useState<BusyState>(null);
  const [failure, setFailure] = useState<ApiFailure | null>(null);
  const [notice, setNotice] = useState("");

  const [approvalDialogOpen, setApprovalDialogOpen] = useState(false);
  // Only unresolved operations retain their IDs. The exact body and session
  // distinguish a retry from a new choice, even after another network failure.
  const pending = useRef(new Map<string, string>());
  function operation(
    prefix: string,
    sessionId: string,
    body: SolvePayload | ApprovalPayload,
  ) {
    const key = JSON.stringify([prefix, sessionId, body]);
    const request_id = pending.current.get(key) ?? makeRequestId(prefix);
    pending.current.set(key, request_id);
    return { key, request_id };
  }

  const apiOnline = connection === "online";
  const scenario = session?.scenario ?? null;
  const activePlan = planDetail?.plan ?? null;
  const activePlanCurrent =
    !!session &&
    !!planDetail &&
    !planDetail.stale &&
    planDetail.is_current &&
    activePlan?.scenario_version === session.state_version &&
    activePlan.scenario_id === session.scenario.scenario_id;
  const matchesInputs =
    planControlsKey === controlsSignature(estimatedDelay, budgetRupees, policy);
  const activePlanApproved =
    activePlanCurrent &&
    planDetail?.is_approved === true &&
    session?.approved_plan_id === activePlan?.plan_id &&
    session?.approved_revision ===
      (activePlan?.base_approval_revision ?? -1) + 1;
  const activePlanEligible =
    activePlanCurrent &&
    matchesInputs &&
    planDetail?.approval_eligible === true &&
    activePlan?.checked === true &&
    !activePlanApproved &&
    activePlan.base_approval_revision === session?.approved_revision;
  const savedReceipt =
    activePlanApproved && activePlan && session && matchesInputs
      ? { plan: activePlan, approvalRevision: session.approved_revision }
      : null;

  const currentSignature = session
    ? inputSignature(
        session.state_version,
        session.approved_revision,
        estimatedDelay,
        budgetRupees,
        policy,
      )
    : null;
  const comparisonIsCurrent =
    comparison !== null &&
    comparison.is_fresh &&
    comparisonSignature !== null &&
    currentSignature === comparisonSignature &&
    comparison.scenario_id === session?.scenario.scenario_id;
  const comparisonIsPartial =
    comparisonStatus === 206 ||
    comparison?.is_complete === false ||
    !!comparison?.alternatives.some((a) =>
      a.solver_status?.endsWith("_PARTIAL"),
    );
  const selectedComparisonAlternative =
    comparison?.alternatives.find(
      (alternative) => alternative.kind === selectedKind,
    ) ?? null;
  const recovery = recoveryView({
    comparison,
    current: comparisonIsCurrent,
    partial: comparisonIsPartial,
    preview,
    selection: selectedComparisonAlternative,
    saved: activePlanCurrent && matchesInputs ? activePlan : null,
    approved: !!savedReceipt,
  });
  const approvalReceipt = recovery.phase === "Approved" ? savedReceipt : null;
  const scene = mission(ui, {
    scenario,
    delay: estimatedDelay,
    view: recovery,
    started: missionStarted,
    failed: !!failure,
    busy,
    comparison: comparisonIsCurrent ? comparison : null,
  });
  const driverVisible = driver && !!approvalReceipt;
  const santa = useSanta();
  const reviewAllowed = activePlanEligible && recovery.phase !== "Preview";
  const plannedDepartures = useMemo(() => {
    if (!scenario || !activePlan) return [];
    const ids = new Set(activePlan.selected_departure_ids);
    return scenario.departures.filter((departure) =>
      ids.has(departure.departure_id),
    );
  }, [activePlan, scenario]);

  const clearDecisionState = useCallback(() => {
    setDriver(false);
    setPreview(false);
    setComparison(null);
    setComparisonStatus(null);
    setComparisonSignature(null);
    setSelectedKind(null);
    setPlanDetail(null);
    setPlanControlsKey(null);
    setSensitivity(null);
    setApprovalDialogOpen(false);
    setWeather(null);
    setNotice("");
    pending.current.clear();
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function checkConnection(config: ApiConfig) {
      setBusy("connecting");
      setFailure(null);
      setConnection("checking");
      try {
        await getHealth(config);
        const catalogue = await getScenarios(config);
        if (cancelled) return;
        setScenarioCatalog(catalogue.data.scenarios);
        setConnection("online");
        setNotice("Connected to the FogChain API.");
      } catch (error) {
        if (cancelled) return;
        setScenarioCatalog([]);
        const issue = errorMessage(error);
        setFailure(issue);
        setConnection(issue.status === 401 ? "needs-auth" : "offline");
      } finally {
        if (!cancelled) setBusy(null);
      }
    }
    void checkConnection(apiConfig);
    return () => {
      cancelled = true;
    };
  }, [apiConfig]);

  function startMission() {
    setMissionStarted(true);
    setNotice("");
  }

  async function loadSensitivity(sessionId: string) {
    if (busy) return;
    setFailure(null);
    setBusy("sensitivity");
    try {
      const response = await getSensitivity(apiConfig, sessionId);
      setSensitivity(response.data);
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function openSession(sessionId: string) {
    const detail = await getSession(apiConfig, sessionId);
    setSession(detail.data);
    setSessionControls(detail.data, {
      setDelay: setEstimatedDelay,
      setBudget: setBudgetRupees,
      setPolicy,
    });
    setMissionStarted(true);
    const planId = detail.data.draft_plan_id ?? detail.data.approved_plan_id;
    if (planId) {
      const saved = await getPlan(apiConfig, sessionId, planId);
      ensurePlanIdentity(saved.data, detail.data, planId);
      setPlanDetail(saved.data);
      setPlanControlsKey(snapshotKey(detail.data));
      setNotice(
        detail.data.draft_plan_id
          ? "Saved draft restored for review."
          : "Session restored.",
      );
    }
    try {
      const sensitivityResult = await getSensitivity(apiConfig, sessionId);
      setSensitivity(sensitivityResult.data);
    } catch (sensitivityError) {
      setFailure(errorMessage(sensitivityError));
    }
  }

  async function createMission(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!apiOnline || busy) return;
    if (!Number.isInteger(seed) || seed < 0 || seed > 2147483647) {
      setFailure({
        status: 0,
        code: "invalid_seed",
        title: "Seed",
        message: "Invalid seed",
      });
      return;
    }
    setBusy("creating");
    setFailure(null);
    clearDecisionState();
    try {
      const created = await createSession(apiConfig, scenarioRequestId, seed);
      setSessionIdDraft(created.data.session_id);
      await openSession(created.data.session_id);
      setNotice(
        `${created.data.provenance.kind} scenario loaded. All shipment and vehicle records are synthetic.`,
      );
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function resumeMission(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const sessionId = sessionIdDraft.trim();
    if (!sessionId) {
      setFailure({
        title: "Session ID required",
        message: "Paste the exact session ID returned by FogChain.",
        code: "session_id_required",
        status: 0,
      });
      return;
    }
    setBusy("resuming");
    setFailure(null);
    clearDecisionState();
    try {
      await openSession(sessionId);
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function runComparison() {
    if (!session || busy || !apiOnline || !currentSignature) return;
    if (
      !estimatedArrival ||
      !Number.isInteger(budgetRupees) ||
      budgetRupees < 0 ||
      budgetRupees > 100000000
    ) {
      setFailure({
        title: "Check planning inputs",
        message:
          "Use whole minutes from 0 to 1,440 and a budget from ₹0 to ₹100,000,000.",
        status: 0,
        code: "invalid_inputs",
      });
      return;
    }
    setComparison(null);
    setSelectedKind(null);
    setBusy("comparing");
    setFailure(null);
    setNotice("");
    try {
      const request: CompareInput = {
        expected_state_version: session.state_version,
        estimated_delay_minutes: estimatedDelay,
        budget_rupees: budgetRupees,
        policy,
        max_solve_time_seconds: 2,
      };
      const result = await compareSession(
        apiConfig,
        session.session_id,
        request,
      );
      const next = result.data.comparison;
      if (
        result.data.base_state_version !== session.state_version ||
        result.data.base_approval_revision !== session.approved_revision
      ) {
        throw new ApiError(
          "A newer revision exists. Review it before continuing.",
          409,
          "version_conflict",
        );
      }
      if (
        next.scenario_id !== session.scenario.scenario_id ||
        next.estimated_delay_minutes !== estimatedDelay ||
        next.budget_rupees !== budgetRupees ||
        next.alternatives.some((a) => a.plan && a.plan.policy !== policy) ||
        (result.status === 206) === next.is_complete
      ) {
        throw new ApiError(
          "The comparison does not match the request.",
          200,
          "invalid_response",
        );
      }
      const loads = new Set(
        session.scenario.shipments.map((x) => x.shipment_id),
      );
      const departures = new Set(
        session.scenario.departures.map((x) => x.departure_id),
      );
      for (const { plan } of next.alternatives) {
        if (
          plan &&
          (plan.assignments.length !== loads.size ||
            plan.assignments.some((a) => !loads.has(a.shipment_id)) ||
            plan.selected_departure_ids.some((id) => !departures.has(id)))
        )
          throw new ApiError(
            "Unknown cargo or departure in comparison.",
            200,
            "invalid_response",
          );
      }
      setComparison(next);
      setPreview(true);
      setComparisonStatus(result.status);
      setComparisonSignature(currentSignature);
      setSelectedKind(next.recommended_alternative_kind);
      setNotice(
        result.status === 206 || !next.is_complete
          ? "Partial comparison received. Timed-out alternatives remain unknown, not unavailable."
          : "Comparison complete. Select a feasible alternative to save its plan.",
      );
    } catch (error) {
      setFailure(errorMessage(error));
      if (isApiError(error) && error.code === "version_conflict") {
        await refreshAfterConflict(error);
      }
    } finally {
      setBusy(null);
    }
  }

  async function refreshAfterConflict(originalError: ApiError) {
    if (!session) return;
    setComparison(null);
    setComparisonSignature(null);
    setSelectedKind(null);
    setPlanControlsKey(null);
    setPlanDetail(null);
    setSensitivity(null);
    try {
      const refreshed = await getSession(apiConfig, session.session_id);
      setSession(refreshed.data);
      setSessionControls(refreshed.data, {
        setDelay: setEstimatedDelay,
        setBudget: setBudgetRupees,
        setPolicy,
      });
      if (activePlan) {
        const saved = await getPlan(
          apiConfig,
          session.session_id,
          activePlan.plan_id,
        );
        ensurePlanIdentity(saved.data, refreshed.data, activePlan.plan_id);
        setPlanDetail(saved.data);
      }
      setNotice(
        `${originalError.message} Session refreshed. Compare again and review before approval.`,
      );
    } catch (refreshError) {
      setFailure(errorMessage(refreshError));
    }
  }

  async function saveSelectedPlan() {
    if (busy) return;
    if (
      !session ||
      !selectedKind ||
      !comparisonIsCurrent ||
      !selectedComparisonAlternative?.plan ||
      selectedComparisonAlternative.status !== "available" ||
      !apiOnline
    ) {
      return;
    }
    setNotice("");
    setBusy("solving");
    setFailure(null);
    const body: SolvePayload = {
      expected_state_version: session.state_version,
      expected_approval_revision: session.approved_revision,
      selected_alternative_kind: selectedKind,
      estimated_delay_minutes: estimatedDelay,
      budget_rupees: budgetRupees,
      policy,
      max_solve_time_seconds: 2,
    };
    try {
      const { key, request_id } = operation("solve", session.session_id, body);
      const solved = await solveSession(apiConfig, session.session_id, {
        ...body,
        request_id,
      });
      if (
        solved.data.selected_alternative_kind !== selectedKind ||
        solved.data.plan.scenario_id !== session.scenario.scenario_id
      ) {
        throw new ApiError(
          "Unexpected saved plan identity.",
          200,
          "invalid_response",
        );
      }
      setPlanDetail(null);
      setPlanControlsKey(null);
      setSensitivity(null);
      const [snapshot, detail] = await Promise.all([
        getSession(apiConfig, session.session_id),
        getPlan(apiConfig, session.session_id, solved.data.plan.plan_id),
      ]);
      ensurePlanIdentity(detail.data, snapshot.data, solved.data.plan.plan_id);
      setSession(snapshot.data);
      setPlanDetail(detail.data);
      setPreview(false);
      setPlanControlsKey(snapshotKey(snapshot.data));
      pending.current.delete(key);
      setNotice(
        detail.data.stale
          ? "This saved plan has been superseded. Compare again."
          : solved.data.deduplicated
            ? "Recovered the previous checked plan for this request."
            : "The selected alternative was recomputed, checked, and saved.",
      );
      const samples = await getSensitivity(apiConfig, session.session_id);
      setSensitivity(samples.data);
    } catch (error) {
      setFailure(errorMessage(error));
      if (isApiError(error) && error.code === "version_conflict") {
        await refreshAfterConflict(error);
      }
    } finally {
      setBusy(null);
    }
  }

  function openApprovalDialog() {
    if (!activePlan || !reviewAllowed || !activePlanCurrent) return;
    setApprovalDialogOpen(true);
  }

  async function confirmApproval() {
    if (busy) return;
    if (!session || !activePlan || !reviewAllowed || !activePlanCurrent) {
      return;
    }
    setNotice("");
    setBusy("approving");
    setFailure(null);
    const requestBody: Omit<ApproveInput, "request_id"> = {
      plan_id: activePlan.plan_id,
      expected_state_version: session.state_version,
      expected_approval_revision: session.approved_revision,
    };
    try {
      const { key, request_id } = operation(
        "approve",
        session.session_id,
        requestBody,
      );
      const { data: receipt } = await approvePlan(
        apiConfig,
        session.session_id,
        { ...requestBody, request_id },
      );
      if (
        receipt.session_id !== session.session_id ||
        receipt.plan_id !== activePlan.plan_id ||
        receipt.approval_revision !== session.approved_revision + 1 ||
        receipt.state_version !== session.state_version
      ) {
        throw new ApiError(
          "The approval receipt did not match this plan.",
          200,
          "invalid_response",
        );
      }
      const [snapshot, detail] = await Promise.all([
        getSession(apiConfig, session.session_id),
        getPlan(apiConfig, session.session_id, activePlan.plan_id),
      ]);
      ensurePlanIdentity(detail.data, snapshot.data, activePlan.plan_id);
      const current =
        snapshot.data.approved_revision === receipt.approval_revision &&
        snapshot.data.state_version === receipt.state_version &&
        snapshot.data.approved_plan_id === receipt.plan_id &&
        detail.data.is_approved &&
        !detail.data.stale;
      setSession(snapshot.data);
      setPlanDetail(detail.data);
      if (!current) setPlanControlsKey(null);
      setNotice(
        current
          ? "Human approval recorded. No vehicle has been dispatched."
          : "A historical approval was returned. The session has since changed.",
      );
      setApprovalDialogOpen(false);
      pending.current.delete(key);
    } catch (error) {
      setFailure(errorMessage(error));
      setApprovalDialogOpen(false);
      if (isApiError(error) && error.code === "version_conflict") {
        await refreshAfterConflict(error);
      }
    } finally {
      setBusy(null);
    }
  }

  async function openDriver() {
    if (!session || !approvalReceipt || busy || !apiOnline) return;
    setBusy("driver");
    setFailure(null);
    try {
      const { data } = await getSession(apiConfig, session.session_id);
      if (
        data.session_id !== session.session_id ||
        data.state_version !== session.state_version ||
        data.approved_revision !== approvalReceipt.approvalRevision ||
        data.approved_plan_id !== approvalReceipt.plan.plan_id
      ) {
        throw new ApiError(
          "Approval changed before opening instructions.",
          409,
          "version_conflict",
        );
      }
      setDriver(true);
    } catch (error) {
      setFailure(errorMessage(error));
      if (isApiError(error) && error.code === "version_conflict")
        await refreshAfterConflict(error);
    } finally {
      setBusy(null);
    }
  }
  async function fetchWeather(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const latitude = Number(weatherLocation.latitude);
    const longitude = Number(weatherLocation.longitude);
    if (
      !weatherLocation.label.trim() ||
      !weatherLocation.latitude.trim() ||
      !weatherLocation.longitude.trim() ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      setFailure({
        title: "Enter a valid weather location",
        message:
          "Provide a label and valid latitude/longitude. Coordinates are operator-supplied; FogChain does not infer a road location.",
        code: "invalid_weather_location",
        status: 0,
      });
      return;
    }
    setWeather(null);
    setNotice("");
    setBusy("weather");
    setFailure(null);
    try {
      const result = await getWeather(apiConfig, {
        latitude,
        longitude,
        location_label: weatherLocation.label.trim(),
      });
      setWeather(result.data.weather);
      setNotice(
        "Weather context is informational only. It does not set highway speed or replace the estimated delay input.",
      );
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function applyConnection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextConfig = {
      baseUrl: apiUrlDraft.trim(),
      bearerToken: tokenDraft.trim(),
    };
    const identityChanged =
      nextConfig.baseUrl !== apiConfig.baseUrl ||
      nextConfig.bearerToken !== apiConfig.bearerToken;
    if (identityChanged) {
      setSession(null);
      setSessionIdDraft("");
      clearDecisionState();
    }
    setApiConfig(nextConfig);
  }

  function startNewMission() {
    if (busy) return;
    setSession(null);
    setSessionIdDraft("");
    clearDecisionState();
    setMissionStarted(true);
    setFailure(null);
  }

  const sessionTitle = scenario ? scenario.scenario_id : "Winter night shift";
  const sessionProvenance = scenario?.provenance ?? null;
  const estimatedArrival =
    scenario &&
    Number.isInteger(estimatedDelay) &&
    estimatedDelay >= 0 &&
    estimatedDelay <= 1440
      ? new Date(
          new Date(scenario.disruption.scheduled_arrival_at).getTime() +
            estimatedDelay * 60_000,
        ).toISOString()
      : null;
  const selectedCatalogItem = scenarioCatalog.find(
    (item) => item.catalog_id === scenarioRequestId,
  );

  return {
    mode,
    setMode,
    winter,
    reduceMotion,
    apiBaseUrl: apiConfig.baseUrl,
    apiUrlDraft,
    setApiUrlDraft,
    tokenDraft,
    setTokenDraft,
    connection,
    scenarioCatalog,
    scenarioRequestId,
    setScenarioRequestId,
    seed,
    setSeed,
    missionStarted,
    sessionIdDraft,
    setSessionIdDraft,
    session,
    estimatedDelay,
    setEstimatedDelay,
    budgetRupees,
    setBudgetRupees,
    policy,
    setPolicy,
    comparison,
    selectedKind,
    recovery,
    setSelectedKind: (kind: AlternativeKind) => {
      setPreview(true);
      setSelectedKind(kind);
    },
    ui,
    language,
    setLanguage,
    scene,
    driverVisible,
    setDriver,
    openDriver,
    planDetail,
    sensitivity,
    weather,
    weatherLocation,
    setWeatherLocation,
    weatherDisclosure,
    setWeatherDisclosure,
    busy,
    failure,
    setFailure,
    notice,
    setNotice,
    approvalDialogOpen,
    setApprovalDialogOpen,
    approvalReceipt,
    apiOnline,
    scenario,
    activePlan,
    activePlanCurrent,
    activePlanApproved,
    activePlanEligible: reviewAllowed,
    matchesInputs,
    comparisonIsCurrent,
    comparisonIsPartial,
    selectedComparisonAlternative,
    plannedDepartures,
    startMission,
    loadSensitivity,
    createMission,
    resumeMission,
    runComparison,
    saveSelectedPlan,
    openApprovalDialog,
    confirmApproval,
    fetchWeather,
    applyConnection,
    reconnect: () => {
      if (!busy) setApiConfig({ ...apiConfig });
    },
    startNewMission,
    sessionTitle,
    sessionProvenance,
    estimatedArrival,
    selectedCatalogItem,
    ...santa,
  };
}

export type FogChainController = ReturnType<typeof useFogChain>;
