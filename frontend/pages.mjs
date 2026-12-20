// Run from frontend/. Pages packaging has no deploy or credential path.
import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { extname, resolve } from "node:path";
import { build } from "vite";
import worker from "./pages-audio.mjs";

export const siteOrigin = "https://fogchain.pages.dev";
export const mime = {".html":"text/html", ".mp3":"audio/mpeg", ".webp":"image/webp",
  ".css":"text/css", ".js":"text/javascript", ".svg":"image/svg+xml"};
const text = (dir, key) => readFileSync(resolve(dir, key), "utf8");
const hash = data => createHash("sha256").update(data).digest("hex");
const files = (dir, prefix = "") => readdirSync(resolve(dir, prefix)).flatMap(name => {
  const key = prefix + name;
  const info = lstatSync(resolve(dir, key));
  assert(!info.isSymbolicLink(), "No symlinks in release");
  if (info.isDirectory()) return files(dir, key + "/");
  assert(info.isFile());
  return [key];
});

export function settings(cfg, local) {
  assert.equal(cfg.SiteOrigin, siteOrigin);
  assert.equal(cfg.AuthOrigin, "https://fogchain-" + (local ? "test" : "873310977128") + ".auth.ap-south-1.amazoncognito.com");
  assert.match(cfg.ApiUrl, /^https:\/\/[a-z0-9]+\.execute-api\.ap-south-1\.amazonaws\.com$/);
  assert.match(cfg.Issuer, /^https:\/\/cognito-idp\.ap-south-1\.amazonaws\.com\/ap-south-1_[a-zA-Z0-9]+$/);
  assert.match(cfg.ClientId, /^[a-zA-Z0-9]{1,128}$/);
  assert.deepEqual(Object.keys(cfg).sort(), ["ApiUrl","AuthOrigin","ClientId","Issuer","SiteOrigin"]);
  if (!local) assert(![cfg.ApiUrl.includes("pilottest."), cfg.ClientId === "localtest", cfg.Issuer.endsWith("_mock")].some(Boolean));
}

export function headers(cfg) {
  return {
    "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
      "img-src 'self' data:; media-src 'self'; object-src 'none'; frame-ancestors 'none'; " +
      "base-uri 'none'; form-action 'self'; connect-src 'self' " + cfg.ApiUrl + " " + cfg.AuthOrigin,
    "X-Content-Type-Options": "nosniff",
    "Strict-Transport-Security": "max-age=31536000",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  };
}

function controls(cfg, paths) {
  const clips = paths.filter(k => k.endsWith(".mp3")).sort().map(k => "/" + k);
  assert.equal(clips.length, 10);
  assert(clips.every(k => k.length < 100));
  // No root 404.html. Pages uses its native SPA fallback, including /?code=... .
  return {
    "_routes.json": JSON.stringify({version: 1, include: clips, exclude: []}) + "\n",
    "_worker.js": text(".", "pages-audio.mjs"),
    "_headers": ["/*", ...Object.entries(headers(cfg)).map(([k,v]) => "  " + k + ": " + v),
      "  ! Access-Control-Allow-Origin", "  Cache-Control: no-cache, must-revalidate", ""].join("\n"),
  };
}

export function audit(dir, cfg, local) {
  settings(cfg, local);
  assert(!lstatSync(dir).isSymbolicLink());
  const list = files(dir);
  const expected = controls(cfg, list);
  const data = list.filter(k => !Object.hasOwn(expected, k));
  assert(list.length <= 1000);
  assert.equal(data.length, 23);
  let bytes = 0;
  for (const key of list) {
    const buf = readFileSync(resolve(dir, key));
    assert(buf.length && buf.length <= 25 * 1024 * 1024, "Asset size limit: " + key);
    bytes += buf.length;
    if (Object.hasOwn(expected, key)) assert.equal(buf.toString(), expected[key]);
    else assert.match(key, /^(?:index\.html|(?:favicon|fogchain-mark|icons)\.svg|winter\/[a-z]+\.webp|assets\/(?:index|ChristmasWorld)-[\w-]+\.(?:css|js)|assets\/[\w-]+\.mp3)$/);
    assert(!/(?:AKIA|ASIA)[A-Z0-9]{16}|-----BEGIN [\w ]*PRIVATE KEY-----|(?:aws_secret_access_key|aws_session_token|client_secret|github_pat_|ghp_[a-z0-9]{30,})|eyJ[\w-]{12,}\.eyJ[\w-]{12,}\.[\w-]{15,}|sourceMappingURL=|(?:\/mnt\/c\/Users\/|[A-Z]:\\+Users\\+)/i.test(buf.toString("latin1")), "Potential secret or development artifact: " + key);
  }
  for (const name of ["index", "ChristmasWorld"]) for (const ext of [".css",".js"]) {
    assert.equal(data.filter(k => k.startsWith("assets/" + name + "-") && k.endsWith(ext)).length, 1);
  }
  for (const [ext, source, n] of [[".mp3","src/world/reactions",10],[".webp","public/winter",5],[".svg","public",3]]) {
    const originals = readdirSync(source).filter(k => k.endsWith(ext));
    assert.equal(originals.length, n);
    const output = data.filter(k => k.endsWith(ext));
    assert.deepEqual(output.map(k => hash(readFileSync(resolve(dir,k)))).sort(),
      originals.map(k => hash(readFileSync(resolve(source,k)))).sort());
    for (const key of output) {
      const stem = key.split("/").pop();
      const original = originals.find(k => ext === ".mp3" ? stem.startsWith(k.slice(0,-4) + "-") : k === stem);
      assert(original && hash(readFileSync(resolve(dir,key))) === hash(readFileSync(resolve(source,original))));
    }
  }
  assert(data.includes("index.html") && !text(dir,"index.html").includes("/src/"));
  const scripts = data.filter(k => k.endsWith(".js")).map(k => text(dir,k)).join("\n");
  for (const value of Object.values(cfg)) assert(scripts.includes(value), "Missing expected public configuration");
  if (!local) assert(!/fogchain-test\.auth|pilottest\.execute-api|ap-south-1_mock/.test(scripts), "Fixture build");
  return {data, bytes};
}

export async function packagePages(cfg, local, out) {
  settings(cfg, local);
  const root = resolve("../.local");
  mkdirSync(root,{recursive:true});
  assert(!existsSync(out), "Choose a clean output folder. Archive the previous upload folder first.");
  const dir = mkdtempSync(resolve(root, "pages-staging-"));
  // Never load local env files, inherit arbitrary VITE_ values or copy the workspace.
  for (const k of Object.keys(process.env)) if (k.startsWith("VITE_")) delete process.env[k];
  Object.assign(process.env, {VITE_FOGCHAIN_SITE_ORIGIN: cfg.SiteOrigin, VITE_FOGCHAIN_CLIENT_ID: cfg.ClientId,
    VITE_FOGCHAIN_ISSUER: cfg.Issuer, VITE_FOGCHAIN_API_BASE_URL: cfg.ApiUrl, VITE_FOGCHAIN_AUTH_ORIGIN: cfg.AuthOrigin});
  await build({envDir:false, logLevel:"error", build:{outDir:dir, emptyOutDir:false, sourcemap:false, copyPublicDir:false}});
  for (const key of files("public")) {
    assert.match(key, /^(?:(?:favicon|fogchain-mark|icons)\.svg|winter\/[a-z]+\.webp)$/);
    if (key.startsWith("winter/")) mkdirSync(resolve(dir,"winter"),{recursive:true});
    writeFileSync(resolve(dir,key),readFileSync(resolve("public",key)),{flag:"wx"});
  }
  for (const [k,v] of Object.entries(controls(cfg,files(dir)))) writeFileSync(resolve(dir,k),v,{flag:"wx"});
  const result = audit(dir,cfg,local);
  renameSync(dir,out);
  console.log(local ? "Local fixture only" : "Validated for manual Pages upload", out, result.bytes, "bytes");
}

// Offline emulator for the static response contract and the actual audio module.
export function localPages(dir, cfg) {
  const routes = JSON.parse(text(dir, "_routes.json")).include;
  const content = new Set(files(dir).filter(k => !k.startsWith("_")));
  const staticAsset = async request => {
    const path = new URL(request.url).pathname.slice(1);
    const key = content.has(path) ? path : "index.html";
    return new Response(readFileSync(resolve(dir,key)), {headers: {...headers(cfg), "Content-Type":mime[extname(key)]}});
  };
  return request => routes.includes(new URL(request.url).pathname)
    ? worker.fetch(request, {ASSETS: {fetch: staticAsset}}) : staticAsset(request);
}

export async function verifyPages(dir, cfg, local) {
  const {data} = audit(dir,cfg,local);
  const serve = local ? localPages(dir,cfg) : request => fetch(request, {redirect:"error"});
  for (const key of [...data, "driver"]) {
    const path = key === "index.html" ? "/" : "/" + key;
    const res = await serve(new Request(siteOrigin + path));
    const file = key === "driver" ? "index.html" : key;
    assert.equal(res.status,200);
    const type = res.headers.get("content-type")?.split(";")[0];
    assert(type === mime[extname(file)] || (file.endsWith(".js") && type === "application/javascript"), "Wrong MIME " + file);
    assert.equal(hash(Buffer.from(await res.arrayBuffer())),hash(readFileSync(resolve(dir,file))),file);
    if (file.endsWith(".html")) {
      for (const [k,v] of Object.entries(headers(cfg))) assert.equal(res.headers.get(k),v,k);
    }
    if (key.endsWith(".mp3")) {
      const bytes = readFileSync(resolve(dir,key));
      const partial = await serve(new Request(siteOrigin+path,{headers:{Range:"bytes=0-31"}}));
      assert.equal(partial.status,206);
      assert.equal(partial.headers.get("content-range"),"bytes 0-31/"+bytes.length);
      assert.deepEqual(Buffer.from(await partial.arrayBuffer()),bytes.subarray(0,32));
    }
  }
  console.log("PASS Pages headers, SPA fallback, asset hashes, MIME and ten MP3 ranges");
}
