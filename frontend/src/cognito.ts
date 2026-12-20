// The token endpoint is pinned to the stack. API Gateway verifies the signature
// and scopes. Client checks below only prevent mixing identities during refresh.
const env = import.meta.env;
const domain = env.VITE_FOGCHAIN_AUTH_ORIGIN || "";
const client = env.VITE_FOGCHAIN_CLIENT_ID || "";
const issuer = env.VITE_FOGCHAIN_ISSUER || "";
const site = env.VITE_FOGCHAIN_SITE_ORIGIN || "";
const api = env.VITE_FOGCHAIN_API_BASE_URL || "";
const local = ["127.0.0.1", "localhost", "[::1]"].includes(location.hostname);
export const hosted = !local || !!(domain || client || site || issuer);
const key = "fogchain.pkce";
const redirect = site + "/";
const scope = "fogchain/operator";

function checkSettings() {
  if (location.origin !== site ||
      !/^https:\/\/[a-z0-9-]+\.auth\.ap-south-1\.amazoncognito\.com$/.test(domain) ||
      !/^https:\/\/[a-z0-9]+\.execute-api\.ap-south-1\.amazonaws\.com$/.test(api) ||
      !/^https:\/\/cognito-idp\.ap-south-1\.amazonaws\.com\/ap-south-1_\w+$/.test(issuer) ||
      !/^[a-zA-Z0-9]{1,128}$/.test(client)) throw Error("Invalid pilot settings");
}

function base64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
const random = () => base64url(crypto.getRandomValues(new Uint8Array(32)));

export async function authorizationUrl() {
  checkSettings();
  const state = random(), verifier = random();
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  sessionStorage.setItem(key, JSON.stringify({state, verifier, time: Date.now()}));
  return domain + "/oauth2/authorize?" + new URLSearchParams({
    client_id: client, redirect_uri: redirect, response_type: "code", scope: "openid " + scope,
    state, code_challenge: base64url(new Uint8Array(digest)), code_challenge_method: "S256",
  });
}

type Credentials = { subject: string; access: string; refresh: string; expires: number };
let current: Credentials | undefined;
let refresh: Promise<void> | undefined;
let generation = 0;

export function clearLogin() {
  generation++;
  current = undefined;
  refresh = undefined;
  window.dispatchEvent(new Event("fogchain:logout"));
}

async function exchange(params: Record<string,string>) {
  const attempt = generation;
  const response = await fetch(domain + "/oauth2/token", {
    method: "POST", body: new URLSearchParams({client_id: client, ...params}),
    redirect: "error", cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw Error("Sign-in expired");
  const data = await response.json();
  const [,part] = data.access_token.split(".");
  const claims = JSON.parse(atob(part.replaceAll("-", "+").replaceAll("_", "/")));
  const token = data.refresh_token ?? current?.refresh;
  if (attempt !== generation || typeof token !== "string" || !token ||
      !Number.isFinite(claims.exp) || claims.exp * 1000 <= Date.now() ||
      claims.token_use !== "access" || claims.iss !== issuer || claims.client_id !== client ||
      !claims.scope?.split(" ").includes(scope) || typeof claims.sub !== "string" || !claims.sub ||
      (current && claims.sub !== current.subject)) throw Error("Invalid session");
  current = { subject: claims.sub, access: data.access_token, refresh: token, expires: claims.exp * 1000 };
}

export async function completeLogin() {
  checkSettings();
  const query = new URLSearchParams(location.search);
  if (!query.has("code") && !query.has("error")) return false;
  history.replaceState(null, "", "/");
  const pending = sessionStorage.getItem(key);
  sessionStorage.removeItem(key);
  const request = JSON.parse(pending || "null");
  const code = query.get("code");
  if (!code || query.has("error") || !request?.state || request.state !== query.get("state") ||
      !Number.isFinite(request.time) || Date.now() - request.time > 600000 ||
      !request.verifier) throw Error("Expired sign-in");
  await exchange({grant_type: "authorization_code", code, redirect_uri: redirect, code_verifier: request.verifier});
  return true;
}

export async function accessToken(base: string) {
  checkSettings();
  if (base !== api || !current) throw Error("No authenticated endpoint");
  if (current.expires - Date.now() < 60000) {
    refresh ??= exchange({grant_type: "refresh_token", refresh_token: current.refresh})
      .catch(error => { clearLogin(); throw error; })
      .finally(() => { refresh = undefined; });
    await refresh;
  }
  if (!current) throw Error("Signed out");
  return current.access;
}

export async function signOut() {
  const token = current?.refresh;
  clearLogin();
  sessionStorage.removeItem(key);
  if (token) {
    try {
      await fetch(domain + "/oauth2/revoke", {
        method: "POST", body: new URLSearchParams({client_id: client, token}),
        credentials: "omit", redirect: "error", signal: AbortSignal.timeout(3000),
      });
    } catch { /* End the managed browser session even when revocation is offline. */ }
  }
  location.replace(domain + "/logout?" + new URLSearchParams({client_id: client, logout_uri: redirect}));
}
