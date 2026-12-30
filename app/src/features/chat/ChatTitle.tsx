import { useState } from "react";

import { Icon } from "@/components/ui/icon";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  MenuItem,
  MenuSeparator,
} from "@/components/ui/menu";
import type { Chat } from "@/connection/api";
import { deletingChat } from "@/features/chat/deleting";
import { NameField } from "@/features/assets/NameField";
import { renameChat } from "@/features/chat/chats";

/** What is done with a chat, for a menu. */
export function ChatItems({
  chat,
  onRename,
}: {
  chat: Chat;
  onRename: () => void;
}) {
  return (
    <>
      <MenuItem onClick={onRename}>
        <Icon name="rename" />
        Rename
      </MenuItem>
      <MenuSeparator />
      <MenuItem onClick={() => deletingChat.set(chat)} className="text-danger">
        <Icon name="delete" />
        Delete
      </MenuItem>
    </>
  );
}

/** The name of the chat in view. A double click on it, or its menu, types another in place. */
export function ChatTitle({ chat }: { chat: Chat }) {
  const [naming, setNaming] = useState(false);
  return (
    <ContextMenu>
      <ContextMenuTrigger className="flex h-full min-w-0 flex-1 items-center pl-1 select-none">
        {naming ? (
          <NameField
            name={chat.title}
            onKeep={(typed) => {
              setNaming(false);
              void renameChat(chat, typed);
            }}
            onDrop={() => setNaming(false)}
          />
        ) : (
          <h2
            title={chat.title}
            onDoubleClick={() => setNaming(true)}
            className="min-w-0 truncate text-label"
          >
            {chat.title}
          </h2>
        )}
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ChatItems chat={chat} onRename={() => setNaming(true)} />
      </ContextMenuContent>
    </ContextMenu>
  );
}
