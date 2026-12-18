import { useEffect, useRef } from "react";
import { Counts } from "./Recovery";
import { Instructions } from "./PlanTimeline";
import type { Props } from "./UI";
export function ApprovalDialog({ controller: c }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const n = ref.current;
    if (!n || !c.approvalDialogOpen) return;
    n.showModal();
    return () => n.close();
  }, [c.approvalDialogOpen]);
  const { t } = c.ui,
    p = c.activePlan;
  if (!p || !c.approvalDialogOpen) return null;
  return (
    <dialog
      className="sheet"
      ref={ref}
      aria-labelledby="approval-heading"
      onCancel={(e) => {
        e.preventDefault();
        if (!c.busy) c.setApprovalDialogOpen(false);
      }}
    >
      <span className="kicker">{t("approval")}</span>
      <h2 id="approval-heading">{t("sure")}</h2>
      <p>{t("boundary")}</p>
      <strong>
        {t("cost")} · {c.ui.money(p.metrics.cash_cost_rupees)}
      </strong>
      <Counts p={p} u={c.ui} />
      <Instructions controller={c} />
      <div className="buttons">
        <button
          autoFocus
          disabled={!!c.busy}
          onClick={() => c.setApprovalDialogOpen(false)}
        >
          {t("cancel")}
        </button>
        <button
          disabled={!!c.busy || !c.activePlanEligible}
          className="primary-button"
          onClick={c.confirmApproval}
        >
          {t(c.busy ? "recording" : "confirm")}
        </button>
      </div>
    </dialog>
  );
}
