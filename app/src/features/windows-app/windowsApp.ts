import {
  callTool,
  type InstalledSkill,
  type SkillAgents,
  type ViewTools,
  type WindowsApp,
} from "@/connection/api";
import { AppError } from "@/connection/errors";
import { isOnline, onOnlineChange, UNREACHABLE } from "@/connection/online";
import { flushVideo } from "@/features/video/video";
import { createStore, useStore } from "@/lib/store";

type AgentProvider =
  ViewTools["install_agent_provider"]["arguments"]["agent_provider"];

type Standing = {
  /** Null when the server was started any other way than by the Windows app, as by an agent. */
  app: WindowsApp | null;
  /** The agent provider being installed, which ends this server and starts it again. */
  installing: AgentProvider | null;
};

const WHILE_ENDING_MS = 2000;

const standing = createStore<Standing>({ app: null, installing: null });
let timer: ReturnType<typeof setTimeout> | undefined;
// Whether the server is about to end and come back as another install, which has another page.
let isReplaced = false;

function show(change: Partial<Standing>) {
  standing.set((current) => ({ ...current, ...change }));
  clearTimeout(timer);
  const { app, installing } = standing.get();
  // That the server ended, or that an update failed and it goes on, is only learned by asking.
  if (app?.updating || installing !== null) {
    timer = setTimeout(() => void refreshWindowsApp(), WHILE_ENDING_MS);
  }
}

/** Read what the Windows app is like, as it changes from its own menu too. What cannot be read leaves it as it was. */
export async function refreshWindowsApp(): Promise<void> {
  try {
    show({ app: (await callTool("read_windows_app", {})).windows_app });
  } catch {
    show({});
  }
}

// It looks for a newer version once a day, which a page left open hears of when it is come back to.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && standing.get().app) {
    void refreshWindowsApp();
  }
});

onOnlineChange(async () => {
  if (isReplaced && isOnline() && (await flushVideo())) {
    window.location.reload();
  }
});

export async function setStartAtSignIn(on: boolean): Promise<void> {
  show({ app: await callTool("change_windows_app", { start_at_sign_in: on }) });
}

export async function lookForUpdate(): Promise<void> {
  show({ app: await callTool("check_for_update", {}) });
}

/** Waits on a call that has the server end. No answer to it is the server having ended, which is not a failure. */
async function ending(asked: Promise<WindowsApp>): Promise<void> {
  isReplaced = true;
  try {
    show({ app: await asked });
  } catch (cause) {
    if (!(cause instanceof AppError && cause.reason === UNREACHABLE)) {
      isReplaced = false;
      throw cause;
    }
  }
}

/** Install the newer version. */
export function update(): Promise<void> {
  return ending(callTool("install_update", {}));
}

/** Have the tool installed again with `agentProvider`. */
export async function addAgentProvider(
  agentProvider: AgentProvider,
): Promise<void> {
  show({ installing: agentProvider });
  try {
    await ending(
      callTool("install_agent_provider", { agent_provider: agentProvider }),
    );
  } catch (cause) {
    show({ installing: null });
    throw cause;
  }
}

/** The agents the Agent Skill can be installed for. */
export const listSkillAgents = (): Promise<SkillAgents> =>
  callTool("list_skill_agents", {});

export async function setSkill(
  agents: string[],
  mode: InstalledSkill["mode"],
): Promise<void> {
  show({ app: await callTool("install_skill", { agents, mode }) });
}

export async function dropSkill(): Promise<void> {
  show({ app: await callTool("remove_skill", {}) });
}

export const useWindowsApp = (): Standing => useStore(standing);
