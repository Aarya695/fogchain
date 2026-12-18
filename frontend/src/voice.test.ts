import { it, expect, vi, afterEach } from "vitest";
import { playReactions, reactions } from "./voice";
afterEach(() => vi.unstubAllGlobals());
it("uses the spare cue only when relevant and schedules the approval before laughter", () => {
  expect(reactions("explaining", true)).toEqual(["solution", "spare"]);
  expect(reactions("explaining", false)).toEqual(["solution"]);
  expect(reactions("celebrating", false)).toEqual(["approval", "celebration"]);
});
it("silently falls back when a clip is missing", () => {
  const missing = vi.fn();
  playReactions("en", ["welcome"], vi.fn(), missing, {})();
  expect(missing).toHaveBeenCalledTimes(1);
});
it("stops a pending queue and ignores late playback events", () => {
  const media: HTMLAudioElement[] = [];
  class Clip {
    pause = vi.fn();
    play = async () => {};
    constructor() {
      media.push(this as unknown as HTMLAudioElement);
    }
  }
  vi.stubGlobal("Audio", Clip);
  const playing = vi.fn(),
    missing = vi.fn();
  const cancel = playReactions("en", ["solution", "spare"], playing, missing, {
    "./world/reactions/aha.mp3": "a",
    "./world/reactions/lets-go.mp3": "b",
  });
  expect(media.length).toBe(1);
  const first = media[0]!,
    done = first.onended!;
  first.onplaying!(new Event("playing"));
  expect(playing).toHaveBeenLastCalledWith(true, "solution");
  cancel();
  done.call(first, new Event("ended"));
  first.onplaying!(new Event("playing"));
  expect(first.pause).toHaveBeenCalledOnce();
  expect(media.length).toBe(1);
  expect(playing).toHaveBeenLastCalledWith(false);
});

it("plays the recorded spare cue even when the solution recording is absent", () => {
  const play = vi.fn(async () => {});
  class Clip {
    play = play;
    pause = vi.fn();
  }
  vi.stubGlobal("Audio", Clip);
  const missing = vi.fn();
  const stop = playReactions(
    "en",
    reactions("explaining", true),
    vi.fn(),
    missing,
    {
      "./world/reactions/lets-go.mp3": "spare.mp3",
    },
  );
  expect(missing).toHaveBeenCalledOnce();
  expect(play).toHaveBeenCalledOnce();
  stop();
});

it("keeps Hindi silent when only the English equivalent exists", () => {
  const missing = vi.fn();
  const create = vi.fn();
  vi.stubGlobal("Audio", create);
  playReactions("hi", ["welcome"], vi.fn(), missing, {
    "./world/reactions/ho-ho-ho.mp3": "english.mp3",
  })();
  expect(missing).toHaveBeenCalledWith("welcome");
  expect(create).not.toHaveBeenCalled();
});

it("cancels the queued Hindi laugh and ignores a late play event", () => {
  const created: HTMLAudioElement[] = [];
  class Clip {
    pause = vi.fn();
    play = async () => {};
    src: string;
    constructor(src: string) {
      this.src = src;
      created.push(this as unknown as HTMLAudioElement);
    }
  }
  vi.stubGlobal("Audio", Clip);
  const notify = vi.fn();
  const stop = playReactions(
    "hi",
    ["approval", "celebration"],
    notify,
    vi.fn(),
    {
      "./world/reactions/hi-success.mp3": "success",
      "./world/reactions/hi-welcome.mp3": "laugh",
    },
  );
  const first = created[0]!;
  expect(first.src).toBe("success");
  const ended = first.onended!;
  first.onplaying!(new Event("playing"));
  first.onplaying!(new Event("playing"));
  expect(notify.mock.calls.filter(([active]) => active)).toHaveLength(1);
  stop();
  ended.call(first, new Event("ended"));
  first.onplaying!(new Event("playing"));
  expect(created).toHaveLength(1);
  expect(notify).toHaveBeenLastCalledWith(false);
});
