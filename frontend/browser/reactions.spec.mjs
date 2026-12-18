import { test, expect } from "@playwright/test";

// Monitor the real decoded signal in Chrome, leaving the output connected to the device.
test.use({ launchOptions: { ignoreDefaultArgs: ["--mute-audio"] } });

test("recorded reactions follow gestures, mute, replay and the approved departure", async ({
  page: p,
}) => {
  p.on("pageerror", (error) => console.log(error.message));
  await p.addInitScript(() => {
    const ctx = new AudioContext();
    document.addEventListener("click", () => void ctx.resume(), {
      once: true,
      capture: true,
    });
    const original = HTMLMediaElement.prototype.play;
    window.takes = [];
    HTMLMediaElement.prototype.play = function (...args) {
      const analyser = ctx.createAnalyser();
      ctx
        .createMediaElementSource(this)
        .connect(analyser)
        .connect(ctx.destination);
      const pcm = new Float32Array(analyser.fftSize);
      const take = {
        name: this.src.split("/").pop(),
        peak: 0,
        frames: 0,
        ended: false,
        paused: false,
      };
      window.takes.push(take);
      this.addEventListener("pause", () => {
        take.paused = true;
      });
      this.addEventListener("ended", () => {
        take.ended = true;
      });
      this.addEventListener("playing", () => {
        const started = performance.now();
        const frame = () => {
          if (this.paused) return;
          analyser.getFloatTimeDomainData(pcm);
          const peak = Math.max(...pcm);
          take.peak = Math.max(take.peak, peak);
          const actor = document.querySelector(".walker");
          const cue = actor?.querySelector(".speaking")?.dataset.reaction;
          if (cue && peak > 0.015) {
            take.frames++;
            if (!take.cue) {
              take.cue = cue;
              take.gesture = actor.dataset.gesture;
              take.pose = actor.querySelector(".portrait").classList[1];
              take.syncMs = Math.round(performance.now() - started);
            }
            const joint = actor.querySelector(
              {
                welcome: ".wrist",
                disruption: ".head",
                thinking: ".head",
                spare: ".sleeve",
                approval: ".rig",
                celebration: ".wrist",
              }[cue],
            );
            const mat = getComputedStyle(joint).transform;
            take.moved ||= !!take.matrix && mat !== take.matrix;
            take.matrix = mat;
          }
          requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      });
      return original.apply(this, args);
    };
  });
  const click = (s) => p.locator(s).first().click();
  const hear = async (name, gesture, pose) => {
    await p.waitForFunction(
      (key) => {
        const a = window.takes.at(-1);
        return a?.cue === key && a.frames >= 3 && a.peak > 0.025 && a.moved;
      },
      name,
      { timeout: 10000 },
    );
    const { matrix, ...sample } = await p.evaluate(() => window.takes.at(-1));
    console.log("Decoded Santa audio", sample);
    expect(sample.gesture).toBe(gesture);
    expect(sample.pose).toBe("pose-" + pose);
    expect(sample.peak).toBeGreaterThan(0.025);
    expect(sample.syncMs).toBeLessThan(600);
  };
  await p.goto("/");
  await p.locator(".connection-chip--online").waitFor();
  await p.locator(".switch button").last().click();
  await p.getByRole("button", { name: "Sound on", exact: true }).click();
  await hear("welcome", "wave", "greeting");
  await p.getByRole("button", { name: "Mute", exact: true }).click();
  await p.waitForFunction(() => window.takes[0].paused);
  await expect(p.locator(".speaking")).toHaveCount(0);
  expect(await p.evaluate(() => window.takes[0].ended)).toBe(false);
  await p.getByRole("button", { name: "Replay Santa’s reaction" }).click();
  await p.waitForFunction(() => window.takes.length === 2);
  await hear("welcome", "wave", "greeting");
  await click(".start-mission");
  await click(".mission-card button");
  await hear("disruption", "rest", "concerned");
  await p.locator(".language select").selectOption("hi");
  await expect(p.locator(".spoken")).toContainText("खेप");
  await p.locator(".language select").selectOption("en");
  await click(".building");
  await p.locator(".walker[data-motion=standing]").waitFor();
  // Hold just this request in the test so fast local solves cannot skip the pending pose.
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await p.route(
    "**/compare",
    async (route) => {
      await gate;
      await route.continue();
    },
    { times: 1 },
  );
  await click(".compare-button");
  try {
    await hear("thinking", "study", "thinking");
  } finally {
    release();
  }
  await p.locator(".quick-pick").waitFor();
  await hear("spare", "point", "explaining");
  await click(".decision-actions button");
  await click(".approve-button");
  expect(
    await p.evaluate(() => window.takes.some((x) => x.cue === "approval")),
  ).toBe(false);
  await click("dialog[open] .primary-button");
  await p.locator(".scene-spark").waitFor();
  await hear("approval", "jump", "celebrating");
  await hear("celebration", "jump", "celebrating");
  await click(".switch button");
  await p.waitForFunction(() => window.takes.every((x) => x.paused));
  await expect(p.locator(".receipt")).toBeVisible();
});
