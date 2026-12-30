import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Notice } from "@/components/ui/notice";
import type { Component } from "@/connection/api";
import { say } from "@/features/editor/ui";
import { Group } from "@/features/inspector/Group";
import { changeClips, type Picked } from "@/features/inspector/slots";
import { copyComponent, useComponents } from "@/features/library/components";
import { copyText } from "@/lib/utils";

/** Where the code that makes a clip is, and a way to have it as the video's own to change. */
export function CodeGroup({
  picked,
  component,
}: {
  picked: Picked;
  component: Component;
}) {
  const { error } = useComponents();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const { ref, title, directory } = component;
  const isOwn = ref.startsWith("local/");

  const copy = async () => {
    setBusy(true);
    setFailed(false);
    const made = await copyComponent(ref, `${title} copy`);
    setBusy(false);
    if (made === null) {
      setFailed(true);
      return;
    }
    changeClips(picked, "Use a copy of the component", (clip) =>
      clip.content.type === "generated"
        ? { ...clip, content: { ...clip.content, component: made } }
        : clip,
    );
    say(`This clip now uses a copy of ${title.toLowerCase()} of its own.`);
  };

  return (
    <Group name="Code">
      {isOwn ? (
        <>
          <p className="text-caption text-ink-muted">
            This video's own. The clip follows its files as they change.
          </p>
          <p className="rounded-sm bg-field px-1.5 py-1 mono-annotation font-normal wrap-anywhere select-text">
            {directory}
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              void copyText(directory).then((copied) =>
                say(copied ? "Path copied." : "The path couldn't be copied."),
              )
            }
          >
            <Icon name="copy" />
            Copy path
          </Button>
        </>
      ) : (
        <>
          <p className="text-caption text-ink-muted">
            {ref.startsWith("shared/")
              ? "Shared by the videos of this workspace. A copy can be changed without changing theirs."
              : "Comes with the app. A copy of your own can be changed, by you or by an agent."}
          </p>
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => void copy()}
          >
            <Icon name="copy" />
            Make your own copy
          </Button>
          {failed && error && <Notice className="mt-1">{error}</Notice>}
        </>
      )}
    </Group>
  );
}
