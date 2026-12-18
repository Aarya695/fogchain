import { useEffect, useRef } from "react";
import { actionName } from "../recovery";
import type { FogChainController } from "../useFogChain";

export function ApprovalDialog({
  controller,
}: {
  controller: FogChainController;
}) {
  const {
    session,
    busy,
    approvalDialogOpen,
    setApprovalDialogOpen,
    activePlan,
    confirmApproval,
  } = controller;
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    if (!approvalDialogOpen || !node) return;
    node.showModal();
    return () => node.close();
  }, [approvalDialogOpen]);
  return (
    <>
      {approvalDialogOpen && activePlan && (
        <dialog
          ref={dialog}
          onCancel={(e) => {
            e.preventDefault();
            if (!busy) setApprovalDialogOpen(false);
          }}
          className="approval-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="approval-heading"
        >
          <p className="eyebrow">HUMAN DECISION REQUIRED</p>
          <h2 id="approval-heading">Approve this checked plan?</h2>
          <p>
            Record human approval for the saved draft. No truck will be
            dispatched.
          </p>
          <details>
            <summary>Plan reference</summary>
            <p>
              {activePlan.plan_id} · state {activePlan.scenario_version} ·
              approval revision {session?.approved_revision}
            </p>
          </details>
          <div className="dialog-plan-summary">
            <span>
              {actionName(activePlan, controller.scenario?.departures ?? [])}
            </span>
            <span>{activePlan.metrics.on_time_count} on time</span>
            <span>
              ₹{activePlan.metrics.cash_cost_rupees.toLocaleString("en-IN")}
            </span>
            <span>{activePlan.metrics.late_count} late</span>
            <span>{activePlan.metrics.unassigned_count} unassigned</span>
          </div>
          <div className="dialog-actions">
            <button
              className="secondary-button"
              type="button"
              onClick={() => setApprovalDialogOpen(false)}
              autoFocus
              disabled={busy !== null}
            >
              Review again
            </button>
            <button
              className="primary-button"
              type="button"
              onClick={() => void confirmApproval()}
              disabled={busy !== null}
            >
              {busy === "approving"
                ? "Recording approval…"
                : "Confirm approval"}
            </button>
          </div>
        </dialog>
      )}
    </>
  );
}
