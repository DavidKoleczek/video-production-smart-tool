import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { LoadingMark } from "@/components/ui/loading-mark";
import { Tooltip } from "@/components/ui/tooltip";
import type { RunRecord } from "@/connection/api";
import { useAgentIn } from "@/features/chat/agents";
import { AgentPicker } from "@/features/chat/AgentPicker";
import { AttachDialog } from "@/features/chat/AttachDialog";
import { AttachedChip } from "@/features/chat/AttachedChips";
import { attachFiles, detach } from "@/features/chat/attaching";
import {
  leaveOut,
  liveOf,
  pin,
  saysSomething,
  sendWritten,
  useChats,
} from "@/features/chat/chats";
import { onWriteInChat } from "@/features/editor/ui";
import { changeDraft, draft } from "@/features/feedback/draft";
import { FrameChip } from "@/features/feedback/FrameChip";
import { numbersFrom } from "@/features/feedback/frames";
import { goToAdded } from "@/features/feedback/marks";
import { pointed } from "@/features/feedback/references";
import { ReferenceChips } from "@/features/feedback/ReferenceChips";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

/**
 * Where a message is written, under chips for everything that goes with it: first the marked frames that were added, then
 * what was kept, then what the person points at now, which changes as they work, and then the files that are attached.
 */
export function Composer({
  chat,
  runs,
  isLive,
  isOver,
}: {
  chat: string | null;
  runs: RunRecord[];
  /** Whether the agent of the chat is at work, which the message then goes to. */
  isLive: boolean;
  /** Whether files are being dragged over where a drop attaches them. */
  isOver: boolean;
}) {
  const { left, pending } = useChats();
  const written = useStore(draft);
  const now = useStore(pointed);
  const agent = useAgentIn(chat, runs);
  const [attaching, setAttaching] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const { text, frames, kept, files } = written;
  const live = liveOf(now, kept, left);
  const numbers = numbersFrom(frames);
  const ready = saysSomething(written) && pending === null;

  useEffect(() => {
    onWriteInChat(() => field.current?.focus());
    return () => onWriteInChat(() => {});
  }, []);

  const send = () => {
    if (ready) {
      void sendWritten();
    }
  };

  return (
    <div
      className={cn(
        "flex flex-col gap-2 rounded-md border border-line-control bg-field p-2 focus-within:border-ink focus-within:bg-panel",
        isOver &&
          "outline-1 outline-offset-2 outline-accent-ink outline-dashed",
      )}
    >
      {frames.length + kept.length + live.length + files.length > 0 && (
        <div
          role="group"
          aria-label="Goes with your message"
          className="flex max-h-31 flex-wrap items-center gap-1 overflow-y-auto"
        >
          {frames.map((frame, index) => (
            <FrameChip
              key={index}
              frame={frame}
              first={numbers[index]}
              onPress={() => goToAdded(frame, numbers[index])}
              onRemove={() =>
                changeDraft({ frames: frames.filter((each) => each !== frame) })
              }
            />
          ))}
          <ReferenceChips
            references={kept}
            standing="kept"
            onRemove={leaveOut}
          />
          <ReferenceChips
            references={live}
            standing="live"
            onPress={(references) => {
              pin(references);
              field.current?.focus();
            }}
            onRemove={leaveOut}
          />
          {files.map(({ id, name, path, error }) => (
            <AttachedChip
              key={id}
              name={name}
              path={path}
              error={error}
              onRemove={() => detach(id)}
            />
          ))}
        </div>
      )}
      <textarea
        ref={field}
        aria-label="Message"
        value={text}
        onChange={(event) => changeDraft({ text: event.target.value })}
        onPaste={(event) => {
          const pasted = [...event.clipboardData.files];
          if (agent && pasted.length > 0) {
            event.preventDefault();
            void attachFiles(pasted);
          }
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) {
            return;
          }
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            send();
          } else if (event.key === "Escape") {
            // Back to the editor's own keys, with what was typed kept.
            event.currentTarget.blur();
          }
        }}
        placeholder={
          isLive
            ? "Tell the agent something while it works"
            : "Say what to change"
        }
        className="block field-sizing-content max-h-60 min-h-10 w-full resize-none bg-transparent text-body text-ink outline-none placeholder:text-ink-muted"
      />
      <div className="flex min-w-0 items-center gap-0.5">
        {agent && (
          <Tooltip content="Attach files" side="top">
            <Button
              size="sm"
              icon
              aria-label="Attach files"
              onClick={() => setAttaching(true)}
              className="-ml-0.5"
            >
              <Icon name="attach" />
            </Button>
          </Tooltip>
        )}
        {agent && !isLive && (
          <AgentPicker
            chat={chat}
            agent={agent}
            last={runs.findLast((run) => run.chat === chat) ?? null}
            returnFocus={field}
          />
        )}
        <span className="flex-1" />
        <Tooltip content="Send" keys="Enter" side="top">
          <Button
            variant={ready ? "primary" : "secondary"}
            size="sm"
            icon
            aria-label="Send"
            disabled={!ready}
            onClick={send}
          >
            {pending ? <LoadingMark /> : <Icon name="send" />}
          </Button>
        </Tooltip>
      </div>
      <AttachDialog
        open={attaching}
        onClose={() => setAttaching(false)}
        attached={files}
        returnFocus={field}
      />
    </div>
  );
}
