import { SessionRecord } from "./SessionRecord";
import { motion } from "motion/react";
import { AnimatePresence } from "motion/react";
import type { FogChainController } from "../useFogChain";

export function ConnectionPanel({
  controller,
}: {
  controller: FogChainController;
}) {
  const {
    reduceMotion,
    apiBaseUrl,
    apiUrlDraft,
    setApiUrlDraft,
    tokenDraft,
    setTokenDraft,
    connection,
    session,
    busy,
    failure,
    setFailure,
    notice,
    setNotice,
    applyConnection,
    startNewMission,
  } = controller;
  return (
    <>
      <details className="technical" id="technical">
        <summary>Session details &amp; API settings</summary>
        <SessionRecord controller={controller} />
        <section
          className="connection-bar"
          aria-label="API connection settings"
        >
          <div className="connection-bar-title">
            <span className={`status-dot status-dot--${connection}`} />
            <div>
              <strong>API connection</strong>
              <span>
                {connection === "online"
                  ? apiBaseUrl
                  : connection === "needs-auth"
                    ? "A deployed identity provider requires a bearer JWT."
                    : "Local SAM is development-only and does not enforce JWT auth."}
              </span>
            </div>
          </div>
          <details className="connection-details">
            <summary>Connection settings</summary>
            <form onSubmit={applyConnection} className="connection-form">
              <label className="field-label" htmlFor="api-url">
                API base URL
                <input
                  id="api-url"
                  type="url"
                  value={apiUrlDraft}
                  disabled={busy !== null}
                  onChange={(event) => {
                    setApiUrlDraft(event.target.value);
                    setTokenDraft("");
                  }}
                  placeholder="http://127.0.0.1:3000"
                  required
                />
              </label>
              <label className="field-label" htmlFor="api-token">
                Operator bearer JWT · optional for local SAM
                <input
                  id="api-token"
                  type="password"
                  value={tokenDraft}
                  disabled={busy !== null}
                  onChange={(event) => setTokenDraft(event.target.value)}
                  autoComplete="off"
                  placeholder="Never persisted"
                />
              </label>
              <p className="fine-print">
                Token is held only in this page's memory. It is not written to
                browser storage or logs. Never enter a client secret.
              </p>
              <button
                className="secondary-button"
                type="submit"
                disabled={busy !== null}
              >
                {busy === "connecting" ? "Checking…" : "Connect"}
              </button>
            </form>
          </details>
          {session && (
            <button
              className="quiet-button new-mission-button"
              type="button"
              onClick={startNewMission}
              disabled={busy !== null}
            >
              End session view
            </button>
          )}
        </section>
      </details>
      <AnimatePresence initial={false}>
        {failure && (
          <motion.section
            className="error-banner"
            role="alert"
            aria-live="assertive"
            initial={reduceMotion ? false : { opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
          >
            <span className="error-mark" aria-hidden="true">
              !
            </span>
            <div>
              <strong>{failure.title}</strong>
              <p>{failure.message}</p>
              <small>
                {failure.code}
                {failure.status ? ` · HTTP ${failure.status}` : ""}
              </small>
            </div>
            <button
              type="button"
              className="quiet-button"
              onClick={() => setFailure(null)}
              aria-label="Dismiss error"
            >
              Dismiss
            </button>
          </motion.section>
        )}
      </AnimatePresence>
      {notice && (
        <p className="notice-line" role="status">
          <span className="status-dot" />
          {notice}
          <button
            className="quiet-button"
            type="button"
            onClick={() => setNotice("")}
            aria-label="Dismiss status message"
          >
            ×
          </button>
        </p>
      )}
    </>
  );
}
