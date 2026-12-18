import { useState, useEffect, useRef } from "react";
import type { Language } from "./locale";
import type { mission } from "./mission";
import { bell, voice } from "./voice";

export function useSanta(
  enabled: boolean,
  language: Language,
  scene: ReturnType<typeof mission>,
  identity: string,
) {
  const [soundOn, setSoundOn] = useState(false),
    [captionsOn, setCaptionsOn] = useState(true);
  const [speaking, setSpeaking] = useState(false),
    [unavailable, setUnavailable] = useState(false);
  const [repeat, setRepeat] = useState(0);
  const [stopped, setStopped] = useState<string | null>(null);
  const { caption, mood: santaMood } = scene;
  const token = JSON.stringify([language, caption, identity]);
  const chime = useRef<AudioContext | undefined>(undefined);
  const mouth = useRef<SVGEllipseElement>(null);
  const closeBell = () => {
    void chime.current?.close().catch(() => {});
    chime.current = undefined;
  };
  useEffect(() => {
    if (!enabled || !soundOn) closeBell();
    return () => {
      if (!enabled) closeBell();
    };
  }, [enabled, soundOn]);
  useEffect(() => () => closeBell(), []);
  useEffect(() => {
    if (!enabled || !soundOn || stopped === token) return;
    let stop: (() => void) | undefined;
    const timer = window.setTimeout(() => {
      setUnavailable(false);
      stop = voice.play(
        { language, text: caption, mood: santaMood },
        {
          playing: setSpeaking,
          mouth: (x) => mouth.current?.setAttribute("ry", String(1 + 5 * x)),
          unavailable: () => {
            setUnavailable(true);
            setCaptionsOn(true);
          },
        },
      );
    }, 180);
    return () => {
      clearTimeout(timer);
      stop?.();
    };
  }, [enabled, soundOn, token, language, caption, santaMood, repeat, stopped]);
  function toggleSound() {
    if (!soundOn) {
      closeBell();
      chime.current = bell();
    }
    setStopped(null);
    setSoundOn(!soundOn);
  }
  function speakCurrentCaption() {
    setStopped(null);
    setSoundOn(true);
    setRepeat((r) => r + 1);
  }
  function stopNarration() {
    closeBell();
    setStopped(token);
  }
  return {
    caption,
    santaMood,
    soundOn,
    toggleSound,
    captionsOn,
    setCaptionsOn,
    speaking,
    speakCurrentCaption,
    stopNarration,
    mouth,
    unavailable,
  };
}
