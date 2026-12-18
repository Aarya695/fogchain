import type { Props } from "./UI";
import { SantaRig } from "./SantaRig";
export function Santa({ controller: c }: Props) {
  const { t } = c.ui;
  return (
    <section className="guide">
      <div
        className={
          "portrait pose-" + c.santaMood + (c.speaking ? " speaking" : "")
        }
        role="img"
        aria-label={t("santa") + " · " + t(c.santaMood)}
      >
        <SantaRig mouth={c.mouth} mood={c.santaMood} />
      </div>
      <div className="guide-text">
        <div className="guide-line">
          <b>{t("santa")}</b>
          <span className="santa-state">{t(c.santaMood)}</span>
        </div>
        <div aria-live="polite">
          {c.captionsOn && <p className="spoken">{c.caption}</p>}
        </div>
        <div className="guide-controls">
          <button onClick={c.toggleSound}>
            {t(c.soundOn ? "mute" : "sound")}
          </button>
          <button onClick={c.speakCurrentCaption} aria-label={t("replayLine")}>
            {t("replay")}
          </button>
          {c.soundOn && <button onClick={c.stopNarration}>{t("stop")}</button>}
          <button
            aria-pressed={c.captionsOn}
            aria-label={t("caption")}
            onClick={() => c.setCaptionsOn(!c.captionsOn)}
          >
            {t("caption")}
          </button>
          <small>{t(c.soundOn && c.unavailable ? "silent" : "fallback")}</small>
        </div>
      </div>
    </section>
  );
}
