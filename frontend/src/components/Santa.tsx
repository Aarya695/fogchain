import type { WorldProps } from "../world/useWorld";
import { SantaRig } from "./SantaRig";

export function Santa({ controller: c, world: w }: WorldProps) {
  const { actor: a } = w,
    { t } = c.ui;
  return (
    <div
      ref={a.ref}
      className={"walker" + (!c.session ? " grand" : "")}
      data-gesture={a.gesture}
      data-facing={a.direction}
      data-motion={a.moving ? "walking" : "standing"}
    >
      <div className="contact" />
      <div
        className={"portrait pose-" + a.mood + (w.voice.cue ? " speaking" : "")}
        data-reaction={w.voice.cue}
        role="img"
        aria-label={t("santa") + " · " + t(a.mood)}
      >
        <SantaRig key={w.voice.take} mood={a.mood} />
      </div>
      <span className="reader santa-state">{t(a.mood)}</span>
      {c.captionsOn && (
        <p className="spoken" aria-live="polite">
          {w.words}
        </p>
      )}
    </div>
  );
}
