import { useState, useEffect } from "react";
import { authorizationUrl, completeLogin, hosted, clearLogin } from "./cognito";
import App from "./App";

// One exchange per page load, including React StrictMode effect replays.
let callback: Promise<boolean> | undefined;
export function OperatorGate() {
  const [status, set] = useState(hosted ? "checking" : "ready");
  useEffect(() => {
    if (!hosted) return;
    let mounted = true;
    const reset = () => set("login");
    const restore = (event: PageTransitionEvent) => { if (event.persisted) clearLogin(); };
    window.addEventListener("fogchain:logout", reset);
    window.addEventListener("pageshow", restore);
    callback ??= completeLogin();
    callback.then(ok => { if (mounted) set(ok ? "ready" : "login"); },
                  () => { if (mounted) set("error"); });
    return () => {
      mounted = false;
      window.removeEventListener("fogchain:logout", reset);
      window.removeEventListener("pageshow", restore);
    };
  }, []);
  if (status === "ready") return <App />;
  return <main className="sheet">
    <h1>FogChain</h1>
    {status === "error" && <p role="alert">Sign-in failed. Check your invitation or deployment settings.</p>}
    {status === "checking" ? <p role="status">Checking access…</p> :
      <button onClick={() => { set("checking"); void authorizationUrl()
        .then(url => location.assign(url)).catch(() => set("error")); }}>
        Operator sign-in · <span lang="hi">साइन इन करें</span>
      </button>}
  </main>;
}
