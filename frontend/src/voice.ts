import type { Mood } from "./mission";
import type { Language } from "./locale";
const english = {
  welcome: "ho-ho-ho",
  disruption: "oh-no",
  thinking: "hmm",
  solution: "aha",
  spare: "lets-go",
  approval: "wonderful",
  celebration: "ho-ho-ho",
  failure: "oh-dear",
} as const;
export type Reaction = keyof typeof english;
const reactionFiles: Record<Language, Partial<Record<Reaction, string>>> = {
  en: english,
  hi: {
    welcome: "hi-welcome",
    disruption: "hi-disruption",
    thinking: "hi-thinking",
    spare: "hi-recommendation",
    approval: "hi-success",
    celebration: "hi-welcome",
  },
};
export const hindiCaptions: Partial<Record<Reaction, string>> = {
  welcome: "हो हो हो! बल्ले बल्ले!",
  disruption: "ओ तेरी!",
  thinking: "हम्म…",
  spare: "चलो जी, चलो!",
  approval: "वधिया जी, वधिया!",
  celebration: "हो हो हो! बल्ले बल्ले!",
};
export function reactions(mood: Mood, spare: boolean): Reaction[] {
  switch (mood) {
    case "greeting":
      return ["welcome"];
    case "concerned":
      return ["disruption"];
    case "thinking":
      return ["thinking"];
    case "explaining":
      return spare ? ["solution", "spare"] : ["solution"];
    case "celebrating":
      return ["approval", "celebration"];
    case "failed":
      return ["failure"];
    default:
      return [];
  }
}
const files = import.meta.glob<string>("./world/reactions/*.mp3", {
  eager: true,
  query: "?url",
  import: "default",
});
export function playReactions(
  language: Language,
  queue: Reaction[],
  playing: (state: boolean, cue?: Reaction) => void,
  missing: (cue: Reaction) => void,
  clips: Readonly<Record<string, string>> = files,
) {
  let cancelled = false,
    active: HTMLAudioElement | undefined;
  function next() {
    if (cancelled) return;
    active = undefined;
    playing(false);
    const key = queue.shift();
    if (!key) return;
    const file = reactionFiles[language][key];
    const src = file && clips["./world/reactions/" + file + ".mp3"];
    if (!src) {
      missing(key);
      if (queue.length) next();
      return;
    }
    const audio = (active = new Audio(src));
    const failed = () => {
      if (!cancelled && active === audio) {
        active = undefined;
        audio.pause();
        playing(false);
        missing(key);
      }
    };
    let started = false;
    audio.onplaying = () => {
      if (!cancelled && active === audio && !started) {
        started = true;
        playing(true, key);
      }
    };
    audio.onerror = failed;
    audio.onended = () => {
      if (active === audio) next();
    };
    void audio.play().catch(failed);
  }
  next();
  return () => {
    cancelled = true;
    if (active) {
      active.onended = null;
      active.pause();
      active.currentTime = 0;
    }
    playing(false);
  };
}
