import { useState, useLayoutEffect, useRef } from "react";
import { playReactions, reactions, type Reaction } from "./voice";
import type { Language } from "./locale";
import type { Mood } from "./mission";

// Preferences live with the shared application. Only a mounted world can play sound.
export function useSanta() {
  const [soundOn, setSound] = useState(false);
  const [captionsOn, setCaptionsOn] = useState(true);
  const [repeat, replay] = useState(0);
  return {
    soundOn,
    captionsOn,
    setCaptionsOn,
    repeat,
    toggleSound: () => {
      if (!soundOn) replay((n) => n + 1);
      setSound(!soundOn);
    },
    replayReaction: () => {
      setSound(true);
      replay((n) => n + 1);
    },
  };
}

export function useSantaVoice(
  {
    language,
    soundOn,
    repeat,
    setCaptionsOn,
  }: ReturnType<typeof useSanta> & { language: Language },
  event: string,
  mood: Mood,
  spare: boolean,
  waiting: boolean,
) {
  const [cue, setCue] = useState<Reaction>();
  const [take, setTake] = useState(0);
  const [failedCue, setFailedCue] = useState<Reaction>();
  const last = useRef("");
  useLayoutEffect(() => {
    setFailedCue(undefined);
    if (!soundOn || waiting) return;
    // A language change cancels the old queue before paint. Only a new event
    // or an explicit replay should restart a reaction that already began.
    const id = JSON.stringify([event, mood, spare, repeat]);
    // Inspection, closing a dialog and resuming motion must not repeat a celebration.
    if (last.current === id) return;
    const queue = reactions(mood, spare);
    if (!queue.length) return;
    let cancel: (() => void) | undefined;
    // Let the waypoint effect start a stride first. A superseded pose cancels this frame.
    const frame = requestAnimationFrame(() => {
      cancel = playReactions(
        language,
        queue,
        (active, key) => {
          setCue(active ? key : undefined);
          if (active) {
            last.current = id;
            setTake((n) => n + 1);
            setFailedCue(undefined);
          }
        },
        (key) => {
          // A missing opening interjection must not override CC for the spare cue.
          if (key === "solution" && spare) return;
          last.current = id;
          setFailedCue(key);
          setCaptionsOn(true);
        },
      );
    });
    return () => {
      cancelAnimationFrame(frame);
      cancel?.();
    };
  }, [language, soundOn, waiting, event, mood, spare, repeat, setCaptionsOn]);
  return { cue, take, unavailable: !!failedCue, captionCue: cue ?? failedCue };
}
