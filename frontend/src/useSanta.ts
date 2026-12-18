import { useState, useEffect, useRef } from "react";
import { playReactions, reactions, type Reaction } from "./voice";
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
  { soundOn, repeat, setCaptionsOn }: ReturnType<typeof useSanta>,
  event: string,
  mood: Mood,
  spare: boolean,
  waiting: boolean,
) {
  const [cue, setCue] = useState<Reaction>();
  const [take, setTake] = useState(0);
  const [unavailable, setUnavailable] = useState(false);
  const last = useRef("");
  useEffect(() => {
    if (!soundOn || waiting) return;
    const id = JSON.stringify([event, mood, spare, repeat]);
    // Inspection, closing a dialog and resuming motion must not repeat a celebration.
    if (last.current === id) return;
    setUnavailable(false);
    const queue = reactions(mood, spare);
    if (!queue.length) return;
    let cancel: (() => void) | undefined;
    // Let the waypoint effect start a stride first. A superseded pose cancels this frame.
    const frame = requestAnimationFrame(() => {
      cancel = playReactions(
        queue,
        (active, key) => {
          setCue(active ? key : undefined);
          if (active) {
            last.current = id;
            setTake((n) => n + 1);
            setUnavailable(false);
          }
        },
        () => {
          setUnavailable(true);
          setCaptionsOn(true);
        },
      );
    });
    return () => {
      cancelAnimationFrame(frame);
      cancel?.();
    };
  }, [soundOn, waiting, event, mood, spare, repeat, setCaptionsOn]);
  return { cue, take, unavailable };
}
