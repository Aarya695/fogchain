import { lazy, Suspense, useEffect, useRef } from "react";
import { useFogChain } from "./useFogChain";
import { Header, Progress, jump } from "./components/UI";
import { OperationsOverview, Network } from "./components/OperationsOverview";
import { OpeningPanel } from "./components/OpeningPanel";
import { ConnectionPanel, Notice } from "./components/ConnectionPanel";
import { Recovery } from "./components/Recovery";
import { ComparisonSection } from "./components/ComparisonSection";
import { PlanReview, Driver } from "./components/PlanReview";
import { Insights } from "./components/Insights";
import { ApprovalDialog } from "./components/ApprovalDialog";
const ChristmasWorld = lazy(() => import("./components/ChristmasWorld"));
export default function App() {
  const c = useFogChain(),
    {
      session,
      winter,
      scene,
      ui: { t },
    } = c;

  const prior = useRef(scene.stage);
  useEffect(() => {
    const was = prior.current;
    prior.current = scene.stage;
    if (c.driverVisible) {
      window.scrollTo(0, 0);
      return;
    }
    if (winter) return;
    if (c.busy && scene.stage !== "PLANNING") return;
    if (scene.stage === "ERROR") jump("problem");
    else if (was === "PLANNING" && scene.stage !== "PLANNING")
      jump(scene.stage === "COMPARISON" ? "impact" : "review");
    else if (
      (was !== scene.stage && scene.stage === "WELCOME") ||
      (was === "WELCOME" && scene.stage === "DISRUPTION")
    )
      window.scrollTo(0, 0);
  }, [scene.stage, c.driverVisible, c.busy, winter]);
  if (c.driverVisible) return <Driver controller={c} />;
  return (
    <div
      lang={c.language}
      className={
        "app-shell " +
        (winter ? "winter" : "operations") +
        (c.reduceMotion ? " app-shell--reduced-motion" : "")
      }
      data-stage={scene.stage}
    >
      <Header controller={c} />
      {winter ? (
        <Suspense fallback={<p>{t("loading")}</p>}>
          <ChristmasWorld controller={c} />
        </Suspense>
      ) : (
        <>
          <main
            id="top"
            tabIndex={-1}
            className={session ? "working" : "setup"}
          >
            {session && <Progress controller={c} />}
            <Notice controller={c} />

            {!session ? (
              <div className="setup-grid">
                <OperationsOverview controller={c} />
                <OpeningPanel controller={c} />
              </div>
            ) : (
              <>
                <OperationsOverview controller={c} />
                <div className={"desk" + (c.recovery.plan ? " has-plan" : "")}>
                  <section className="sheet route">
                    <span className="kicker">{t("diagram")}</span>
                    <Network controller={c} />
                  </section>
                  <OpeningPanel controller={c} />
                </div>

                {scene.stage === "PLANNING" && (
                  <div role="status" className="loading">
                    {t(
                      c.busy === "comparing"
                        ? "planning"
                        : c.busy === "approving"
                          ? "recording"
                          : "saving",
                    )}
                  </div>
                )}
                <div id="impact" tabIndex={-1}>
                  <Recovery controller={c} />
                  {c.comparisonIsCurrent && (
                    <ComparisonSection controller={c} />
                  )}
                  <PlanReview controller={c} />
                  {!c.comparisonIsCurrent && (
                    <ComparisonSection controller={c} />
                  )}
                </div>
                <Insights controller={c} />
              </>
            )}
            <ConnectionPanel controller={c} />
            {session && !c.approvalReceipt && (
              <button disabled={!!c.busy} onClick={c.startNewMission}>
                {t("new")}
              </button>
            )}
          </main>

          <footer>
            {t("demo")} · {t("boundary")}
          </footer>
        </>
      )}
      <ApprovalDialog controller={c} />
    </div>
  );
}
