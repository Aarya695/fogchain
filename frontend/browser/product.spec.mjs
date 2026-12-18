import { test, expect } from "@playwright/test";
const mode = (p, n) => p.locator(".switch button").nth(n).click();
const lang = (p, value) => p.locator(".language select").selectOption(value);
const online = (p) =>
  expect(p.locator(".connection-chip--online")).toBeVisible();
const begin = async (p) => {
  await p.goto("/");
  await online(p);
  await p.locator(".mission-card form button").first().click();
  await expect(p.locator(".compare-button")).toBeEnabled();
};
const fit = async (p) =>
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBe(true);
async function submit(p, selector, op) {
  const response = p.waitForResponse(
    (r) => r.url().endsWith("/" + op) && r.request().method() === "POST",
  );
  await p.locator(selector).click();
  const result = await response;
  expect([200, 206]).toContain(result.status());
  return result.json();
}

test("Hindi on mobile, preview changes, explicit approval and a matching driver snapshot", async ({
  page: p,
}) => {
  const mutations = [];
  p.on("request", (r) => {
    if (r.method() === "POST") mutations.push(r.url().split("/").pop());
  });
  await p.setViewportSize({ width: 390, height: 844 });
  await begin(p);
  const session = await p.locator(".mission-strip strong").first().innerText();
  const { comparison } = await submit(p, ".compare-button", "compare");
  const cp = comparison.alternatives.find((a) => a.kind === "cp_sat").plan;
  expect(cp).toMatchObject({
    checked: true,
    solver_status: "OPTIMAL",
    metrics: {
      on_time_count: 25,
      late_count: 5,
      unassigned_count: 0,
      cash_cost_rupees: 1800,
      budget_rupees: 3000,
    },
  });
  await expect(p.locator(".option")).toHaveCount(3);
  await lang(p, "hi");
  await mode(p, 1);
  await expect(p.locator(".spoken")).toContainText("25 खेप");
  await expect(p.locator(".scene-truck")).toHaveCount(2);
  await fit(p);
  await p.locator(".quick-pick button").filter({ hasText: "रोकें" }).click();
  await expect(p.locator(".spoken")).toContainText("2 घंटे");
  await expect(p.locator(".scene-truck")).toHaveCount(1);
  await lang(p, "en");
  await expect(p.locator("input[value=hold]")).toBeChecked();
  await p.locator(".quick-pick button").first().click();
  const { plan } = await submit(p, ".decision-actions button", "solve");
  expect(plan.checked).toBe(true);
  await expect(p.locator(".approve-button")).toBeEnabled();
  await lang(p, "hi");
  await p.locator(".approve-button").click();
  await expect(p.getByRole("dialog")).toContainText("मंज़ूर");
  expect(mutations).toEqual(["sessions", "compare", "solve"]);
  await submit(p, "dialog .primary-button", "approve");
  await expect(p.locator(".scene-spark")).toBeAttached();
  await p.locator(".driver-open").click();
  await expect(p.locator(".driver")).toContainText("ट्रक रोककर");
  await fit(p);
  await expect(
    p.locator(".approve-button,.technical,.compare-button,.portrait"),
  ).toHaveCount(0);
  for (const id of plan.selected_departure_ids) {
    await p.locator(".driver select:not(.language select)").selectOption(id);
    await p.locator(".trip summary").click();
    const load = plan.assignments.filter((a) => a.departure_id === id);
    await expect(p.locator(".cargo span")).toHaveCount(load.length);
    for (const a of load)
      await expect(p.locator(".cargo")).toContainText(a.shipment_id);
    await fit(p);
  }
  await lang(p, "en");
  await expect(p.locator(".driver")).toContainText("Read only while parked");
  await p.locator(".driver button").first().click();
  await mode(p, 0);
  await expect(p.locator(".receipt")).toBeVisible();
  await p.reload();
  await online(p);
  await p.locator("#session-id").fill(session);
  await p.locator(".resume button").click();
  await expect(p.locator(".driver-open")).toBeEnabled();
  expect(mutations).toEqual(["sessions", "compare", "solve", "approve"]);
});

test("zero budget changes what Santa recommends and prevents spare activation", async ({
  page: p,
}) => {
  await begin(p);
  await mode(p, 1);
  await submit(p, ".compare-button", "compare");
  await expect(p.locator(".scene-truck[data-action=spare]")).toHaveCount(1);
  await p.locator("#budget-number").fill("0");
  await expect(p.locator(".scene-truck")).toHaveCount(0);
  const { comparison } = await submit(p, ".compare-button", "compare");
  const winner = comparison.alternatives.find(
    (a) => a.kind === comparison.recommended_alternative_kind,
  );
  expect(winner.executed_actions).toEqual(["leave"]);
  await expect(p.locator(".spoken")).toContainText("20 unassigned");
  await expect(p.locator(".scene-truck")).toHaveCount(1);
  await expect(p.locator(".scene-truck[data-action=spare]")).toHaveCount(0);
  await expect(p.locator("input[value=spare]")).toBeDisabled();
  await mode(p, 0);
  await expect(p.locator("#budget-number")).toHaveValue("0");
});

test("connection failure and recovery via the actual health check", async ({
  page: p,
}) => {
  await p.route("**/health", (r) => r.abort());
  await p.goto("/");
  await expect(p.locator(".connection-chip--offline")).toBeVisible();
  await lang(p, "hi");
  await mode(p, 1);
  await expect(p.locator(".pose-failed")).toBeVisible();
  await p.unroute("**/health");
  await p.getByRole("alert").getByRole("button").first().click();
  await online(p);
  await expect(p.getByRole("alert")).toHaveCount(0);
  await expect(p.locator(".start-mission")).toBeEnabled();
});

test("speech event cancellation, changing data, stop, mode exit and keyboard access", async ({
  page: p,
}) => {
  // Simulate only the speech callbacks. Requests still go to the real API.
  await p.addInitScript(() => {
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        speak(u) {
          window.overlap ||= !!window.line;
          window.line = u.text;
          u.onstart?.();
          u.onboundary?.();
        },
        cancel() {
          window.line = "";
        },
      },
    });
  });
  await begin(p);
  await mode(p, 1);
  const play = p.getByRole("button", { name: "Replay Santa’s narration" });
  await play.focus();
  await p.keyboard.press("Enter");
  await expect(p.locator(".speaking")).toBeVisible();
  await p.locator("#delay-number").fill("70");
  await expect
    .poll(() => p.evaluate(() => window.line))
    .toContain("1 hour 10 min");
  await lang(p, "hi");
  await expect.poll(() => p.evaluate(() => window.line)).toContain("1 घंटा");
  await p.getByRole("button", { name: "आवाज़ रोकें" }).click();
  await expect.poll(() => p.evaluate(() => window.line)).toBe("");
  await lang(p, "en");
  await play.click();
  await expect(p.locator(".speaking")).toBeVisible();
  await mode(p, 0);
  expect(await p.evaluate(() => [!!window.overlap, window.line])).toEqual([
    false,
    "",
  ]);
});

test("Driver View rejects superseded instructions before showing any cargo", async ({
  page: p,
  request,
}) => {
  await begin(p);
  const session = await p.locator(".mission-strip strong").first().innerText();
  await submit(p, ".compare-button", "compare");
  await submit(p, ".decision-actions button", "solve");
  await p.locator(".approve-button").click();
  await submit(p, "dialog .primary-button", "approve");
  await expect(p.locator(".driver-open")).toBeEnabled();
  const api = process.env.FOGCHAIN_TEST_API || "http://127.0.0.1:3000";
  const path = api + "/sessions/" + session;
  const base = { expected_state_version: 1, expected_approval_revision: 1 };
  const saved = await request.post(path + "/solve", {
    data: {
      ...base,
      request_id: "newer-draft",
      selected_alternative_kind: "leave",
    },
  });
  expect(saved.status()).toBe(200);
  const approved = await request.post(path + "/approve", {
    data: {
      ...base,
      request_id: "newer-approval",
      plan_id: (await saved.json()).plan.plan_id,
    },
  });
  expect(approved.status()).toBe(200);
  await p.locator(".driver-open").click();
  await expect(p.getByRole("alert")).toContainText("version_conflict");
  await expect(p.locator(".driver,.driver-open,.receipt")).toHaveCount(0);
  await expect(p.locator(".approve-button")).toBeDisabled();
});
