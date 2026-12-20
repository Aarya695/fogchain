// Run from frontend/. No AWS requests in --local. Real verification is opt-in.
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { strict as assert } from "node:assert";
import { chromium } from "@playwright/test";
import { build } from "vite";

const mode = process.argv[2];
const pages = process.argv.includes("--pages") ? await import("./pages.mjs") : null;
assert(["--local", "--build", "--verify", "--mission"].includes(mode), "Choose a mode");
const local = mode === "--local";
const cfg = local ? {
  SiteOrigin: pages?.siteOrigin ?? "https://dpilot.cloudfront.net",
  AuthOrigin: "https://fogchain-test.auth.ap-south-1.amazoncognito.com",
  Issuer: "https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_mock",
  ClientId: "localtest",
  ApiUrl: "https://pilottest.execute-api.ap-south-1.amazonaws.com",
} : JSON.parse(readFileSync(pages ? "../.local/pages.json" : "../.local/pilot.json"));
const {SiteOrigin: site, AuthOrigin: domain, Issuer: issuer, ClientId: client, ApiUrl: api} = cfg;
if (pages) pages.settings(cfg, local);
else assert.match(site, /^https:\/\/d[a-z0-9]+\.cloudfront\.net$/);
assert.match(domain, /^https:\/\/fogchain-(?:[0-9]{12}|test)\.auth\.ap-south-1\.amazoncognito\.com$/);
assert.match(issuer, /^https:\/\/cognito-idp\.ap-south-1\.amazonaws\.com\/ap-south-1_\w+$/);
assert.match(client, /^[a-zA-Z0-9]+$/);
assert.match(api, /^https:\/\/[a-z0-9]+\.execute-api\.ap-south-1\.amazonaws\.com$/);
const out = resolve("../.local", pages ? (local ? "pages-test-" + Date.now() : "pages-upload") : (local ? "mock-pilot" : "pilot-dist"));
if (pages && (local || mode === "--build")) {
  await pages.packagePages(cfg, local, out);
} else if (local || mode === "--build") {
  Object.assign(process.env, {
    VITE_FOGCHAIN_SITE_ORIGIN: site, VITE_FOGCHAIN_CLIENT_ID: client,
    VITE_FOGCHAIN_ISSUER: issuer, VITE_FOGCHAIN_API_BASE_URL: api,
    VITE_FOGCHAIN_AUTH_ORIGIN: domain,
  });
  await build({logLevel: "error", build: {outDir: out, emptyOutDir: false}});
  console.log("Built isolated pilot bundle", out);
}
if (mode === "--build") process.exit(0);
if (pages) await pages.verifyPages(out, cfg, local);

async function checkEdge() {
  const head = await fetch(site);
  assert.equal(head.status, 200);
  assert.match(head.headers.get("content-security-policy") || "", /frame-ancestors 'none'/);
  assert.equal(await head.text(), readFileSync(resolve(out, "index.html"), "utf8"));
  if (!pages) {
    assert.match(cfg.Bucket, /^fogchain-pilot-\d{12}-ap-south-1$/);
    assert.equal((await fetch("https://" + cfg.Bucket + ".s3.ap-south-1.amazonaws.com/site/index.html")).status, 403);
  }
  for (const path of ["/health", "/scenarios", "/sessions", "/sessions/no-owner/approve"]) {
    const method = path.startsWith("/sessions") ? "POST" : "GET";
    const result = await fetch(api + path, {method, redirect:"error"});
    assert([401,403].includes(result.status));
    await new Promise(done => setTimeout(done, 400));
  }
  for (const origin of [site, "https://invalid.example"]) {
    const response = await fetch(api + "/sessions", {method: "OPTIONS", headers: {
      Origin: origin, "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "authorization,content-type",
    }});
    const allowed = response.headers.get("access-control-allow-origin");
    if (origin === site) {
      assert(response.ok);
      assert.equal(allowed, site);
      assert.match(response.headers.get("access-control-allow-headers") || "", /authorization/i);
    } else assert(!allowed || allowed === site);
  }
  const clips = readdirSync(resolve(out, "assets")).filter(f => f.endsWith(".mp3"));
  assert.equal(clips.length, 10);
  for (const clip of clips) {
    const response = await fetch(site + "/assets/" + clip, {headers:{Range:"bytes=0-31"}});
    assert.equal(response.status, 206);
    assert.match(response.headers.get("content-type") || "", /audio\/mpeg/);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), readFileSync(resolve(out,"assets",clip)).subarray(0,32));
  }
  console.log("PASS CDN, unauthenticated denial, preflight, ten MP3 ranges");
}

// Serve the built assets through request interception. Only synthetic loopback
// SAM calls leave the test process. Never forward credentials.
async function mockLogin(page) {
  let challenge, grants = 0, reads = 0, revoked = false, mismatch = false;
  // Bound a single demo journey even if it finishes before any route tokens refill.
  const calls = {GET: 0, POST: 0};
  let active = 0, peak = 0;
  const errors = [];
  const serve = pages?.localPages(out, cfg);
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/*", async route => {
    const request = route.request(), u = new URL(request.url());
    const path = u.pathname;
    if (u.origin === site) {
      if (serve) {
        const result = await serve(new Request(u, {headers: request.headers()}));
        return route.fulfill({status: result.status, headers: Object.fromEntries(result.headers),
          body: Buffer.from(await result.arrayBuffer())});
      }
      const file = resolve(out, path === "/" ? "index.html" : path.slice(1));
      return route.fulfill({path:file});
    }
    if (u.origin === domain && path === "/oauth2/authorize") {
      assert.equal(u.searchParams.get("code_challenge_method"), "S256");
      assert.equal(u.searchParams.get("redirect_uri"), site + "/");
      challenge = u.searchParams.get("code_challenge");
      const state = mismatch ? "wrong" : u.searchParams.get("state");
      return route.fulfill({contentType:"text/html",body:'<script>location.replace(' +
        JSON.stringify(site + "/?code=dummy&state=" + state) + ')</script>'});
    }
    const headers = {"Access-Control-Allow-Origin":site};
    if (u.origin === domain && path === "/oauth2/token") {
      const params = new URLSearchParams(request.postData());
      if (++grants === 1) {
        assert.equal(params.get("grant_type"), "authorization_code");
        assert.equal(createHash("sha256").update(params.get("code_verifier")).digest("base64url"), challenge);
      } else {
        assert.equal(params.get("grant_type"), "refresh_token");
        assert.equal(params.get("refresh_token"), "test-refresh");
      }
      const claims = {iss: issuer, client_id:client, sub:"operator-a", scope:"openid fogchain/operator",
        token_use:"access", exp:Date.now()/1000 + (grants === 1 ? 45 : 600)};
      const access_token = "test." + Buffer.from(JSON.stringify(claims)).toString("base64url") + ".mock";
      return route.fulfill({headers,json: {access_token,...(grants === 1 && {refresh_token:"test-refresh"})}});
    }
    if (u.origin === api && ["/health", "/scenarios", "/sessions"].includes("/" + path.split("/")[1])) {
      assert.match(request.headers().authorization, /^Bearer test\./);
      reads++;
      calls[request.method()]++;
      peak = Math.max(peak, ++active);
      try {
        const response = await fetch("http://127.0.0.1:3000" + path, {
          method: request.method(), redirect: "error", body: request.postData(),
          headers: {"Content-Type":"application/json"},
        });
        return route.fulfill({status: response.status, headers, json:await response.json()});
      } finally { active--; }
    }
    if (u.origin === domain && path === "/oauth2/revoke") {
      revoked = true;
      return route.fulfill({headers,body:""});
    }
    if (u.origin === domain && path === "/logout") return route.fulfill({body:"Done"});
    errors.push("Unexpected request " + path);
    return route.abort();
  });
  await page.goto(site);
  if (pages) {
    const clips = readdirSync(resolve(out, "assets")).filter(k => k.endsWith(".mp3"));
    const decoded = await page.evaluate(async names => {
      const ctx = new AudioContext();
      try {
        for (const name of names) {
          const response = await fetch("/assets/" + name);
          const pcm = await ctx.decodeAudioData(await response.arrayBuffer());
          if (!pcm.duration || !pcm.getChannelData(0).some(sample => Math.abs(sample) > 0.015)) return false;
        }
        return true;
      } finally { await ctx.close(); }
    }, clips);
    assert(decoded && clips.length === 10);
    console.log("PASS Chrome decoded ten non-silent recordings through the local Pages adapter");
  }
  assert.equal(reads, 0);
  await page.getByText(/Operator sign-in/).click();
  await page.locator(".connection-chip--online").waitFor();
  assert.equal(grants, 2);
  assert.equal(await page.locator("#api-token,#api-url").count(), 0);
  assert.equal(page.url(), site + "/");
  assert.equal(await page.evaluate(() => JSON.stringify([sessionStorage,localStorage]).includes("test-refresh")), false);
  await exercisePlan(page);
  await page.getByText("Sign out").click();
  await page.waitForURL(domain + "/logout**");
  assert(revoked);
  mismatch = true;
  await page.goto(site);
  await page.getByText(/Operator sign-in/).click();
  await page.getByRole("alert").waitFor();
  assert.equal(grants,2);
  assert.deepEqual(errors,[]);
  console.log("Local SAM requests during one pilot mission", calls, "peak in flight", peak);
  assert(calls.GET <= 10 && calls.POST <= 4 && peak <= 2, "Review shared pilot capacity");
  console.log("PASS PKCE, refresh, endpoint lock, logout, state mismatch and failure isolation");
}

// Opt-in after approval. Human sign-in and explicit human confirmation stay manual.
async function mission(page) {
  const timeout = 240000;
  await page.goto(site);
  console.log("Use the invitation to sign in in Chrome.");
  await page.locator(".connection-chip--online").waitFor({timeout});
  assert.equal(await page.locator("#api-token,#api-url").count(), 0);
  await exercisePlan(page);
  await page.getByText("Sign out").click();
  await page.getByText(/Operator sign-in/).waitFor();
  console.log("PASS authenticated canonical journey and operator receipt");
}

async function exercisePlan(page) {
  await page.locator("#scenario-choice").selectOption("CANONICAL-30");
  await page.locator(".mission-card form").first().getByRole("button").click();
  await page.locator(".compare-button").click();
  await page.locator("input[name=recovery-alternative][value=cp_sat]").check();
  const solve = page.waitForResponse(r => r.url().endsWith("/solve") && r.request().method() === "POST");
  await page.locator(".decision-actions button").click();
  const {plan} = await (await solve).json();
  const m = plan.metrics;
  assert.equal(plan.checked, true);
  assert.deepEqual([m.shipment_count,m.on_time_count,m.late_count,m.unassigned_count,m.cash_cost_rupees,m.budget_rupees],
                   [30,25,5,0,1800,3000]);
  await page.locator(".approve-button").click();
  const approval = page.waitForResponse(r => r.url().endsWith("/approve") && r.request().method() === "POST", {timeout: 240000});
  if (local) await page.getByRole("button", {name:"Confirm approval"}).click();
  else console.log("Review the synthetic plan. Click Confirm approval only if you approve.");
  const response = await approval;
  const receipt = await response.json();
  assert(receipt.approved && receipt.human_approval_only && receipt.plan_id === plan.plan_id);
  await page.locator(".receipt").waitFor();
  await page.getByRole("button", {name:"Christmas",exact:true}).click();
  await page.locator(".celebration-panel").waitFor();
  await page.getByRole("button", {name:"Operations",exact:true}).click();
  await page.locator(".receipt").waitFor();
  console.log("PASS canonical 30/25/5/0/1800/3000, approval and shared state across both modes");
}

if (!local) await checkEdge();
if (mode !== "--verify") {
  const browser = await chromium.launch({channel:"chrome",headless:local});
  try {
    const page = await browser.newPage({serviceWorkers: "block"});
    page.setDefaultTimeout(30000);
    if (local) await mockLogin(page);
    else await mission(page);
  } finally { await browser.close(); }
}
