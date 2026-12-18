import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FogChainController } from "../useFogChain";
import type { LogisticsScenario, RecoveryPlan } from "../api/types";
import { journeys, snapshot } from "../logistics";
import { hindiCaptions } from "../voice";
import { useSantaVoice } from "../useSanta";
import type { Mood } from "../mission";

export type Point = { x: number; y: number };
export const at = ({ x, y }: Point) => ({ left: x + "%", top: y + "%" });
const hub = { x: 42, y: 61 },
  entry = { x: 73, y: 60 },
  square = { x: 53, y: 70 },
  roadside = { x: 30, y: 64 };
const bays = [
  { x: 54, y: 46 },
  { x: 65, y: 42 },
  { x: 45, y: 49 },
  { x: 76, y: 47 },
  { x: 69, y: 56 },
  { x: 57, y: 57 },
];
export function fleet(s: LogisticsScenario, p: RecoveryPlan | null) {
  const { available, spare } = snapshot(s);
  const trips = p ? journeys(s, p) : [];
  const start = Math.min(
    ...trips.map(({ d }) => Date.parse(d.original_departure_at ?? d.depart_at)),
  );
  const offsets = trips.map(
    ({ d }) => (Date.parse(d.depart_at) - start) / 60000,
  );
  const scale = 4 / Math.max(120, ...offsets);
  const vehicles = [...available, ...spare];
  // Keep the same parking position while previewing different assignments.
  const slots = [
    available[0],
    spare[0],
    ...vehicles.filter((v) => v !== available[0] && v !== spare[0]),
  ];
  return slots.flatMap((v, i) => {
    if (!v) return [];
    const selected = trips.findIndex(({ d }) => d.vehicle_id === v.vehicle_id);
    const trip = trips[selected];
    const home = bays[i] ?? {
      x: 38 + (i % 5) * 8,
      y: 65 + Math.floor((i - 5) / 5) * 7,
    };
    return [
      {
        v,
        home,
        trip,
        selected,
        wait: (offsets[selected] ?? 0) * scale,
        spare: v.status === "confirmed_spare",
      },
    ];
  });
}
export type Parked = ReturnType<typeof fleet>[number];
type Move = { goal: Point; look: number; mood: Mood };
// Walk in normalized map space. Integrate only while moving, independent of React renders.
function useWalk(
  { goal, look, mood }: Move,
  paused: boolean,
  reduced: boolean,
) {
  const ref = useRef<HTMLDivElement>(null);
  const position = useRef(entry);
  const [moving, walk] = useState(!reduced);
  const [direction, turn] = useState(-1);
  const { x, y } = goal;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    function paint(p: Point) {
      position.current = p;
      Object.assign(el!.style, at(p));
    }
    const from = position.current;
    const distance = Math.hypot(x - from.x, (y - from.y) * 0.65);
    const arrive = () => {
      paint({ x, y });
      walk(false);
      turn(look);
    };
    if (reduced || distance < 0.2) {
      arrive();
      return;
    }
    walk(true);
    turn(x < from.x ? -1 : 1);
    if (paused) return;
    let id = 0,
      previous = performance.now(),
      progress = 0;
    function step(time: number) {
      progress += Math.max(0, Math.min(110, time - previous)) / (distance * 58);
      previous = time;
      if (progress >= 1) {
        arrive();
        return;
      }
      paint({
        x: from.x + (x - from.x) * progress,
        y: from.y + (y - from.y) * progress,
      });
      id = requestAnimationFrame(step);
    }
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [x, y, look, paused, reduced]);
  const gesture = moving
    ? "stride"
    : mood === "greeting"
      ? "wave"
      : mood === "explaining"
        ? "point"
        : mood === "thinking"
          ? "study"
          : mood === "celebrating"
            ? "jump"
            : "rest";
  return { ref, moving, direction, mood, gesture };
}
export function useWorld(c: FogChainController) {
  const {
    scene: { stage },
    scenario: s,
    recovery: { plan },
    ui: u,
  } = c;
  const [paused, pause] = useState(false),
    [pass, replay] = useState(0);
  const [focus, inspect] = useState<string | null>(null);

  const sheet = useRef<HTMLElement>(null);
  const approved = !!c.approvalReceipt && stage === "APPROVED";
  const planning = stage === "PLANNING";
  const activePlan = planning ? null : plan;
  const trucks = s ? fleet(s, activePlan) : [];
  const disruption = s ? snapshot(s) : null;
  const recommended =
    trucks.find((a) => a.trip && a.spare) ?? trucks.find((a) => a.trip);
  const vehicle = trucks.find((a) => a.v.vehicle_id === focus);
  const chosen = vehicle ?? recommended;
  const target =
    focus === "inbound"
      ? roadside
      : focus === "hub" || focus === "cargo"
        ? hub
        : chosen
          ? { x: chosen.home.x - 5, y: Math.min(71, chosen.home.y + 25) }
          : stage === "DISRUPTION"
            ? roadside
            : hub;
  const goal = !s
    ? c.missionStarted
      ? hub
      : square
    : planning
      ? hub
      : approved && !focus
        ? square
        : target;
  const mood =
    planning || stage === "ERROR"
      ? c.scene.mood
      : focus === "inbound" && c.estimatedDelay > 0
        ? "concerned"
        : focus
          ? "explaining"
          : c.scene.mood;
  const actor = useWalk(
    { goal, mood, look: goal === roadside || (goal === square && !s) ? -1 : 1 },
    paused,
    !!c.reduceMotion,
  );
  const resetKey = [
    c.session?.session_id,
    stage,
    plan?.plan_id,
    c.selectedKind,
  ].join("/");
  const spareCue =
    stage === "COMPARISON" &&
    c.recovery.isRecommended &&
    trucks.some(({ trip }) => trip?.d.action === "spare");
  // Inspection poses can differ from mission events. Inspection alone never
  // earns a recommendation, a second disruption cue or an approval replay.
  const reactionMood =
    (planning && c.busy !== "comparing" && c.busy !== "solving") ||
    (mood === "concerned" &&
      (stage !== "DISRUPTION" || !disruption?.inbound)) ||
    (focus && !planning && stage !== "ERROR" && mood !== "concerned") ||
    (mood === "explaining" &&
      (stage !== "COMPARISON" || !c.recovery.isRecommended))
      ? "idle"
      : mood;
  const voice = useSantaVoice(
    c,
    resetKey + "/" + pass,
    reactionMood,
    spareCue,
    paused || c.approvalDialogOpen || actor.moving,
  );
  useEffect(() => {
    inspect(null);
    sheet.current?.scrollTo(0, 0);
  }, [resetKey]);
  const select = (id: string | null) => {
    inspect(id);
    sheet.current?.scrollTo(0, 0);
  };
  const t = u.t,
    m = activePlan?.metrics;
  const words =
    stage === "ERROR"
      ? t("errorLine")
      : planning
        ? t("thinkingShort")
        : !s
          ? t(c.missionStarted ? "idleLine" : "greetShort")
          : focus === "hub" || focus === "cargo"
            ? t("readyShort", {
                ready: disruption!.ready,
                n: disruption!.inbound,
              })
            : vehicle
              ? t(vehicle.trip ? vehicle.trip.d.action : "availableStatus")
              : focus === "inbound" || (!plan && !c.comparisonIsCurrent)
                ? t("delayShort", {
                    n: disruption!.inbound,
                    time: u.duration(c.estimatedDelay),
                  })
                : !m
                  ? t("unknown")
                  : t("predictionShort", {
                      on: m.on_time_count,
                      late: m.late_count,
                      out: m.unassigned_count,
                      lead: approved
                        ? t("approved")
                        : chosen?.trip?.d.action === "hold"
                          ? u.duration(chosen.trip.d.hold_duration_minutes)
                          : c.activePlanEligible
                            ? t("draft")
                            : c.recovery.isRecommended
                              ? t("aha")
                              : t("yourChoice"),
                    });
  return {
    sheet,
    actor,
    voice,
    words:
      u.hi && voice.captionCue
        ? (hindiCaptions[voice.captionCue] ?? words)
        : words,
    paused,
    pause,
    pass,
    replay: () => {
      select(null);
      replay((x) => x + 1);
    },
    focus,
    select,
    approved,
    planning,
    trucks,
    disruption,
    vehicle,
  };
}
export type World = ReturnType<typeof useWorld>;
export type WorldProps = { controller: FogChainController; world: World };
