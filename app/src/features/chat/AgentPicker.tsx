import type { RefObject } from "react";

import { Button } from "@/components/ui/button";
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/menu";
import type { RunRecord } from "@/connection/api";
import {
  effortLabel,
  pickAgent,
  providerLabel,
  providerOf,
  useOffered,
  type Agent,
  type Effort,
} from "@/features/chat/agents";

/**
 * The model a message goes to, and how hard it reasons. A session goes on only with the agent provider it started on, so
 * a model of another one starts a new session in the chat.
 */
export function AgentPicker({
  chat,
  agent,
  last,
  returnFocus,
}: {
  /** The chat it is for; null for one not started yet. */
  chat: string | null;
  agent: Agent;
  /** The last run in the chat. */
  last: RunRecord | null;
  /** What takes the focus once the menu closes. */
  returnFocus: RefObject<HTMLElement | null>;
}) {
  const { models } = useOffered();
  const offered = models ?? [];
  const providers = [...new Set(offered.map((each) => each.agent_provider))];
  const runsOn = last && providerOf(models, last.model);
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            size="sm"
            aria-label="Model and reasoning"
            className="min-w-0"
          />
        }
      >
        <span className="truncate">{agent.model.label}</span>
        <span className="text-ink-muted">{effortLabel(agent.effort)}</span>
      </MenuTrigger>
      <MenuContent
        side="top"
        align="start"
        className="w-56"
        returnFocus={returnFocus}
      >
        <MenuRadioGroup
          value={agent.model.id}
          onValueChange={(id: string) => {
            const model = offered.find((each) => each.id === id);
            if (model) {
              const effort = model.reasoning_efforts.includes(agent.effort)
                ? agent.effort
                : model.default_reasoning_effort;
              pickAgent(chat, { model, effort });
            }
          }}
        >
          {providers.map((provider) => (
            <MenuGroup key={provider}>
              <MenuGroupLabel>
                {providerLabel(provider)}
                {runsOn && provider !== runsOn && ", in a new session"}
              </MenuGroupLabel>
              {offered
                .filter((each) => each.agent_provider === provider)
                .map((each) => (
                  <MenuRadioItem key={each.id} value={each.id} closeOnClick>
                    {each.label}
                  </MenuRadioItem>
                ))}
            </MenuGroup>
          ))}
        </MenuRadioGroup>
        <MenuSeparator />
        <MenuGroup>
          <MenuGroupLabel>Reasoning</MenuGroupLabel>
          <MenuRadioGroup
            value={agent.effort}
            onValueChange={(effort: Effort) =>
              pickAgent(chat, { ...agent, effort })
            }
          >
            {agent.model.reasoning_efforts.map((effort) => (
              <MenuRadioItem key={effort} value={effort} closeOnClick>
                {effortLabel(effort)}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuGroup>
      </MenuContent>
    </Menu>
  );
}
