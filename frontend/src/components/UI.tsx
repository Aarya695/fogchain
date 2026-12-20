import { hosted, signOut } from "../cognito";
import type { FogChainController } from "../useFogChain";
export type Props = { controller: FogChainController };
const symbols = {
  truck: (
    <>
      <path d="M2 17V5h13v12M15 9h4l3 4v4h-2m-4 0H8m-4 0H2" />
      <circle cx="6" cy="17" r="2" />
      <circle cx="18" cy="17" r="2" />
    </>
  ),
  box: (
    <path d="m12 2 10 5v10l-10 5-10-5V7zm0 20V12L2 7m10 5 10-5m-5 2.5L7 4.5" />
  ),
  depot: <path d="M2 21V8l10-6 10 6v13h-4V10H6v11zm4-7h12M6 18h12" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 6v6l4 3" />
    </>
  ),
  arrow: <path d="M3 12h18m-7-7 7 7-7 7" />,
  check: <path d="m4 12 5 5L20 6" />,
  brand: (
    <path d="M2 7 12 1.5 22 7v10l-10 5.5L2 17zm10-2v14m-6-10 12 6m-12 0 12-6" />
  ),
};
export function Icon({ name }: { name: keyof typeof symbols }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      width="22"
      height="22"
    >
      {symbols[name]}
    </svg>
  );
}
export function Language({ controller: c }: Props) {
  return (
    <label className="language">
      <span className="reader">{c.ui.t("language")}</span>
      <select
        aria-label={c.ui.t("language")}
        value={c.language}
        onChange={(e) => c.setLanguage(e.target.value === "hi" ? "hi" : "en")}
      >
        <option lang="en" value="en">
          English
        </option>
        <option lang="hi" value="hi">
          हिन्दी
        </option>
      </select>
    </label>
  );
}
export function Header({ controller: c }: Props) {
  const { t } = c.ui;
  return (
    <header className="mast">
      <a href="#top" className="brand">
        <Icon name="brand" />
        FogChain
      </a>
      <nav className="switch" aria-label={t("mode")}>
        {(["operations", "christmas"] as const).map((x) => (
          <button
            key={x}
            aria-pressed={c.mode === x}
            onClick={() => c.setMode(x)}
          >
            {t(x)}
          </button>
        ))}
      </nav>
      <div className="tools">
        <span className={"connection-chip connection-chip--" + c.connection}>
          {t(c.connection)}
        </span>
        <Language controller={c} />
        {hosted && <button onClick={() => void signOut()}>{c.language === "hi" ? "साइन आउट" : "Sign out"}</button>}
      </div>
    </header>
  );
}
export function jump(id: string) {
  const node = document.getElementById(id);
  node?.focus({ preventScroll: true });
  node?.scrollIntoView({ block: "start", behavior: "instant" });
}
export function Progress({ controller: c }: Props) {
  const { t } = c.ui;
  return (
    <nav className="steps" aria-label={t("progress")}>
      <a href="#top">{t("overview")}</a>
      <a href="#adjust">{t("plan")}</a>
      {c.comparison && <a href="#impact">{t("compare")}</a>}
      {c.activePlan && (
        <a href="#review">{t(c.activePlanApproved ? "approved" : "inspect")}</a>
      )}
      <a
        href="#technical"
        onClick={() =>
          document.getElementById("technical")?.setAttribute("open", "")
        }
      >
        {t("details")}
      </a>
    </nav>
  );
}
