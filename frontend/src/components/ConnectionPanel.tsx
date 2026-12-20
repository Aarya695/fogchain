import { hosted } from "../cognito";
import type { Props } from "./UI";
import { SessionRecord } from "./SessionRecord";
import { messages } from "../messages";
import type { Label } from "../locale";
export function Notice({ controller: c }: Props) {
  const {
    failure: f,
    ui: { t },
  } = c;
  if (!f)
    return c.notice.startsWith("Recovered") ? (
      <p role="status">{t("recovered")}</p>
    ) : c.notice.startsWith("A historical") ? (
      <p role="status">{t("historical")}</p>
    ) : null;
  const key: Label = Object.hasOwn(messages, f.code)
    ? (f.code as Label)
    : f.status === 401
      ? "unauthorized"
      : [404, 410].includes(f.status)
        ? "missing"
        : f.status === 0 || f.status >= 500
          ? "retry"
          : "unverified";
  return (
    <section id="problem" tabIndex={-1} role="alert" className="warn">
      <strong>{t("error")}</strong>
      <p>{t(key)}</p>
      <details>
        <summary>{t("technical")}</summary>
        {f.code} · {f.status} · {f.message}
      </details>
      <div className="buttons">
        {(!c.apiOnline || f.status === 0) && (
          <button onClick={c.reconnect} disabled={!!c.busy}>
            {t("connect")}
          </button>
        )}
        <button onClick={() => c.setFailure(null)}>{t("dismiss")}</button>
      </div>
    </section>
  );
}
export function ConnectionPanel({ controller: c }: Props) {
  const { t } = c.ui;
  return (
    <details className="technical sheet" id="technical">
      <summary>
        {t("details")} · {t("engineering")}
      </summary>
      <SessionRecord controller={c} />
      {!hosted && <>
      <h3>{t("settings")}</h3>
      <form onSubmit={c.applyConnection} noValidate>
        <label>
          API URL
          <input
            id="api-url"
            type="url"
            value={c.apiUrlDraft}
            disabled={!!c.busy}
            onChange={(e) => {
              c.setApiUrlDraft(e.target.value);
              c.setTokenDraft("");
            }}
          />
        </label>
        <label>
          {t("token")}
          <input
            id="api-token"
            type="password"
            autoComplete="off"
            value={c.tokenDraft}
            disabled={!!c.busy}
            onChange={(e) => c.setTokenDraft(e.target.value)}
          />
        </label>
        <small>{t("privacy")}</small>
        <button disabled={!!c.busy}>{t("connect")}</button>
      </form>
      </>}
    </details>
  );
}
