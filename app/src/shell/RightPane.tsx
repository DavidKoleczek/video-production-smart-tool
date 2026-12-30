import { ChatPane } from "@/features/chat/ChatPane";
import { historyOpen } from "@/features/editor/ui";
import { VersionsPane } from "@/features/versions/VersionsPane";
import { useStore } from "@/lib/store";

/** The right column: Chat by default, or the dedicated Version History panel when opened from the top bar. */
export function RightPane() {
  const showingHistory = useStore(historyOpen);
  return showingHistory ? <VersionsPane /> : <ChatPane />;
}
