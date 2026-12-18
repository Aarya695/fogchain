import type { CSSProperties } from "react";
import type { FogChainController } from "../useFogChain";
export type SantaMood =
  | "idle"
  | "greeting"
  | "concerned"
  | "thinking"
  | "explaining"
  | "celebrating";
// Cell, left/right eye centres, and mouth centre in a 512 px atlas cell.
const poses: Record<
  SantaMood,
  [number, number, number, number, number, number, number]
> = {
  greeting: [0, 199, 146, 255, 134, 248, 215],
  idle: [1, 204, 154, 265, 144, 245, 211],
  concerned: [2, 211, 158, 268, 147, 263, 221],
  thinking: [3, 206, 150, 262, 128, 246, 192],
  explaining: [4, 172, 152, 224, 136, 224, 214],
  celebrating: [5, 217, 136, 282, 123, 263, 202],
};
export function Santa({ controller: c }: { controller: FogChainController }) {
  const { santaMood: mood, speaking } = c;
  const [cell, lx, ly, rx, ry, mx, my] = poses[mood];
  const at = (x: number, y: number) => ({
    left: x / 5.12 + "%",
    top: y / 5.12 + "%",
  });
  return (
    <section className="guide" aria-label="Santa’s dispatch notes">
      <div
        className={"portrait pose-" + mood + (speaking ? " speaking" : "")}
        role="img"
        aria-label={"Santa is " + (mood === "concerned" ? "worried" : mood)}
        style={
          {
            "--atlas":
              (cell % 3) * 50 + "% " + Math.floor(cell / 3) * 100 + "%",
          } as CSSProperties
        }
      >
        <div className="fur" />
        {mood === "greeting" && <div className="mitten" />}
        {mood !== "celebrating" && (
          <>
            <i className="lid" style={at(lx, ly)} />
            <i className="lid" style={at(rx, ry)} />
          </>
        )}
        <i className="voice" style={at(mx, my)} />
      </div>
      <div className="dispatch-note">
        <div className="guide-line">
          <strong>Santa</strong>
          <span className="santa-state">
            {mood === "concerned" ? "worried" : mood}
          </span>
          <div className="guide-controls">
            <button
              type="button"
              onClick={c.toggleSound}
              aria-pressed={c.soundOn}
            >
              {c.soundOn ? "Mute" : "Sound on"}
            </button>
            <button
              type="button"
              onClick={c.speakCurrentCaption}
              aria-label="Replay Santa’s narration"
            >
              Replay
            </button>
            <button
              type="button"
              onClick={() => c.setCaptionsOn(!c.captionsOn)}
              aria-pressed={c.captionsOn}
            >
              CC<span className="reader"> captions</span>
            </button>
          </div>
        </div>
        {c.captionsOn && (
          <p className="spoken" aria-live="polite">
            {c.caption}
          </p>
        )}
      </div>
    </section>
  );
}
