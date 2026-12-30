import { useEffect, useState, type DragEvent } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Notice } from "@/components/ui/notice";
import { Tooltip } from "@/components/ui/tooltip";
import type { RunRecord } from "@/connection/api";
import { hasFiles } from "@/features/assets/drops";
import { useActivity } from "@/features/chat/activity";
import { loadModels, useOffered } from "@/features/chat/agents";
import { attachDropped } from "@/features/chat/attaching";
import {
  dismissChatError,
  showChat,
  stopAgent,
  useChats,
} from "@/features/chat/chats";
import { ChatTitle } from "@/features/chat/ChatTitle";
import { Composer } from "@/features/chat/Composer";
import { LiveStrip } from "@/features/chat/RunParts";
import { turnsOf, type Turn } from "@/features/chat/thread";
import { ThreadView } from "@/features/chat/ThreadView";
import { goToChat, leftPane, openPane } from "@/features/editor/ui";
import { draftError } from "@/features/feedback/draft";
import { useStore } from "@/lib/store";

/**
 * A chat about the video, with what its agent does. Each has one agent, and those of several can be at work at once.
 * Files dropped anywhere on it are attached to the message.
 */
export function ChatPane() {
  const { chats, current, pending, stopping, error } = useChats();
  const { runs, events, error: unread } = useActivity();
  const { models, problem } = useOffered();
  const unsaved = useStore(draftError);
  const [isOver, setIsOver] = useState(false);

  useEffect(() => {
    void loadModels();
  }, []);

  const chat = chats.find(({ id }) => id === current) ?? null;
  const turns = chat ? turnsOf(chat, runs, events) : [];
  const live = turns.find(
    (turn): turn is Turn & { run: RunRecord } => turn.live && turn.run !== null,
  );
  const sent = pending?.chat === current ? pending : null;
  const hasAgent = models !== null && models.length > 0;

  // Without an agent there is nobody to look at them.
  const takesFiles = (event: DragEvent) =>
    hasAgent && hasFiles(event.dataTransfer);

  return (
    <div
      onDragOver={(event) => {
        if (takesFiles(event)) {
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
          setIsOver(true);
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setIsOver(false);
        }
      }}
      onDrop={(event) => {
        if (takesFiles(event)) {
          event.preventDefault();
          setIsOver(false);
          void attachDropped(event.dataTransfer);
        }
      }}
      className="flex min-h-0 flex-1 flex-col"
    >
      <header className="flex h-9 shrink-0 items-center gap-1 border-b border-line px-1.5">
        <Tooltip content="All chats">
          <Button
            size="sm"
            icon
            aria-label="All chats"
            onClick={() => {
              leftPane.set("chats");
              openPane("files");
            }}
          >
            <Icon name="list" />
          </Button>
        </Tooltip>
        {chat ? (
          <ChatTitle key={chat.id} chat={chat} />
        ) : (
          <h2 className="min-w-0 flex-1 truncate text-label">New chat</h2>
        )}
        {chat && (
          <Button
            size="sm"
            onClick={() => {
              showChat(null);
              goToChat();
            }}
          >
            <Icon name="add" />
            New chat
          </Button>
        )}
      </header>
      <ThreadView
        key={current ?? ""}
        chat={current}
        turns={turns}
        pending={sent}
        isWorkedOn={runs.some(({ status }) => status === "running")}
      />
      {live && (
        <LiveStrip
          turn={live}
          stopping={stopping.has(live.run.id)}
          onStop={() => void stopAgent(live.run.chat!, live.run.id)}
        />
      )}
      <div className="flex shrink-0 flex-col gap-2 p-3 pt-2">
        {unread && <Notice>{unread}</Notice>}
        {error && <Notice onDismiss={dismissChatError}>{error}</Notice>}
        {unsaved && <Notice>{unsaved}</Notice>}
        {models?.length === 0 && problem && (
          <Notice tone="neutral" icon="chat" title="No agent is installed.">
            Install Video Production with its codex or claude extra to have one
            here, or copy a message as a prompt for another.
          </Notice>
        )}
        <Composer
          chat={current}
          runs={runs}
          isLive={live !== undefined}
          isOver={isOver}
        />
      </div>
    </div>
  );
}
