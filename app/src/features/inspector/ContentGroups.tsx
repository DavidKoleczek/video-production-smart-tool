import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Notice } from "@/components/ui/notice";
import { Tooltip } from "@/components/ui/tooltip";
import type { Clip, Component } from "@/connection/api";
import { assetsNow } from "@/features/assets/assets";
import { editSequence } from "@/features/editor/changes";
import { select, stepInto } from "@/features/editor/editor";
import { leftPane, openPane } from "@/features/editor/ui";
import { AssetField } from "@/features/inspector/AssetField";
import { textOf } from "@/features/inspector/focus";
import { Group } from "@/features/inspector/Group";
import { ParamRow, Strays } from "@/features/inspector/ParamRow";
import {
  changeClips,
  paramSlot,
  timeIn,
  type Host,
  type Picked,
} from "@/features/inspector/slots";
import { grouped, MIXED, shared } from "@/features/inspector/values";
import { baseName } from "@/lib/paths";
import { replaceFile } from "@/timeline/edits";
import type { Known } from "@/timeline/labels";

function hostOf(picked: Picked): Host {
  const paramsOf = ({ content }: Clip) =>
    content.type === "generated" ? content.params : {};
  return {
    key: `content:${picked.map(({ id }) => id).join()}`,
    parts: picked.map(({ clip }) => ({ params: paramsOf(clip), span: clip })),
    change: (label, make, key) =>
      changeClips(
        picked,
        label,
        (clip) =>
          clip.content.type === "generated"
            ? {
                ...clip,
                content: {
                  ...clip.content,
                  params: make(clip.content.params, timeIn(clip)),
                },
              }
            : clip,
        key,
      ),
  };
}

/** What a clip's component takes: first what has no heading of its own, under the component's name, then the rest. */
export function ContentGroups({
  picked,
  component,
}: {
  picked: Picked;
  component: Component;
}) {
  const host = hostOf(picked);
  const words = textOf(component.params);
  const groups = grouped(component.params);
  if (component.problem !== null) {
    return (
      <Group name={component.title}>
        <Notice>{component.problem}</Notice>
      </Group>
    );
  }
  return groups.map(({ group, members }, index) => (
    <Group
      key={group ?? ""}
      id={`${component.ref} ${group ?? ""}`}
      name={group ?? component.title}
      slots={members.map((parameter) => paramSlot(host, parameter))}
    >
      {members.map((parameter) => (
        <ParamRow
          key={parameter.id}
          host={host}
          parameter={parameter}
          words={
            parameter === words && picked.length === 1 ? picked[0].id : null
          }
        />
      ))}
      {index === groups.length - 1 && (
        <Strays host={host} component={component} />
      )}
    </Group>
  ));
}

/** What a clip plays when that is not made by a component: its file, which can be another, or its sequence. */
export function SourceGroup({
  picked,
  known,
}: {
  picked: Picked;
  known: Known;
}) {
  const contents = picked.map(({ clip }) => clip.content);
  const [first] = contents;
  if (contents.every((content) => content.type === "media")) {
    return <File picked={picked} known={known} />;
  }
  if (picked.length > 1) {
    return null;
  }
  if (first.type === "sequence") {
    const there = known.document.sequences[first.sequence];
    return (
      <Group name="Sequence">
        {there ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => stepInto(first.sequence)}
          >
            <Icon name="layers" />
            Open {there.name ?? first.sequence}
          </Button>
        ) : (
          <Notice title="Its sequence is gone.">
            Undo what removed it, or delete this clip.
          </Notice>
        )}
      </Group>
    );
  }
  if (first.type === "generated" && !known.components.has(first.component)) {
    return (
      <Group name="Component">
        <Notice title={`${first.component} is not there.`}>
          Put its folder back, or delete this clip. What was set on it is kept.
        </Notice>
      </Group>
    );
  }
  return null;
}

function File({ picked, known }: { picked: Picked; known: Known }) {
  const paths = picked.map(({ clip }) =>
    clip.content.type === "media" ? clip.content.asset : "",
  );
  const path = shared(paths);
  const missing = path !== MIXED && !known.assets.has(path);
  const isSound = paths.every(
    (each) => known.assets.get(each)?.kind === "audio",
  );
  const canReveal = path !== MIXED && !missing;
  return (
    <Group name="File">
      <div className="flex items-center gap-1">
        <AssetField
          label="Plays"
          value={path === MIXED ? "" : path}
          placeholder="Mixed"
          accepts={isSound ? ["audio", "video"] : ["video", "image", "audio"]}
          onChange={(next) => {
            const asset = next === null ? undefined : assetsNow().get(next);
            if (asset) {
              editSequence("Replace the file", (sequence, rules) =>
                replaceFile(
                  sequence,
                  picked.map(({ id }) => id),
                  asset.path,
                  asset.duration,
                  rules,
                ),
              );
            }
          }}
        />
        {canReveal && (
          <Tooltip content="Show in files">
            <Button
              size="sm"
              icon
              aria-label="Show file in files pane"
              onClick={() => {
                select("asset", [path]);
                leftPane.set("files");
                openPane("files");
              }}
              className="size-7 text-ink-muted hover:text-ink"
            >
              <Icon name="folder" />
            </Button>
          </Tooltip>
        )}
      </div>
      {missing && (
        <p className="flex items-start gap-1.5 pt-1 text-caption">
          <Icon name="warning" className="text-danger" />
          <span className="min-w-0 wrap-break-word">
            {baseName(path)} is missing. Put it back, or pick another above.
          </span>
        </p>
      )}
    </Group>
  );
}
