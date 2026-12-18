import { useRef } from "react";
import { WinterVillage } from "./WinterVillage";
import { MissionSheet } from "../world/MissionSheet";
import { useWorld } from "../world/useWorld";
import { ConnectionPanel } from "./ConnectionPanel";
import { Insights } from "./Insights";
import type { Props } from "./UI";
import "../winter.css";
import "../world/character.css";

export default function ChristmasWorld({ controller: c }: Props) {
  const w = useWorld(c),
    { t } = c.ui;
  const drawer = useRef<HTMLDialogElement>(null);
  const open = () => {
    const node = drawer.current;
    if (!node) return;
    node.querySelector("details")!.open = true;
    node.showModal();
  };
  return (
    <main id="top" className="christmas-world">
      <section className="playfield">
        <div className="objective">
          <b>
            {t(
              c.approvalReceipt
                ? "summary"
                : w.planning
                  ? "board"
                  : c.recovery.plan
                    ? c.activePlanEligible
                      ? "checkPlan"
                      : "checkRoute"
                    : c.session
                      ? "inspectTruck"
                      : "mapGoal",
            )}
          </b>
          <span>{t("demo")}</span>
        </div>
        {c.session && (
          <select
            className="spot-select"
            aria-label={t("cargoTip")}
            value={w.focus ?? ""}
            onChange={(e) => w.select(e.target.value || null)}
          >
            <option value="">{t("cargoTip")}</option>
            {!!w.disruption?.inbound && (
              <option value="inbound">{t("inbound")}</option>
            )}
            <option value="hub">{t("hubShort")}</option>
            {!!w.disruption?.ready && (
              <option value="cargo">{t("parcels")}</option>
            )}
            {w.trucks.map((a) => (
              <option key={a.v.vehicle_id} value={a.v.vehicle_id}>
                {t(a.spare ? "spareLabel" : "mainTruck")} · {a.v.vehicle_id}
              </option>
            ))}
          </select>
        )}
        <WinterVillage controller={c} world={w} />
        <div className="world-bar">
          {!c.reduceMotion && (
            <button
              onClick={() => w.pause(!w.paused)}
              aria-label={t(w.paused ? "play" : "pause")}
            >
              {w.paused ? "▶" : "Ⅱ"}{" "}
              {t(w.paused ? "resumeShort" : "pauseShort")}
            </button>
          )}
          <button onClick={c.toggleSound}>
            {t(c.soundOn ? "mute" : "sound")}
          </button>
          <button
            onClick={c.replayReaction}
            disabled={w.paused}
            aria-label={t("reactionReplay")}
          >
            ↻ {t("replay")}
          </button>
          <button
            aria-pressed={c.captionsOn}
            aria-label={t("caption")}
            onClick={() => c.setCaptionsOn(!c.captionsOn)}
          >
            CC
          </button>
          <a
            href="#technical"
            onClick={(e) => {
              e.preventDefault();
              open();
            }}
          >
            {t("details")}
          </a>
          <small>
            {t(
              c.soundOn && w.voice.unavailable
                ? "clipSilent"
                : w.approved
                  ? "timeScale"
                  : "forecastOnly",
            )}
          </small>
        </div>
      </section>
      <MissionSheet world={w} controller={c} />
      <dialog
        className="evidence-drawer sheet"
        ref={drawer}
        aria-label={t("engineering")}
        onClick={(e) => {
          if (
            e.target instanceof HTMLElement &&
            e.target.matches("#technical>summary")
          )
            drawer.current?.close();
        }}
      >
        <button onClick={() => drawer.current?.close()}>
          {t("closeSheet")} ×
        </button>
        <ConnectionPanel controller={c} />
        {c.session && <Insights controller={c} />}
      </dialog>
    </main>
  );
}
