import { Button } from "@/components/ui/button";
import { LoadingMark } from "@/components/ui/loading-mark";
import { useChats } from "@/features/chat/chats";
import { useStore } from "@/lib/store";
import { isAhead, updateVideo } from "./store";

/** Has the agent of the chat bring the video up to the plan, while the person changed it and no agent knows. */
export function UpdateButton() {
  const ahead = useStore(isAhead);
  const { pending } = useChats();
  if (!ahead) {
    return null;
  }
  return (
    <Button
      size="sm"
      variant="primary"
      disabled={pending !== null}
      onClick={() => void updateVideo()}
    >
      {pending && <LoadingMark size={8} />}
      Update video
    </Button>
  );
}
