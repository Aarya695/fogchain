import type { Language } from "./locale";
import type { Mood } from "./mission";
export type Line = { language: Language; text: string; mood: Mood };
type Events = {
  playing: (active: boolean) => void;
  mouth: (openness: number) => void;
  unavailable: () => void;
};
export interface VoiceProvider {
  play: (line: Line, events: Events) => () => void;
}
// Only exact, reviewed translations can use recorded audio. Never reuse a generic outcome clip.
export const recordings: Partial<Record<Language, Record<string, string>>> = {};
export const voice: VoiceProvider = {
  play({ language, text, mood }, events) {
    let cancelled = false,
      frame = 0,
      timer = 0;
    let audio: HTMLAudioElement | undefined,
      ctx: AudioContext | undefined,
      utterance: SpeechSynthesisUtterance | undefined;
    function finish() {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      events.mouth(0);
      events.playing(false);
      void ctx?.close().catch(() => {});
      ctx = undefined;
    }
    function browser() {
      const synth = window.speechSynthesis;
      if (!synth || typeof SpeechSynthesisUtterance === "undefined") {
        events.unavailable();
        return;
      }
      const voices = synth.getVoices?.() ?? [];
      const matching = voices.filter(
        (v) => v.localService && v.lang.toLowerCase().startsWith(language),
      );
      if (voices.length && !matching.length) {
        events.unavailable();
        return;
      }
      const u = (utterance = new SpeechSynthesisUtterance(text));
      u.lang = language + "-IN";
      u.voice = matching.find((v) => v.lang === u.lang) ?? matching[0] ?? null;
      u.rate = mood === "concerned" ? 0.88 : 0.96;
      u.pitch = mood === "greeting" ? 0.93 : 0.84;
      u.onstart = () => {
        if (!cancelled) events.playing(true);
      };
      u.onboundary = () => {
        if (cancelled) return;
        events.mouth(0.85);
        clearTimeout(timer);
        timer = window.setTimeout(() => events.mouth(0.12), 110);
      };
      u.onend = () => {
        if (!cancelled) finish();
      };
      u.onerror = () => {
        if (!cancelled) {
          finish();
          events.unavailable();
        }
      };
      try {
        synth.speak(u);
      } catch {
        finish();
        events.unavailable();
      }
    }
    const src = recordings[language]?.[text];
    if (src && window.AudioContext) {
      const clip = (audio = new Audio(src));
      ctx = new AudioContext();
      const meter = ctx.createAnalyser();
      meter.fftSize = 512;
      ctx
        .createMediaElementSource(clip)
        .connect(meter)
        .connect(ctx.destination);
      const samples = new Float32Array(meter.fftSize);
      const update = () => {
        if (cancelled) return;
        meter.getFloatTimeDomainData(samples);
        events.mouth(
          Math.min(
            1,
            Math.sqrt(samples.reduce((s, x) => s + x * x, 0) / samples.length) *
              7,
          ),
        );
        frame = requestAnimationFrame(update);
      };
      clip.onended = () => {
        if (!cancelled) finish();
      };
      void ctx
        .resume()
        .then(() => {
          if (cancelled) return;
          return clip.play();
        })
        .then(() => {
          if (!cancelled) {
            events.playing(true);
            update();
          }
        })
        .catch(() => {
          if (!cancelled) {
            finish();
            browser();
          }
        });
    } else browser();
    return () => {
      cancelled = true;
      audio?.pause();
      if (utterance) window.speechSynthesis?.cancel();
      finish();
    };
  },
};
// Quiet two-note cue, generated locally on the user's sound gesture.
export function bell() {
  if (!window.AudioContext) return;
  const ctx = new AudioContext();
  for (const [i, hz] of [523.25, 783.99].entries()) {
    const tone = ctx.createOscillator(),
      gain = ctx.createGain(),
      start = ctx.currentTime + i * 0.12;
    tone.frequency.value = hz;
    tone.connect(gain).connect(ctx.destination);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.032, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.55);
    tone.start(start);
    tone.stop(start + 0.57);
  }
  return ctx;
}
