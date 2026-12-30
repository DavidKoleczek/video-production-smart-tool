import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import type { Chat } from "@/connection/api";
import { deleteChat } from "@/features/chat/chats";
import { deletingChat } from "@/features/chat/deleting";
import { useStore } from "@/lib/store";

/** Asks before a chat is deleted. */
export function DeleteChatDialog() {
  const chat = useStore<Chat | null>(deletingChat);
  const close = () => deletingChat.set(null);
  return (
    <Dialog open={chat !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent title="Delete this chat?" className="max-w-100">
        <p className="px-5 py-4">
          What was said in it can&apos;t be brought back. The video stays as it
          is.
        </p>
        <DialogFooter className="justify-end">
          <Button size="lg" onClick={close}>
            Keep it
          </Button>
          <Button
            size="lg"
            variant="danger"
            onClick={() => {
              close();
              if (chat) {
                void deleteChat(chat.id);
              }
            }}
          >
            Delete chat
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
