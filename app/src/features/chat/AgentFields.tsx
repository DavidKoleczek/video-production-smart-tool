import { useEffect } from "react";

import { Select } from "@/components/ui/select";
import {
  effortLabel,
  loadModels,
  pickAgent,
  providerLabel,
  useAgentIn,
  useOffered,
  withModel,
} from "@/features/chat/agents";

/** The model a new chat starts with and how hard it reasons, as fields of a form; nothing where there is no agent. */
export function AgentFields() {
  const { models, problem } = useOffered();
  const agent = useAgentIn(null, []);

  useEffect(() => {
    void loadModels();
  }, []);

  if (problem !== null || models?.length === 0) {
    return null;
  }
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_7.5rem]">
      <div>
        <span className="mb-1.5 block text-label text-ink">Model</span>
        <Select
          label="Model"
          value={agent?.model.id ?? null}
          disabled={agent === null}
          items={(models ?? []).map(({ id, label, agent_provider }) => ({
            value: id,
            label,
            group: providerLabel(agent_provider),
          }))}
          onChange={(id) => {
            const model = models?.find((each) => each.id === id);
            if (agent && model) {
              pickAgent(null, withModel(agent, model));
            }
          }}
        />
      </div>
      <div>
        <span className="mb-1.5 block text-label text-ink">Reasoning</span>
        <Select
          label="Reasoning"
          value={agent?.effort ?? null}
          disabled={agent === null}
          items={(agent?.model.reasoning_efforts ?? []).map((effort) => ({
            value: effort,
            label: effortLabel(effort),
          }))}
          onChange={(effort) => agent && pickAgent(null, { ...agent, effort })}
        />
      </div>
    </div>
  );
}
