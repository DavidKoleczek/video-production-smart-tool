import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { LoadingMark } from "@/components/ui/loading-mark";
import type { Message, Reference } from "@/connection/api";
import { AgentText } from "@/features/chat/AgentText";
import { AttachedFiles } from "@/features/chat/AttachedChips";
import { promptFor } from "@/features/chat/chats";
import { say } from "@/features/editor/ui";
import { FrameChip, MarkNumber } from "@/features/feedback/FrameChip";
import { hasNotes, numbersFrom } from "@/features/feedback/frames";
import { showSent } from "@/features/feedback/marks";
import { ReferenceChips } from "@/features/feedback/ReferenceChips";
import { useAgo } from "@/lib/time";
import { copyText } from "@/lib/utils";

const COPIED_MS = 2500;

/** Puts a message on the clipboard as an agent needs it, which is the way to one where none is installed. */
export function CopyPrompt({
  chat,
  message,
}: {
  chat: string;
  message: string;
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    const prompt = await promptFor(chat, message);
    if (prompt === null) {
      return;
    }
    if (await copyText(prompt)) {
      setCopied(true);
      say("Copied. Paste it into an agent session.");
    } else {
      say("The browser did not let the prompt be copied. Try again.");
    }
  };

  return (
    <Button size="sm" variant="secondary" onClick={() => void copy()}>
      <Icon name={copied ? "check" : "copy"} />
      {copied ? "Copied" : "Copy as prompt"}
    </Button>
  );
}

/** The frames that were marked, each with what was written at its marks. */
function Marked({ frames }: { frames: Reference[] }) {
  const numbers = numbersFrom(frames);
  return frames.map((frame, index) => (
    <div key={index} className="flex max-w-full flex-col items-start gap-1">
      <FrameChip
        frame={frame}
        first={numbers[index]}
        numbered={!hasNotes([frame])}
        onPress={() => showSent(frame, numbers[index])}
      />
      {frame.marks.map(
        ({ note }, at) =>
          note.trim() !== "" && (
            <p key={at} className="flex max-w-full items-start gap-1.5">
              <MarkNumber className="mt-0.5">{numbers[index] + at}</MarkNumber>
              <span className="min-w-0 wrap-break-word whitespace-pre-wrap">
                {note.trim()}
              </span>
            </p>
          ),
      )}
    </div>
  ));
}

/** What someone asked for, or told an agent while it worked: what it points at, what came with it, and the words. */
export function Asked({
  text,
  references,
  files,
  failed = null,
  waiting = false,
  children,
}: Pick<Message, "text" | "references" | "files"> & {
  /** Why it did not reach the agent, when it did not. */
  failed?: string | null;
  /** Whether the agent has yet to take it in. */
  waiting?: boolean;
  /** What there is to do with it. */
  children?: React.ReactNode;
}) {
  const frames = references.filter(({ marks }) => marks.length > 0);
  const others = references.filter(({ marks }) => marks.length === 0);
  return (
    <li className="flex shrink-0 flex-col items-start gap-1.5 rounded-md border border-line bg-field px-2.5 py-2">
      <Marked frames={frames} />
      {others.length + files.length > 0 && (
        <div className="flex max-w-full flex-wrap gap-1">
          <ReferenceChips references={others} />
          <AttachedFiles files={files} />
        </div>
      )}
      {text && (
        <p className="max-w-full wrap-break-word whitespace-pre-wrap">{text}</p>
      )}
      {waiting && <LoadingMark />}
      {failed && (
        <p className="text-caption text-danger">Not delivered. {failed}</p>
      )}
      {children}
    </li>
  );
}

/** What an agent said, as in a chat whose agent worked on another computer. */
export function Answered({ message }: { message: Message }) {
  const when = useAgo(message.at);
  return (
    <li className="flex shrink-0 flex-col gap-1.5">
      <p className="flex items-baseline gap-2">
        <span className="text-label">{message.author.name ?? "Agent"}</span>
        <span className="text-caption text-ink-muted">{when}</span>
      </p>
      <AgentText>{message.text}</AgentText>
      {message.references.length > 0 && (
        <div className="flex max-w-full flex-wrap gap-1">
          <ReferenceChips references={message.references} />
        </div>
      )}
    </li>
  );
}
