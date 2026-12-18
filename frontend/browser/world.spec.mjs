import { test, expect } from "@playwright/test";
async function track(p, duration) {
  return p.evaluate(async (ms) => {
    const get = (q) => document.querySelector(q)?.getBoundingClientRect();
    const frames = [];
    await new Promise((done) => {
      const frame = (t) => {
        const santa = get(".walker"),
          map = get(".terrain");
        if (!santa || !map) throw Error("Missing scene");
        const relative = (q, axis) => {
          const box = get(q);
          return box ? box[axis] - santa[axis] : 0;
        };
        const x = (q) => {
          const box = get(q);
          return box ? box.left - map.left : 0;
        };
        frames.push({
          t,
          santa: x(".walker"),
          boot: relative(".leg-0 .boot", "left"),
          other: relative(".leg-1 .boot", "left"),
          hand: relative(".elbow use", "left"),
          wave: relative(".wrist", "left"),
          jump: relative(".rig", "top"),
          inbound: x(".inbound-truck"),
          first: x(".scene-truck[data-action=leave]"),
          spare: x(".scene-truck[data-action=spare]"),
        });
        if (t - frames[0].t < ms) requestAnimationFrame(frame);
        else done();
      };
      requestAnimationFrame(frame);
    });
    return frames;
  }, duration);
}
const span = (frames, key) => {
  const ns = frames.map((f) => f[key]);
  return Math.max(...ns) - Math.min(...ns);
};
const stats = (frames) =>
  Object.fromEntries(
    Object.keys(frames[0]).map((key) => [key, Math.round(span(frames, key))]),
  );
const load = async (p) => {
  await p.goto("/");
  await p.locator(".connection-chip--online").waitFor();
  await p.locator(".switch button").last().click();
  await p.locator(".walker").waitFor();
};
test("canonical world moves articulated joints, inspects real objects and gates the two departures", async ({
  page: p,
}) => {
  await load(p);
  const entrance = await track(p, 2900);
  console.log("Entrance motion in CSS pixels", stats(entrance));
  for (const key of ["santa", "boot", "other", "hand", "wave"])
    expect(span(entrance, key)).toBeGreaterThan(4);
  await p.locator(".start-mission").click();
  await p.locator(".mission-card button").first().click();
  await p.locator(".inbound-truck").waitFor();
  const arrival = await track(p, 3700);
  console.log("Approach", stats(arrival));
  expect(span(arrival, "inbound")).toBeGreaterThan(40);
  await p.locator(".inbound-truck").click();
  await expect(p.locator(".inspection")).toContainText("20 shipments");
  await expect(p.locator(".inspection")).toContainText("2 hours");
  await p.locator(".crates").click();
  await expect(p.locator(".inspection")).toContainText("10 ready");
  await p.locator(".building").click();
  await expect(p.locator(".inspection")).toContainText("15 min");
  await p.locator("[data-id=TRUCK-PRIMARY]").click();
  await expect(p.locator(".inspection")).toContainText("Load capacity");
  await p.locator(".inbound-truck").click();
  await p.locator(".walker[data-motion=standing]").waitFor();
  await p.locator(".compare-button").click();
  await p.locator(".quick-pick").waitFor();
  const preview = await track(p, 2300);
  console.log("Preview", stats(preview));
  expect(span(preview, "santa")).toBeGreaterThan(20);
  expect(span(preview, "first") + span(preview, "spare")).toBeLessThan(1);
  await expect(p.locator(".walker")).toHaveAttribute("data-gesture", "point");
  await expect(p.locator(".scene-truck[data-departure]")).toHaveCount(2);
  await p.locator(".spare-truck").click();
  await expect(p.locator(".inspection")).toContainText("20 shipments");
  await p.locator(".cross").click();
  await p.locator(".decision-actions button").click();
  await p.locator(".approve-button").click();
  await expect(p.locator(".travelling,.tracks,.scene-spark")).toHaveCount(0);
  await p.locator("dialog[open] .primary-button").click();
  await p.locator(".scene-spark").waitFor();
  const approved = await track(p, 6300);
  console.log("Recorded plan", stats(approved));
  expect(span(approved, "jump")).toBeGreaterThan(4);
  const early = approved.filter((a) => a.t - approved[0].t < 2500);
  expect(span(early, "first")).toBeGreaterThan(25);
  expect(span(early, "spare")).toBeLessThan(1);
  expect(span(approved, "spare")).toBeGreaterThan(12);
  await p.locator(".replay-route").click();
  await p.getByRole("button", { name: "Pause animation" }).click();
  const paused = await track(p, 440);
  expect(span(paused, "first")).toBeLessThan(2);
  await p.locator(".switch button").first().click();
  await expect(p.locator(".receipt")).toContainText("REVISION 1");
});

test("mobile reduced motion, inspection, failed comparison and recommended hold", async ({
  page: p,
}) => {
  await p.emulateMedia({ reducedMotion: "reduce" });
  await p.setViewportSize({ width: 390, height: 844 });
  await load(p);
  await p.locator(".start-mission").click();
  await p.locator(".mission-card button").first().click();
  await p.locator(".spot-select").selectOption("hub");
  await expect(p.locator(".inspection")).toContainText("10 ready");
  await p.locator(".inbound-truck").click();
  await expect(p.locator(".inspection")).toContainText("2 hours");
  await p.locator("#delay-number").fill("60");
  await p.route("**/compare", (r) => r.abort(), { times: 1 });
  await p.locator(".compare-button").click();
  await expect(p.locator(".pose-failed")).toBeVisible();
  await expect(p.getByRole("alert")).toContainText("network_error");
  await p.locator(".compare-button").click();
  await expect(p.locator(".choice-title")).toContainText("Recommended");
  await expect(p.locator(".choice-title")).toContainText("Hold for cargo");
  await expect(p.locator(".scene-truck")).toHaveAttribute(
    "data-action",
    "hold",
  );
  await expect(p.locator(".spoken")).toContainText("1 hour");
  const stationary = await track(p, 600);
  for (const key of ["santa", "hand", "boot", "inbound"])
    expect(span(stationary, key)).toBeLessThan(1);
  await p.locator(".language select").selectOption("hi");
  await expect(p.locator(".spoken")).toContainText("30 खेप");
  expect(
    await p.evaluate(
      () =>
        document.documentElement.scrollHeight <= innerHeight + 1 &&
        document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
