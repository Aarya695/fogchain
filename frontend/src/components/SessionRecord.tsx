import { formatTime } from "../format";
import type { FogChainController } from "../useFogChain";

export function SessionRecord({
  controller,
}: {
  controller: FogChainController;
}) {
  const { winter, session, scenario } = controller;
  if (!session || !scenario) return null;
  return (
    <>
      <div className="mission-strip">
        <div>
          <span className="eyebrow">
            {winter ? "MISSION RECORD" : "SESSION ID"}
          </span>
          <strong>{session.session_id}</strong>
        </div>
        <div>
          <span className="eyebrow">SCENARIO · SEED</span>
          <strong>
            {scenario.scenario_id} · {scenario.seed}
          </strong>
        </div>
        <div>
          <span className="eyebrow">DISRUPTION SOURCE</span>
          <strong>{scenario.disruption.source}</strong>
        </div>
        <div>
          <span className="eyebrow">DATA PROVENANCE</span>
          <strong>
            {scenario.provenance.kind} ·{" "}
            {scenario.provenance.generator_version ??
              scenario.provenance.source}
          </strong>
        </div>
        <div>
          <span className="eyebrow">SESSION EXPIRES</span>
          <strong>{formatTime(session.expires_at)}</strong>
        </div>
      </div>
    </>
  );
}
