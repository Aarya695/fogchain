import type { Mood } from "./mission";
// Only approved local files from this build can be played. Absence is a supported state.
export const reactionFiles = {
  welcome: "ho-ho-ho",
  disruption: "oh-no",
  thinking: "hmm",
  solution: "aha",
  spare: "lets-go",
  approval: "wonderful",
  celebration: "ho-ho-ho",
  failure: "oh-dear",
} as const;
export type Reaction = keyof typeof reactionFiles;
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
  queue: Reaction[],
  playing: (state: boolean, cue?: Reaction) => void,
  missing: () => void,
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
    const src = clips["./world/reactions/" + reactionFiles[key] + ".mp3"];
    if (!src) {
      missing();
      next();
      return;
    }
    const audio = (active = new Audio(src));
    const failed = () => {
      if (!cancelled && active === audio) {
        active = undefined;
        missing();
        next();
      }
    };
    audio.onplaying = () => {
      if (!cancelled && active === audio) playing(true, key);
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
