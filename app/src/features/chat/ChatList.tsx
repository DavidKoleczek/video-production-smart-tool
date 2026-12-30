import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { LoadingMark } from "@/components/ui/loading-mark";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "@/components/ui/menu";
import type { Chat, RunRecord } from "@/connection/api";
import { NameField } from "@/features/assets/NameField";
import { useActivity } from "@/features/chat/activity";
import { renameChat, showChat, useChats } from "@/features/chat/chats";
import { ChatItems } from "@/features/chat/ChatTitle";
import { doingNow, turnsOf, type Turn } from "@/features/chat/thread";
import { goToChat, openPane } from "@/features/editor/ui";
import { useAgo } from "@/lib/time";
import { cn } from "@/lib/utils";

/** What a chat's agent does now, or when it was last written in, and how its last run ended when that was not well. */
function Standing({
  chat,
  live,
  last,
}: {
  chat: Chat;
  live: Turn | null;
  last: RunRecord | null;
}) {
  const when = useAgo(chat.at);
  if (live) {
    return (
      <span className="flex min-w-0 items-center gap-1.5 text-accent-ink">
        <LoadingMark />
        <span className="truncate">{doingNow(live)}</span>
      </span>
    );
  }
  return (
    <span className="flex min-w-0 gap-1.5 text-ink-muted">
      {(last?.status === "failed" || last?.status === "timed-out") && (
        <span className="text-danger">Failed</span>
      )}
      <span className="truncate">{when}</span>
    </span>
  );
}

function ChatRow({ chat, isShown }: { chat: Chat; isShown: boolean }) {
  const { runs, events } = useActivity();
  const [naming, setNaming] = useState(false);
  const live = turnsOf(chat, runs, events).find((turn) => turn.live) ?? null;
  return (
    <li>
      <ContextMenu>
        <ContextMenuTrigger
          className={cn("rounded-md", isShown && "bg-accent-soft")}
        >
          {naming ? (
            <div className="flex px-3 py-1.5">
              <NameField
                name={chat.title}
                onKeep={(typed) => {
                  setNaming(false);
                  void renameChat(chat, typed);
                }}
                onDrop={() => setNaming(false)}
              />
            </div>
          ) : (
            <button
              type="button"
              aria-current={isShown || undefined}
              onClick={() => {
                showChat(chat.id);
                openPane("chat");
              }}
              onKeyDown={(event) => {
                if (event.key === "F2") {
                  setNaming(true);
                }
              }}
              className="flex w-full min-w-0 cursor-default flex-col rounded-md px-2 py-1 text-left -outline-offset-2 hover:bg-hover"
            >
              <span title={chat.title} className="max-w-full truncate">
                {chat.title}
              </span>
              <span className="flex max-w-full mono-annotation">
                <Standing
                  chat={chat}
                  live={live}
                  last={runs.findLast((run) => run.chat === chat.id) ?? null}
                />
              </span>
            </button>
          )}
        </ContextMenuTrigger>
        <ContextMenuContent>
          <ChatItems chat={chat} onRename={() => setNaming(true)} />
        </ContextMenuContent>
      </ContextMenu>
    </li>
  );
}

/** Every chat about the video, the one written in last first. */
export function ChatList() {
  const { chats, current } = useChats();
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-1.5">
      <Button
        size="sm"
        onClick={() => {
          showChat(null);
          goToChat();
        }}
        className="mb-1 shrink-0 self-start"
      >
        <Icon name="add" />
        New chat
      </Button>
      <ul aria-label="Chats" className="flex flex-col gap-0.5">
        {chats.map((chat) => (
          <ChatRow key={chat.id} chat={chat} isShown={chat.id === current} />
        ))}
      </ul>
    </div>
  );
}
