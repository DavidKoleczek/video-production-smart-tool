import {
  callTool,
  type AppSettings,
  type IntelligenceModels,
  type RunRecord,
} from "@/connection/api";
import { describe } from "@/connection/errors";
import {
  settingsNow,
  updateSettings,
  useSettings,
} from "@/features/settings/settings";
import { createStore, useStore } from "@/lib/store";

type Model = IntelligenceModels["models"][number];
export type Effort = Model["default_reasoning_effort"];

const PROVIDERS: Record<Model["agent_provider"], string> = {
  codex: "Codex",
  claude: "Claude",
};
const EFFORTS: Record<Effort, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Max",
  ultra: "Ultra",
  persistent: "Persistent",
};

export const providerLabel = (provider: Model["agent_provider"]): string =>
  PROVIDERS[provider];
/** The agent providers that none of `models` runs on, which are not installed; none before the models are read. */
export const missingProviders = (
  models: Model[] | null,
): Model["agent_provider"][] =>
  models === null
    ? []
    : (Object.keys(PROVIDERS) as Model["agent_provider"][]).filter(
        (provider) => !models.some((each) => each.agent_provider === provider),
      );
export const effortLabel = (effort: Effort): string => EFFORTS[effort];

/** What a message can be sent to. */
type Offered = {
  /** Null until read. */
  models: Model[] | null;
  /** Why there are none, and what to do. */
  problem: string | null;
};

export const offered = createStore<Offered>({ models: null, problem: null });
let loading: Promise<void> | null = null;

/** Read the models an agent can run on, once: they are the same for every video. */
export function loadModels(): Promise<void> {
  loading ??= callTool("list_intelligence_models", {}).then(
    (models) => offered.set(models),
    (cause: unknown) => {
      loading = null;
      offered.set({ models: null, problem: describe(cause) });
    },
  );
  return loading;
}

export const useOffered = (): Offered => useStore(offered);

/** The agent a message goes to: its model, and how hard it reasons. */
export type Agent = { model: Model; effort: Effort };

type Picked = { model: string | null; effort: Effort | null };

/** What the person picked in each chat that is started, by its id. */
const picks = createStore<Record<string, Picked>>({});

/** The model that is picked, or the first there is; null when there is none. It reasons as hard as is picked, when it can. */
function agentOf(models: Model[] | null, picked: Picked): Agent | null {
  const model = models?.find(({ id }) => id === picked.model) ?? models?.[0];
  if (!model) {
    return null;
  }
  const effort =
    model.reasoning_efforts.find((each) => each === picked.effort) ??
    model.default_reasoning_effort;
  return { model, effort };
}

/** What a chat goes on with: what was picked in it, or else what it ran on last, so an old one goes on in its session. A
 * new one takes what was picked last anywhere. */
function pickedIn(
  chat: string | null,
  runs: RunRecord[],
  picked: Record<string, Picked>,
  { chat_model, chat_effort }: AppSettings,
): Picked {
  if (chat !== null && chat in picked) {
    return picked[chat];
  }
  const last = runs.findLast((run) => run.chat === chat);
  return last
    ? { model: last.model, effort: last.reasoning_effort }
    : { model: chat_model, effort: chat_effort };
}

/** The agent a message in a chat goes to. */
export const agentIn = (chat: string | null, runs: RunRecord[]): Agent | null =>
  agentOf(
    offered.get().models,
    pickedIn(chat, runs, picks.get(), settingsNow()),
  );

/** `agentIn`, kept current. */
export function useAgentIn(
  chat: string | null,
  runs: RunRecord[],
): Agent | null {
  // Each is passed on rather than read again, since what is not passed does not have the compiler work this out anew.
  const picked = useStore(picks);
  const { models } = useOffered();
  const { settings } = useSettings();
  return agentOf(models, pickedIn(chat, runs, picked, settings));
}

/** `agent` on another model, reasoning as hard as before when that can. */
export const withModel = ({ effort }: Agent, model: Model): Agent => ({
  model,
  effort: model.reasoning_efforts.includes(effort)
    ? effort
    : model.default_reasoning_effort,
});

/** Pick what a chat goes on with, and what a new one starts with. */
export function pickAgent(chat: string | null, { model, effort }: Agent) {
  if (chat !== null) {
    picks.set((current) => ({
      ...current,
      [chat]: { model: model.id, effort },
    }));
  }
  updateSettings((settings) => ({
    ...settings,
    chat_model: model.id,
    chat_effort: effort,
  }));
}

/** What a model is called, by its id; the id itself for one that is not offered here. */
export const modelLabel = (models: Model[] | null, id: string): string =>
  models?.find((model) => model.id === id)?.label ?? id;

/** A model and how hard it reasons, in one line. */
export const agentLabel = (label: string, effort: Effort): string =>
  `${label} · ${effortLabel(effort).toLowerCase()}`;

/** The agent provider of a model that is offered here. */
export const providerOf = (models: Model[] | null, id: string) =>
  models?.find((model) => model.id === id)?.agent_provider ?? null;
