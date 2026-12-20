import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import audio from "./pages-audio.mjs";
import { headers, settings, siteOrigin } from "./pages.mjs";

const cfg = {SiteOrigin:siteOrigin, ClientId:"sample", ApiUrl:"https://sample.execute-api.ap-south-1.amazonaws.com",
  AuthOrigin:"https://fogchain-873310977128.auth.ap-south-1.amazoncognito.com",
  Issuer:"https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_pilot"};

test("only the exact production origin and allowlisted fields are accepted", () => {
  settings(cfg,false);
  for (const change of [{SiteOrigin:siteOrigin+"/"},{SiteOrigin:"https://preview.fogchain.pages.dev"},
    {SiteOrigin:"http://fogchain.pages.dev"},{ApiUrl:cfg.ApiUrl+".invalid"},{AuthOrigin:"https://other.example"},
    {ClientSecret:"unexpected"},{Bucket:"unexpected"},{ClientId:"localtest"}]) {
    assert.throws(() => settings({...cfg,...change},false));
  }
  const csp = headers(cfg)["Content-Security-Policy"];
  assert(csp.includes("script-src 'self';") && csp.includes("frame-ancestors 'none'"));
  assert(csp.includes("connect-src 'self' " + cfg.ApiUrl + " " + cfg.AuthOrigin) && !csp.includes("*"));
});

const path = "/assets/hi-welcome-hash.mp3";
const request = (headers,method="GET") => new Request(siteOrigin + path + "?ignored=1", {headers,method});
test("all recordings serve the correct first, open, suffix and HEAD responses", async () => {
  const names = readdirSync("src/world/reactions").filter(n => n.endsWith(".mp3"));
  assert.equal(names.length,10);
  for (const name of names) {
    const bytes = readFileSync("src/world/reactions/"+name);
    const env = {ASSETS:{fetch: async req => {
      assert.equal(req.url,siteOrigin+path);
      assert.equal([...req.headers].length,0);
      return new Response(bytes,{headers:{"content-type":"audio/mpeg"}});
    }}};
    for (const [range,start,end] of [["bytes=0-31",0,32],["bytes=3-",3,bytes.length],
      ["bytes=-6",bytes.length-6,bytes.length],["bytes=1-999999",1,bytes.length]]) {
      const r = await audio.fetch(request({Range:range, Authorization:"test-only"}),env);
      assert.equal(r.status,206);
      assert.equal(r.headers.get("content-range"),"bytes "+start+"-"+(end-1)+"/"+bytes.length);
      assert.equal(r.headers.get("accept-ranges"),"bytes");
      assert.equal(r.headers.get("content-length"),String(end-start));
      assert.equal(r.headers.get("content-type"),"audio/mpeg");
      assert.deepEqual(Buffer.from(await r.arrayBuffer()),bytes.subarray(start,end));
    }
    const head = await audio.fetch(request({},"HEAD"),env);
    assert.equal(head.status,200);
    assert.equal(head.body,null);
    assert.equal(head.headers.get("content-length"),String(bytes.length));
    for (const bad of ["bytes=5-1","bytes=-0","bytes=-","bytes=999999-","bytes=0-1,3-4"]) {
      const invalid = await audio.fetch(request({Range:bad}),env);
      assert.equal(invalid.status,416);
      assert.equal(invalid.headers.get("content-range"),"bytes */"+bytes.length);
    }
  }
});
test("no HTML fallback as audio or mutation requests", async () => {
  const env = {ASSETS:{fetch:async () => new Response("<html>", {headers:{"content-type":"text/html"}})}};
  assert.equal((await audio.fetch(request({}),env)).status,404);
  assert.equal((await audio.fetch(request({},"POST"),env)).status,405);
});
