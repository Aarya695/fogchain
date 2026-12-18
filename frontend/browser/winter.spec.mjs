import { test, expect } from "@playwright/test";
const mode = (p, name) =>
  p
    .getByRole("navigation", { name: "Visual mode" })
    .getByRole("button", { name, exact: true })
    .click();
async function ready(p) {
  await p.goto("/");
  await expect(p.locator(".connection-chip")).toHaveText("API connected");
}
const capture = async (p, name, fullPage = false) => {
  if (process.env.FOGCHAIN_GALLERY !== "1") return;
  await p.evaluate(async () => {
    window.scrollTo({ top: 0, behavior: "instant" });
    await document.fonts.ready;
    await Promise.all([...document.images].map((img) => img.decode()));
  });
  await p.waitForTimeout(500);
  await p.screenshot({
    path: "../docs/premium/" + name + ".jpg",
    quality: 89,
    fullPage,
    mask: [p.locator(".mission-strip strong:visible").first()],
  });
};
for (const width of [1440, 390]) {
  test(
    "North Pole approval and visual review " + width,
    async ({ page: p }) => {
      const errors = [],
        posts = [];
      p.on("pageerror", (e) => errors.push(e.message));
      p.on("request", (r) => {
        if (r.method() === "POST") posts.push(r.url().split("/").at(-1));
      });
      await p.setViewportSize({ width, height: width === 390 ? 844 : 960 });
      const photo = async (name, full = false) => {
        expect(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBeTruthy();
        await capture(p, width + "-" + name, full);
      };
      const both = async (stage, full = false) => {
        await photo("winter-" + stage, full);
        await mode(p, "Operations");
        await photo("operations-" + stage, full);
        await mode(p, "Christmas");
      };
      await ready(p);
      await photo("operations-start");
      await mode(p, "Christmas");
      await expect(p.locator(".portrait")).toHaveClass(/pose-greeting/);
      await photo("winter-start");
      await p.getByRole("button", { name: /Start Mission/ }).click();
      await expect(p.locator(".portrait")).toHaveClass(/pose-idle/);
      await photo("winter-setup", true);
      await p.getByRole("button", { name: /Open this mission/ }).click();
      await expect(p.locator(".compare-button")).toBeEnabled();
      await expect(p.locator(".portrait")).toHaveClass(/pose-concerned/);
      await expect(p.locator(".scene-truck")).toHaveCount(0);
      await both("planning", true);
      await p.route(
        "**/compare",
        async (route) => {
          await expect(p.locator(".pose-thinking")).toBeVisible();
          await route.continue();
        },
        { times: 1 },
      );
      await p.locator(".compare-button").click();
      await expect(p.locator(".recovery")).toContainText(
        "15 more on time for ₹1,800 more",
      );
      await expect(p.locator(".scene-truck")).toHaveCount(2);
      await expect(p.locator(".portrait")).toHaveClass(/pose-explaining/);
      await both("comparison", true);
      await p.locator("input[value=hold]").check();
      await expect(p.locator(".choice-title h2")).toHaveText("Hold for cargo");
      await expect(p.locator(".choice-title")).toContainText(
        "Recommended · Leave on schedule",
      );
      await expect(p.locator(".scene-truck")).toHaveCount(1);
      await expect(p.locator(".scene-truck")).toHaveCSS(
        "animation-delay",
        "4s",
      );
      await expect(p.locator(".scene-truck")).toContainText("Hold 120 min");
      await expect(p.locator(".spoken")).toContainText("15 late");
      await p.locator(".decision-actions button").click();
      await expect(p.locator(".approve-button")).toBeEnabled();
      await expect(p.locator(".choice-title")).toContainText("Saved draft");
      await both("draft", true);
      for (const name of ["Operations", "Christmas"]) {
        await mode(p, name);
        await p.locator(".approve-button").click();
        await expect(p.getByRole("dialog")).toBeVisible();
        await expect(p.getByRole("dialog")).toContainText("15 late");
        await photo(name.toLowerCase() + "-confirm");
        if (name === "Operations") {
          await p.keyboard.press("Escape");
          await expect(p.getByRole("dialog")).toHaveCount(0);
        }
      }
      await p.getByRole("button", { name: "Confirm approval" }).click();
      await expect(p.locator(".portrait")).toHaveClass(/pose-celebrating/);
      await expect(p.locator(".spoken")).toContainText("15 late");
      await expect(p.locator(".scene-spark")).toHaveCount(1);
      await both("approved", true);
      await p.getByRole("link", { name: "Details", exact: true }).click();
      await expect(p.locator(".mission-strip strong").first()).toBeVisible();
      await p.locator(".technical>summary").click();
      await p.locator("#delay-number").fill("70");
      await expect(
        p.locator(".recovery,.scene-spark,.scene-truck"),
      ).toHaveCount(0);
      expect(posts).toEqual(["sessions", "compare", "solve", "approve"]);
      expect(errors).toEqual([]);
    },
  );
}
test("reduced motion, local reaction fallback, captions and pause", async ({
  page: p,
}) => {
  await p.addInitScript(() => {
    Object.defineProperty(window, "speechSynthesis", {
      get() {
        throw Error("Browser speech is prohibited");
      },
    });
  });
  // Exercise actual failed media loading even when the approved clips are bundled.
  await p.route("**/*.mp3*", (route) =>
    route.request().resourceType() === "media"
      ? route.abort()
      : route.continue(),
  );
  await ready(p);
  await mode(p, "Christmas");
  await p.getByRole("button", { name: "Pause animation" }).click();
  await expect(p.locator(".near")).toHaveCSS("animation-play-state", "paused");
  await p.getByRole("button", { name: "Resume animation" }).click();
  await p.getByRole("button", { name: "Replay Santa’s reaction" }).click();
  await expect(p.locator(".world-bar")).toContainText("Captions only");
  await expect(p.locator(".spoken")).toContainText("Ho, ho, ho!");
  await p.getByRole("button", { name: "Mute" }).click();
  await expect(p.locator(".portrait")).not.toHaveClass(/speaking/);
  await p.getByRole("button", { name: /captions/i }).click();
  await expect(p.locator(".spoken")).toHaveCount(0);
  await p.emulateMedia({ reducedMotion: "reduce" });
  await expect(p.locator(".near")).toHaveCSS("animation-name", "none");
  await expect(p.locator(".portrait")).toHaveCSS("animation-name", "none");
});

test("restore draft, inspect samples and recover from a response failure", async ({
  page: p,
}) => {
  await ready(p);
  const sid = process.env.FOGCHAIN_TEST_SESSIONS?.split(",")[0];
  if (sid) {
    await p.locator("#session-id").fill(sid);
    await p.getByRole("button", { name: "Resume", exact: true }).click();
    await expect(p.locator(".sample-row")).toHaveCount(27);
    await expect(p.locator(".recovery")).toContainText("Saved draft");
    await expect(p.locator(".result-line")).toHaveCount(1);
    for (const view of ["Operations", "Christmas"]) {
      await mode(p, view);
      await capture(p, "1440-" + view.toLowerCase() + "-restore", true);
    }
  } else {
    await p.locator(".mission-card form").first().getByRole("button").click();
  }
  await expect(p.locator(".compare-button")).toBeEnabled();
  await p.route("**/compare", (route) => route.abort(), { times: 1 });
  await p.locator(".compare-button").click();
  await expect(p.getByRole("alert")).toContainText("network_error");
  for (const view of ["Operations", "Christmas"]) {
    await mode(p, view);
    await capture(p, "1440-" + view.toLowerCase() + "-error", true);
  }
  await p.locator(".compare-button").click();
  await expect(p.locator(".alternative-card")).toHaveCount(5);
  await expect(p.getByRole("alert")).toHaveCount(0);
  await expect(p.locator(".result-line")).toHaveCount(2);
});
