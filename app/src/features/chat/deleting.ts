import type { Chat } from "@/connection/api";
import { createStore } from "@/lib/store";

/** The chat the person is asked about deleting. */
export const deletingChat = createStore<Chat | null>(null);
