import { test, expect } from "@playwright/test";

// Monitor the real decoded signal in Chrome, leaving the output connected to the device.
test.use({ launchOptions: { ignoreDefaultArgs: ["--mute-audio"] } });

const clips = {
  welcome: ["ho-ho-ho", "hi-welcome", "हो हो हो! बल्ले बल्ले!"],
  disruption: ["oh-no", "hi-disruption", "ओ तेरी!"],
  thinking: ["hmm", "hi-thinking", "हम्म…"],
  spare: ["lets-go", "hi-recommendation", "चलो जी, चलो!"],
  approval: ["wonderful", "hi-success", "वधिया जी, वधिया!"],
  celebration: ["ho-ho-ho", "hi-welcome", "हो हो हो! बल्ले बल्ले!"],
};
for (const hi of [false, true]) {
  const lang = hi ? "hi" : "en";
  test(
    "recorded reactions follow gestures, mute, replay and the approved departure " +
      lang,
    async ({ page: p }) => {
      const errors = [];
      p.on("pageerror", (error) => errors.push(error.message));
      if (hi) await p.setViewportSize({ width: 390, height: 844 });
      await p.addInitScript(() => {
        const ctx = new AudioContext();
        document.addEventListener("click", () => void ctx.resume(), {
          once: true,
          capture: true,
        });
        const original = HTMLMediaElement.prototype.play;
        window.takes = [];
        let prior;
        HTMLMediaElement.prototype.play = function (...args) {
          const analyser = ctx.createAnalyser();
          ctx
            .createMediaElementSource(this)
            .connect(analyser)
            .connect(ctx.destination);
          const pcm = new Float32Array(analyser.fftSize);
          const take = {
            name: this.src.split("/").pop(),
            overlap: !!prior && !prior.paused,
            peak: 0,
            frames: 0,
            ended: false,
            paused: false,
          };
          prior = this;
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
                  take.caption = document.querySelector(".spoken")?.textContent;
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
                const mouth = getComputedStyle(actor.querySelector(".lips")).ry;
                take.talking ||= !!take.mouth && take.mouth !== mouth;
                take.mouth = mouth;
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
            return (
              a?.cue === key &&
              a.frames >= 3 &&
              a.peak > 0.025 &&
              a.moved &&
              a.talking
            );
          },
          name,
          { timeout: 10000 },
        );
        const { matrix, ...sample } = await p.evaluate(() =>
          window.takes.at(-1),
        );
        console.log(lang, name, sample.name, sample.syncMs, "ms");
        const [enFile, hiFile, caption] = clips[name];
        const filename = hi ? hiFile : enFile;
        expect(sample.name.split("?")[0]).toMatch(
          new RegExp("^" + filename + "(?:-[A-Za-z0-9_-]+)?[.]mp3$"),
        );
        if (hi) expect(sample.caption).toBe(caption);
        expect(sample.gesture).toBe(gesture);
        expect(sample.pose).toBe("pose-" + pose);
        expect(sample.peak).toBeGreaterThan(0.025);
        expect(sample.syncMs).toBeLessThan(600);
      };
      await p.goto("/");
      await p.locator(".connection-chip--online").waitFor();
      const change = (l) => p.locator(".language select").selectOption(l);
      await change(lang);
      await p.locator(".switch button").last().click();
      await p
        .getByRole("button", {
          name: hi ? "आवाज़ चालू करें" : "Sound on",
          exact: true,
        })
        .click();
      await hear("welcome", "wave", "greeting");
      await p
        .getByRole("button", {
          name: hi ? "आवाज़ बंद करें" : "Mute",
          exact: true,
        })
        .click();
      await p.waitForFunction(() => window.takes[0].paused);
      await expect(p.locator(".speaking")).toHaveCount(0);
      expect(await p.evaluate(() => window.takes[0].ended)).toBe(false);
      await p
        .getByRole("button", {
          name: hi ? "सांता की आवाज़ फिर सुनें" : "Replay Santa’s reaction",
        })
        .click();
      await p.waitForFunction(() => window.takes.length === 2);
      await hear("welcome", "wave", "greeting");
      await click(".start-mission");
      await click(".mission-card button");
      await hear("disruption", "rest", "concerned");
      const count = await p.evaluate(() => window.takes.length);
      await change(hi ? "en" : "hi");
      await expect(p.locator(".spoken")).toContainText(
        hi ? "shipments" : "खेप",
      );
      await p.waitForFunction(() => window.takes.at(-1).paused);
      expect(await p.evaluate(() => window.takes.at(-1).ended)).toBe(false);
      await change(lang);
      await click(".building");
      expect(await p.evaluate(() => window.takes.length)).toBe(count);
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
      if (hi) {
        // Cancel a two-clip sequence before the second recording starts.
        await p
          .getByRole("button", { name: "सांता की आवाज़ फिर सुनें" })
          .click();
        await hear("approval", "jump", "celebrating");
        const before = await p.evaluate(() => window.takes.length);
        await change("en");
        await p.waitForFunction(() => window.takes.at(-1).paused);
        await p.waitForTimeout(1300);
        expect(await p.evaluate(() => window.takes.length)).toBe(before);
      }
      expect(await p.evaluate(() => window.takes.some((x) => x.overlap))).toBe(
        false,
      );
      expect(
        await p.evaluate(
          (expected) =>
            window.takes.some((x) => x.name.startsWith("hi-") !== expected),
          hi,
        ),
      ).toBe(false);
      await click(".switch button");
      await p.waitForFunction(() => window.takes.every((x) => x.paused));
      await expect(p.locator(".receipt")).toBeVisible();
      expect(errors).toEqual([]);
    },
  );
}

test("Hindi media failure keeps the Hindi caption with no cross-language retry", async ({
  page: p,
}) => {
  const requests = [];
  await p.route("**/*.mp3*", (route) => {
    if (route.request().resourceType() !== "media") return route.continue();
    requests.push(route.request().url());
    return route.abort();
  });
  await p.goto("/");
  await p.locator(".connection-chip--online").waitFor();
  await p.locator(".language select").selectOption("hi");
  await p.locator(".switch button").last().click();
  await p.getByRole("button", { name: "संवाद", exact: true }).click();
  await p.getByRole("button", { name: "आवाज़ चालू करें" }).click();
  await expect(p.locator(".world-bar")).toContainText("केवल संवाद");
  await expect(p.locator(".spoken")).toHaveText("हो हो हो! बल्ले बल्ले!");
  await expect(p.locator(".speaking")).toHaveCount(0);
  expect(requests.length).toBeGreaterThan(0);
  expect(requests.every((r) => r.includes("hi-welcome"))).toBeTruthy();
});
