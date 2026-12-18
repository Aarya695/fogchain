import { test, expect } from "@playwright/test";

const api = process.env.FOGCHAIN_TEST_API || "http://127.0.0.1:3000";
const radio = (p, kind) =>
  p.locator("input[name=recovery-alternative][value=" + kind + "]");
const save = (p) => p.locator(".decision-actions button");
const compare = (p) => p.locator(".compare-button");
const approve = (p) => p.locator(".approve-button");
const id = (p) => p.locator(".mission-strip strong").first().innerText();
const mode = (p, name) =>
  p
    .getByRole("navigation", { name: "Visual mode" })
    .getByRole("button", { name, exact: true })
    .click();

async function start(p, scenario = "CANONICAL-30") {
  await expect(p.locator(".connection-chip")).toHaveText("API connected");
  await p.locator("#scenario-choice").selectOption(scenario);
  await p.locator(".mission-card form").first().getByRole("button").click();
  await expect(compare(p)).toBeEnabled();
  return id(p);
}
async function resume(p, sid) {
  await p.reload();
  await p.locator("#session-id").fill(sid);
  await p.getByRole("button", { name: "Resume", exact: true }).click();
  await expect(compare(p)).toBeEnabled();
  expect(await id(p)).toBe(sid);
}
async function runComparison(p) {
  const response = p.waitForResponse(
    (r) => r.url().endsWith("/compare") && r.request().method() === "POST",
  );
  await compare(p).click();
  const result = await response;
  expect([200, 206]).toContain(result.status());
  await expect(p.locator(".alternative-card")).toHaveCount(5);
  return (await result.json()).comparison;
}
async function choose(p, kind) {
  await radio(p, kind).check();
  await save(p).click();
  await expect(approve(p)).toBeEnabled();
}
async function confirm(p) {
  await approve(p).click();
  await p.getByRole("button", { name: "Confirm approval" }).click();
}
async function post(request, sid, op, body) {
  const response = await request.post(api + "/sessions/" + sid + "/" + op, {
    data: body,
  });
  expect(response.status()).toBe(200);
  return response.json();
}
const errors = new WeakMap();
test.beforeEach(async ({ page }) => {
  errors.set(page, []);
  page.on("pageerror", (e) => errors.get(page).push(e.stack || e.message));
  await page.goto("/");
  await expect(page.locator(".connection-chip")).toHaveText("API connected");
});
test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([]);
});

test("edited preview, switch while saving, draft resume, approval and subsequent draft", async ({
  page: p,
}) => {
  const posts = [];
  p.on("request", (r) => {
    if (r.method() === "POST") posts.push(r.url().split("/").at(-1));
  });
  const sid = await start(p);
  await p.locator("#delay-number").fill("60");
  const preview = await runComparison(p);
  expect(preview.scenario_version).toBe(2);
  await expect(p.locator(".version-pill")).toContainText("v1");
  await expect(radio(p, "hold")).toBeEnabled();
  await p.locator("#budget-number").fill("2700");
  await expect(save(p)).toBeDisabled();
  await p.locator("#policy-select").selectOption("service_first");
  await runComparison(p);
  await radio(p, "hold").check();
  await mode(p, "Christmas");
  await expect(p.locator("#delay-number")).toHaveValue("60");
  await expect(p.locator("#budget-number")).toHaveValue("2700");
  await expect(p.locator("#policy-select")).toHaveValue("service_first");
  await expect(radio(p, "hold")).toBeChecked();
  await save(p).click();
  await mode(p, "Operations");
  await expect(approve(p)).toBeEnabled();
  await expect(p.locator(".version-pill")).toContainText("v2");
  const draft = await p.locator(".plan-footer span").first().innerText();
  expect(posts).toEqual(["sessions", "compare", "compare", "solve"]);
  await resume(p, sid);
  await expect(p.locator(".plan-footer span").first()).toHaveText(draft);
  await expect(approve(p)).toBeEnabled();
  await mode(p, "Christmas");
  await confirm(p);
  await expect(p.locator(".celebration-panel")).toContainText("REVISION 1");
  await mode(p, "Operations");
  await expect(approve(p)).toBeDisabled();
  await resume(p, sid);
  await expect(p.locator(".plan-summary")).toContainText(
    "HUMAN APPROVAL RECORDED",
  );
  await mode(p, "Christmas");
  await runComparison(p);
  await choose(p, "leave");
  await expect(p.locator("#plan-heading")).toHaveText("leave");
  await expect(p.locator(".celebration-panel, .scene-spark")).toHaveCount(0);
  await expect(p.locator(".santa-state")).not.toHaveText("celebrating");
  await resume(p, sid);
  await expect(p.locator("#plan-heading")).toHaveText("leave");
  await expect(approve(p)).toBeEnabled();
  expect(posts).toEqual([
    "sessions",
    "compare",
    "compare",
    "solve",
    "approve",
    "compare",
    "solve",
  ]);
});

test("lost responses preserve identical IDs and changed payloads get new IDs", async ({
  page: p,
}) => {
  await start(p);
  await runComparison(p);
  const seen = [],
    approvals = [];
  await p.route("**/solve", async (route) => {
    seen.push(route.request().postDataJSON());
    const response = await route.fetch();
    if ([1, 3].includes(seen.length)) await route.abort();
    else await route.fulfill({ response });
  });
  await radio(p, "hold").check();
  await save(p).click();
  await expect(p.getByRole("alert")).toContainText("network_error");
  await choose(p, "hold");
  expect(seen[1]).toEqual(seen[0]);
  await expect(p.getByRole("status").first()).toContainText("Recovered");
  await save(p).click();
  await expect(p.getByRole("alert")).toContainText("network_error");
  await choose(p, "leave");
  expect(seen[3].request_id).not.toBe(seen[2].request_id);
  await expect(p.locator("#plan-heading")).toHaveText("leave");
  await p.route("**/approve", async (route) => {
    approvals.push(route.request().postDataJSON());
    const response = await route.fetch();
    if (approvals.length === 1) await route.abort();
    else await route.fulfill({ response });
  });
  await confirm(p);
  await expect(p.getByRole("alert")).toContainText("network_error");
  await confirm(p);
  await expect(p.locator(".version-pill")).toContainText("r1");
  expect(approvals[0]).toEqual(approvals[1]);
});

test("competing approval disables stale draft and historical receipt cannot replace current approval", async ({
  page: p,
  request,
}) => {
  const sid = await start(p);
  const c = await runComparison(p);
  expect(c.recommended_alternative_kind).toBe("cp_sat");
  expect(c.alternatives.find((a) => a.kind === "spare").plan.plan_id).toBe(
    c.recommended_plan_id,
  );
  await expect(radio(p, "cp_sat")).toBeChecked();
  await expect(p.locator(".alternative-card--recommended")).toContainText(
    "CP-SAT",
  );
  await choose(p, "hold");
  const base = { expected_state_version: 1, expected_approval_revision: 0 };
  const a = await post(request, sid, "solve", { ...base, request_id: "a" });
  expect(a.plan.metrics).toMatchObject({
    on_time_count: 25,
    late_count: 5,
    unassigned_count: 0,
    cash_cost_rupees: 1800,
  });
  const approveA = {
    ...base,
    plan_id: a.plan.plan_id,
    request_id: "approve-a",
  };
  await post(request, sid, "approve", approveA);
  await confirm(p);
  await expect(p.locator(".freshness-row")).toContainText("Stale plan");
  await expect(approve(p)).toBeDisabled();
  await expect(p.locator(".celebration-panel")).toHaveCount(0);
  const b = await post(request, sid, "solve", {
    ...base,
    expected_approval_revision: 1,
    request_id: "b",
    selected_alternative_kind: "leave",
  });
  await post(request, sid, "approve", {
    ...base,
    expected_approval_revision: 1,
    request_id: "approve-b",
    plan_id: b.plan.plan_id,
  });
  const replay = await post(request, sid, "approve", approveA);
  expect(replay).toMatchObject({
    deduplicated: true,
    approval_revision: 1,
    current_approval_revision: 2,
    current_approved_plan_id: b.plan.plan_id,
  });
  await resume(p, sid);
  await expect(p.locator("#plan-heading")).toHaveText("leave");
  await expect(p.locator(".version-pill")).toContainText("r2");
});

test("reject malformed comparison, recover, show budget reasons and validate weather input", async ({
  page: p,
}) => {
  await start(p);
  await p.route(
    "**/compare",
    async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      json.comparison.alternatives[0].plan.checked = false;
      await route.fulfill({ response, json });
    },
    { times: 1 },
  );
  await compare(p).click();
  await expect(p.getByRole("alert")).toContainText("invalid_response");
  await expect(save(p)).toHaveCount(0);
  await p.locator("#budget-number").fill("0");
  await runComparison(p);
  await expect(radio(p, "spare")).toBeDisabled();
  await choose(p, "cp_sat");
  await p.locator(".shipment-outcomes summary").click();
  await expect(
    p
      .locator(".shipment-outcomes tbody tr")
      .filter({ hasText: "budget limit" }),
  ).toHaveCount(20);
  const weather = [];
  await p.route("**/weather/current?*", async (route) => {
    weather.push(route.request().url());
    await route.abort();
  });
  await p.locator(".weather-disclosure").click();
  await p.locator("#weather-label").fill("Test point");
  await p.locator(".weather-form button").click();
  expect(
    await p
      .locator("#weather-latitude")
      .evaluate((e) => e.validity.valueMissing),
  ).toBe(true);
  expect(weather).toHaveLength(0);
  await p.locator("#weather-latitude").fill("0");
  await p.locator("#weather-longitude").fill("0");
  await p.locator(".weather-form button").click();
  await expect(p.getByRole("alert")).toContainText("network_error");
  expect(weather[0]).toContain("latitude=0&longitude=0");
});

test("seeded comparison reserves CP-SAT time and fits the planned trucks on both screens", async ({
  page: p,
}) => {
  await start(p, "SEEDED-100");
  const result = await runComparison(p);
  expect(
    result.alternatives.find((a) => a.kind === "cp_sat").plan?.checked,
  ).toBe(true);
  if (!result.is_complete)
    await expect(p.locator(".completion-chip")).toContainText("Partial");
  for (const a of result.alternatives.filter((a) => a.status === "timeout"))
    await expect(radio(p, a.kind)).toBeDisabled();
  await choose(p, "cp_sat");
  await mode(p, "Christmas");
  for (const width of [1440, 390]) {
    await p.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    const trucks = p.locator(".scene-truck");
    await expect(trucks.first()).toBeVisible();
    const scene = await p.locator(".village-art").boundingBox();
    for (const truck of await trucks.all()) {
      const box = await truck.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(scene.x);
      expect(box.x + box.width).toBeLessThanOrEqual(scene.x + scene.width);
      // Use the actual loading bay on the new isometric map, not the old horizontal road.
      const center = await truck.evaluate((el) => [
        parseFloat(el.style.left),
        parseFloat(el.style.top),
      ]);
      expect(box.y).toBeGreaterThan(scene.y);
      expect(
        Math.abs(
          box.x + box.width / 2 - scene.x - (scene.width * center[0]) / 100,
        ),
      ).toBeLessThan(2);
      expect(
        Math.abs(
          box.y + box.height / 2 - scene.y - (scene.height * center[1]) / 100,
        ),
      ).toBeLessThan(2);
      await expect(truck).toHaveAttribute("data-departure", /.+/);
      expect(box.y + box.height).toBeLessThan(scene.y + scene.height);
    }
    expect(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
});
test("canonical operator review, exact hold approval and mobile layout", async ({
  page: p,
}) => {
  const capture = async (name, fullPage = false) => {
    if (process.env.FOGCHAIN_SCREENSHOTS === "1") {
      await p.evaluate(() => document.fonts.ready);
      await p.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      await p.screenshot({
        path: "../docs/review/" + name + ".png",
        fullPage,
        mask: [p.locator(".mission-strip strong").first()],
        maskColor: "#d9e2ea",
      });
    }
  };
  const fit = async () =>
    expect(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  await capture("operations-start");
  await mode(p, "Christmas");
  await capture("christmas-start");
  await mode(p, "Operations");
  await start(p);
  await runComparison(p);
  await choose(p, "hold");
  await expect(p.locator(".plan-summary")).toContainText("960");
  await capture("operations-review", true);
  await p.setViewportSize({ width: 390, height: 844 });
  await fit();
  await capture("operations-mobile", true);
  await mode(p, "Christmas");
  await confirm(p);
  await expect(p.locator(".celebration-panel")).toBeVisible();
  await fit();
  await capture("christmas-mobile");
  await p.setViewportSize({ width: 1440, height: 1000 });
  await capture("christmas-approved");
  await runComparison(p);
  await choose(p, "leave");
  await expect(p.locator(".celebration-panel, .scene-spark")).toHaveCount(0);
  await expect(p.locator(".plan-summary")).toContainText(
    "Eligible for approval",
  );
});

for (const sid of (process.env.FOGCHAIN_TEST_SESSIONS || "")
  .split(",")
  .filter(Boolean)) {
  test(
    "resume prepared sensitivity grid " + sid.slice(-6),
    async ({ page: p }) => {
      await resume(p, sid);
      await expect(p.locator(".sensitivity-version")).toContainText(
        "Current for scenario version",
      );
      await expect(p.locator(".sample-row")).toHaveCount(27);
      await mode(p, "Christmas");
      await expect(p.locator(".sample-row")).toHaveCount(27);
      await expect(p.getByRole("alert")).toHaveCount(0);
    },
  );
}
