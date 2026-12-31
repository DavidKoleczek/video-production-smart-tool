import { Fragment, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { AgentText } from "@/features/chat/AgentText";
import { agentLabel, useOffered } from "@/features/chat/agents";
import type { Pending } from "@/features/chat/chats";
import { Answered, Asked, CopyPrompt } from "@/features/chat/MessageView";
import { RunEnd, SessionStart, Underway } from "@/features/chat/RunParts";
import { StepBlock } from "@/features/chat/StepBlock";
import type { Block, Turn } from "@/features/chat/thread";

// How close to the bottom still counts as at it, so new entries keep it scrolled down.
const PINNED_PX = 48;
// How long after the person touched the thread a scroll still counts as theirs.
const TOUCHED_MS = 1000;

function BlockView({
  block,
  opened,
  onOpen,
  isWorkedOn,
  prompt,
}: {
  block: Block;
  /** Whether the person opened or closed it; undefined when they did neither. */
  opened: boolean | undefined;
  onOpen: (open: boolean) => void;
  isWorkedOn: boolean;
  /** The chat to copy its message from as a prompt; null when an agent is asked in the app. */
  prompt: string | null;
}) {
  switch (block.kind) {
    case "message": {
      const { message, waiting, failed } = block;
      return message.is_answer ? (
        <Answered message={message} />
      ) : (
        <Asked
          text={message.text}
          references={message.references}
          files={message.files}
          waiting={waiting}
          failed={failed}
        >
          {prompt && <CopyPrompt chat={prompt} message={message.id} />}
        </Asked>
      );
    }
    case "started":
      return <SessionStart run={block.run} />;
    case "thinking":
      return <Underway>Thinking</Underway>;
    case "said":
      return (
        <li className="shrink-0">
          <AgentText>{block.text}</AgentText>
        </li>
      );
    case "steps": {
      const open = opened ?? block.latest;
      return (
        <StepBlock
          steps={block.steps}
          started={block.started}
          finished={block.finished}
          state={block.state}
          open={open}
          onToggle={() => onOpen(!open)}
        />
      );
    }
    case "ended":
      return <RunEnd run={block.run} isWorkedOn={isWorkedOn} />;
  }
}

/** A chat, turn by turn. It stays at the latest entry unless the person scrolls away. */
export function ThreadView({
  chat,
  turns,
  pending,
  isWorkedOn,
}: {
  /** Null for one not started yet. */
  chat: string | null;
  turns: Turn[];
  /** A message sent here that no agent has yet. */
  pending: Pending | null;
  /** Whether an agent is at work on the video, in this chat or another. */
  isWorkedOn: boolean;
}) {
  const { models } = useOffered();
  const list = useRef<HTMLOListElement>(null);
  const pinned = useRef(true);
  // When the person last scrolled, clicked, or pressed a key in the thread.
  const touched = useRef(0);
  const [behind, setBehind] = useState(false);
  const [opened, setOpened] = useState<Record<string, boolean>>({});

  // It also grows without a new entry, as when a step opens, and gets shorter when what is under it gets taller, as when
  // an agent starts. Neither may leave the latest entry out of view.
  useEffect(() => {
    const element = list.current!;
    const follow = () => {
      if (pinned.current) {
        element.scrollTop = element.scrollHeight;
      }
    };
    follow();
    const resized = new ResizeObserver(follow);
    resized.observe(element);
    const grown = new MutationObserver(follow);
    grown.observe(element, { childList: true, subtree: true });
    return () => {
      resized.disconnect();
      grown.disconnect();
    };
  }, []);

  const touch = () => {
    touched.current = Date.now();
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <ol
        ref={list}
        aria-label="Messages"
        onWheel={touch}
        onPointerDown={touch}
        onTouchMove={touch}
        onKeyDown={touch}
        onScroll={(event) => {
          const element = event.currentTarget;
          const at =
            element.scrollHeight - element.scrollTop - element.clientHeight <
            PINNED_PX;
          // Only the person scrolling away lets go of the bottom. The thread growing under a scroll made here would
          // otherwise read as having left it.
          if (at || Date.now() - touched.current < TOUCHED_MS) {
            pinned.current = at;
            setBehind(!at);
          }
        }}
        className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-3"
      >
        {turns.map((turn) => (
          <Fragment key={turn.key}>
            {turn.blocks.map((block) => (
              <BlockView
                key={block.key}
                block={block}
                opened={opened[block.key]}
                onOpen={(open) =>
                  setOpened((before) => ({ ...before, [block.key]: open }))
                }
                isWorkedOn={isWorkedOn}
                prompt={models?.length === 0 ? chat : null}
              />
            ))}
          </Fragment>
        ))}
        {pending && (
          <>
            <Asked
              text={pending.text}
              references={pending.references}
              files={pending.files}
              waiting={pending.starts === null && models?.length !== 0}
            />
            {pending.starts && (
              <Underway>
                Starting{" "}
                {agentLabel(pending.starts.model.label, pending.starts.effort)}
              </Underway>
            )}
          </>
        )}
      </ol>
      {behind && (
        <Button
          variant="secondary"
          size="sm"
          onClick={() =>
            list.current?.scrollTo({
              top: list.current.scrollHeight,
              behavior: "smooth",
            })
          }
          className="absolute bottom-2.5 left-1/2 -translate-x-1/2 shadow-popover"
        >
          <Icon name="arrow-down" />
          Jump to latest
        </Button>
      )}
    </div>
  );
}
