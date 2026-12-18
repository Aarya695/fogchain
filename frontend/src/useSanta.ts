import { useEffect, useState, useCallback, useRef } from "react";
import type { SantaMood } from "./components/Santa";
import { describeResult, type RecoveryView } from "./recovery";

export function useSanta(
  winter: boolean,
  mood: SantaMood,
  setNotice: (s: string) => void,
  view: RecoveryView,
  delay: number,
  started: boolean,
  hasSession: boolean,
  failed: boolean,
  comparing: boolean,
) {
  const [soundOn, setSoundOn] = useState(false);
  const [captionsOn, setCaptionsOn] = useState(true);
  const [speaking, setSpeaking] = useState(false);
  const current = useRef<SpeechSynthesisUtterance | null>(null);
  const santaMood: SantaMood = comparing
    ? "thinking"
    : failed
      ? "concerned"
      : view.plan
        ? view.phase === "Approved"
          ? "celebrating"
          : "explaining"
        : !hasSession
          ? started
            ? "idle"
            : "greeting"
          : mood === "concerned" || delay > 0
            ? "concerned"
            : "idle";
  const caption = comparing
    ? "One moment while we check your request."
    : failed
      ? "Something needs attention. Please review the message before continuing."
      : view.plan
        ? describeResult(view)
        : !hasSession
          ? started
            ? "Choose a shipment scenario, or resume a saved mission."
            : "Welcome to the North Pole! Can you help me get these parcels on their way?"
          : Number.isInteger(delay) && delay >= 0 && delay <= 1440
            ? "The inbound delay is estimated at " +
              delay +
              " minutes. Let’s compare our recovery options."
            : "Check the planning inputs before comparing.";
  const cancel = useCallback(() => {
    if (current.current) {
      current.current = null;
      window.speechSynthesis?.cancel();
    }
    setSpeaking(false);
  }, []);
  const speak = useCallback(
    (text: string) => {
      if (
        !window.speechSynthesis ||
        typeof SpeechSynthesisUtterance === "undefined"
      ) {
        setNotice(
          "Speech is unavailable in this browser. Captions are available.",
        );
        setSoundOn(false);
        setCaptionsOn(true);
        return;
      }
      cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      current.current = utterance;
      utterance.lang = "en-IN";
      utterance.rate = 0.96;
      utterance.pitch = 0.88;
      utterance.onstart = () => {
        if (current.current === utterance) setSpeaking(true);
      };
      utterance.onend = () => {
        if (current.current === utterance) {
          current.current = null;
          setSpeaking(false);
        }
      };
      utterance.onerror = () => {
        if (current.current === utterance) {
          current.current = null;
          setSpeaking(false);
          setCaptionsOn(true);
          setSoundOn(false);
          setNotice(
            "Speech playback failed. Santa’s notes are shown as captions.",
          );
        }
      };
      window.speechSynthesis.speak(utterance);
    },
    [cancel, setNotice],
  );
  useEffect(() => {
    if (winter && soundOn) {
      const timer = window.setTimeout(() => speak(caption), 350);
      return () => {
        window.clearTimeout(timer);
        cancel();
      };
    }
    cancel();
  }, [winter, soundOn, caption, speak, cancel]);
  function toggleSound() {
    setSoundOn((on) => !on);
  }
  function speakCurrentCaption() {
    if (soundOn) speak(caption);
    else setSoundOn(true);
  }
  return {
    soundOn,
    toggleSound,
    captionsOn,
    setCaptionsOn,
    speakCurrentCaption,
    santaMood,
    caption,
    speaking,
  };
}
