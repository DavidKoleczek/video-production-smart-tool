import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Tooltip } from "@/components/ui/tooltip";
import type { Clip, Component } from "@/connection/api";
import { useAssets } from "@/features/assets/assets";
import { editSequence } from "@/features/editor/changes";
import { COMMANDS } from "@/features/editor/commands";
import {
  clearSelection,
  stepInto,
  useSequence,
} from "@/features/editor/editor";
import { setGroupClosed } from "@/features/inspector/closed";
import { CodeGroup } from "@/features/inspector/CodeGroup";
import { ContentGroups, SourceGroup } from "@/features/inspector/ContentGroups";
import { ClipEffects, type Medium } from "@/features/inspector/EffectsGroup";
import {
  takeEffectsTab,
  takeTextTab,
  textOf,
  wanted,
  wantedEffects,
} from "@/features/inspector/focus";
import { Body, Fact, Group } from "@/features/inspector/Group";
import {
  Head,
  HeadTitle,
  LabelButton,
  NameField,
} from "@/features/inspector/Head";
import {
  InspectorTabs,
  type InspectorTab,
} from "@/features/inspector/InspectorTabs";
import {
  CompositingGroup,
  CropGroup,
  TransformGroup,
} from "@/features/inspector/LayoutGroup";
import {
  changeClips,
  DEFAULT_LAYOUT,
  DEFAULT_SOUND,
  type Picked,
} from "@/features/inspector/slots";
import { SoundGroup } from "@/features/inspector/SoundGroup";
import { SpeedGroup } from "@/features/inspector/SpeedGroup";
import {
  CLIP_KIND_LABELS,
  clipSelectionSummary,
} from "@/features/inspector/summary";
import {
  availableClipTabs,
  defaultClipTab,
  nextChosenTab,
  resolveClipTab,
  type ClipTabId,
} from "@/features/inspector/tabs";
import { TimeGroup } from "@/features/inspector/TimeGroup";
import { MIXED, rounded, shared } from "@/features/inspector/values";
import { useComponents } from "@/features/library/components";
import { KIND_ICONS } from "@/features/timeline/looks";
import { useDocument } from "@/features/video/video";
import { countLabel } from "@/lib/format";
import { keysLabel } from "@/lib/keys";
import { baseName } from "@/lib/paths";
import { createStore, useStore } from "@/lib/store";
import { speedOf, updateTrack } from "@/timeline/edits";
import {
  colorOf,
  kindOf,
  nameOf,
  trackTag,
  type Known,
} from "@/timeline/labels";
import { isSame } from "@/timeline/merge";
import { endOf, lengthLabel, timecode } from "@/timeline/time";

const TAB_LABELS: Record<ClipTabId, string> = {
  content: "Content",
  video: "Video",
  audio: "Audio",
  effects: "Effects",
  clip: "Clip",
};

// User's explicit category tab choice across clip selections; null means follow each clip's natural primary tab.
const chosenTab = createStore<ClipTabId | null>(null);

/** What the parts of the inspector ask of each clip that is picked, and show what is the same for all of them. */
export type Traits = {
  /** Has a picture on screen, so a layout. */
  isSeen: boolean;
  hasSound: boolean;
  /** Plays a file that moves, or a sound. */
  hasSpeed: boolean;
  /** Plays a part of something with a length of its own, unlike a picture, or what is made as long as its clip. */
  hasPart: boolean;
};

function traitsOf(
  { clip }: Picked[number],
  known: Known,
  isAudioTrack: boolean,
): Traits {
  const kind = kindOf(clip, known);
  const asset =
    clip.content.type === "media"
      ? known.assets.get(clip.content.asset)
      : undefined;
  const plays = asset === undefined || asset.kind !== "image";
  return {
    isSeen: !isAudioTrack && kind !== "audio",
    hasSound:
      clip.content.type === "sequence" ||
      (clip.content.type === "media" &&
        (asset === undefined || asset.has_audio || asset.kind === "audio")),
    hasSpeed: clip.content.type === "media" && plays,
    hasPart:
      clip.content.type === "generated" ? clip.content.length !== null : plays,
  };
}

/** The component all of the clips are made by; undefined when they are not of one. */
function componentOf(
  picked: Picked,
  components: Map<string, Component>,
): Component | undefined {
  const refs = new Set(
    picked.map(({ clip }) =>
      clip.content.type === "generated" ? clip.content.component : null,
    ),
  );
  const [ref] = refs;
  return refs.size === 1 && ref ? components.get(ref) : undefined;
}

function clipSubtitle(
  clip: Clip,
  shownName: string,
  known: Known,
  component: Component | undefined,
): string {
  const parts: string[] = [];
  if (clip.content.type === "media") {
    parts.push(baseName(clip.content.asset));
  } else if (clip.content.type === "generated") {
    if (component && component.title !== shownName) {
      parts.push(component.title);
    }
  } else {
    const nested = known.document.sequences[clip.content.sequence];
    parts.push(
      nested
        ? countLabel(Object.keys(nested.clips).length, "clip")
        : "Missing sequence",
    );
  }
  parts.push(timecode(clip.start, known.document.fps));
  parts.push(lengthLabel(clip.duration));
  const speed = speedOf(clip);
  if (speed !== 1) {
    parts.push(`${rounded(speed, 2)}x`);
  }
  return parts.join(" · ");
}

function missingIssue(
  picked: Picked,
  known: Known,
): { message: string; canPickFile: boolean } | null {
  if (picked.length === 1) {
    const { content } = picked[0].clip;
    if (content.type === "media" && !known.assets.has(content.asset)) {
      return {
        message: `${baseName(content.asset)} is missing.`,
        canPickFile: true,
      };
    }
    if (
      content.type === "sequence" &&
      !(content.sequence in known.document.sequences)
    ) {
      return {
        message: "Its sequence is gone.",
        canPickFile: false,
      };
    }
    if (
      content.type === "generated" &&
      !known.components.has(content.component)
    ) {
      return {
        message: `${content.component} is not installed.`,
        canPickFile: false,
      };
    }
    return null;
  }
  const missingFiles = picked.filter(
    ({ clip }) =>
      clip.content.type === "media" && !known.assets.has(clip.content.asset),
  );
  if (missingFiles.length > 0) {
    return {
      message: `${countLabel(missingFiles.length, "clip")} missing source file.`,
      canPickFile: picked.every(({ clip }) => clip.content.type === "media"),
    };
  }
  return null;
}

/** One clip or several: everything that can be set on all of them. */
export function ClipsPart({ ids }: { ids: string[] }) {
  const sequence = useSequence();
  const { assets } = useAssets();
  const { components } = useComponents();
  const document = useDocument();
  const stickyTab = useStore(chosenTab);
  const textFocus = useStore(wanted);
  const effectsFocus = useStore(wantedEffects);

  const known: Known = { document, assets, components };
  const picked: Picked = ids
    .filter((id) => id in sequence.clips)
    .map((id) => ({ id, clip: sequence.clips[id] }));
  const trackOf = (clip: Clip) =>
    sequence.tracks.find(({ id }) => id === clip.track);
  const traits = picked.map((each) =>
    traitsOf(each, known, trackOf(each.clip)?.kind === "audio"),
  );
  const all = (trait: keyof Traits) =>
    picked.length > 0 && traits.every((each) => each[trait]);
  const hasVideo = all("isSeen");
  const hasAudio = all("hasSound");
  const hasSpeed = all("hasSpeed");
  const effectsOn: Medium[] = [
    ...(hasVideo ? (["picture"] as const) : []),
    ...(hasAudio ? (["sound"] as const) : []),
  ];
  const component = componentOf(picked, components);
  const capabilities = {
    hasContent: component !== undefined,
    hasVideo,
    hasAudio,
    hasEffects: effectsOn.length > 0,
  };
  const available = availableClipTabs(capabilities);
  const fallback = defaultClipTab(capabilities);
  const activeTab = resolveClipTab(available, fallback, stickyTab);

  const singleId = picked.length === 1 ? picked[0].id : null;

  // Double-clicking text on the stage or timeline opens Content and expands its group so the input can take focus.
  useEffect(() => {
    if (!textFocus || singleId === null || !component) {
      return;
    }
    if (takeTextTab(singleId)) {
      const words = textOf(component.params);
      if (words) {
        setGroupClosed(`${component.ref} ${words.group ?? ""}`, false);
      }
      chosenTab.set(nextChosenTab("content", fallback));
    }
  }, [textFocus, singleId, component, fallback]);

  // Applying an effect from the library switches to Effects so the newly added controls appear right away.
  useEffect(() => {
    if (!effectsFocus || !effectsOn.length) {
      return;
    }
    if (takeEffectsTab(ids)) {
      chosenTab.set(nextChosenTab("effects", fallback));
    }
  }, [effectsFocus, ids, effectsOn.length, fallback]);

  if (picked.length === 0) {
    return null;
  }

  const [first] = picked;
  const isOne = picked.length === 1;
  const lockedTracks = [
    ...new Set(
      picked
        .map(({ clip }) => trackOf(clip))
        .filter((track) => track?.locked)
        .map((track) => track!.id),
    ),
  ];
  const isLocked = lockedTracks.length > 0;
  const issue = missingIssue(picked, known);

  const firstKind = kindOf(first.clip, known);
  const firstTrack = trackOf(first.clip);
  const shownColors = picked.map(({ clip }) =>
    colorOf(clip, trackOf(clip), known),
  );
  const sharedShown = shared(shownColors);
  const sharedOwn = shared(picked.map(({ clip }) => clip.color));
  const hasOwnColor = picked.some(({ clip }) => clip.color !== null);
  const firstShownName = nameOf(first.clip, known);
  const nestedId =
    isOne && first.clip.content.type === "sequence"
      ? first.clip.content.sequence
      : null;
  const nestedSequence =
    nestedId !== null ? document.sequences[nestedId] : undefined;

  const speedOrStepModified = picked.some(({ clip }) => {
    const { content } = clip;
    if (content.type === "media") {
      return content.speed !== 1 || content.loop || content.step !== null;
    }
    if (content.type === "generated") {
      return content.step !== null;
    }
    return false;
  });
  const videoModified =
    hasVideo &&
    (picked.some(({ clip }) => !isSame(clip.layout, DEFAULT_LAYOUT)) ||
      speedOrStepModified);
  const audioModified =
    hasAudio &&
    (picked.some(({ clip }) => !isSame(clip.sound, DEFAULT_SOUND)) ||
      (!hasVideo && speedOrStepModified));
  const effectCount = isOne ? first.clip.effects.length : 0;
  const multiHasEffects =
    !isOne && picked.some(({ clip }) => clip.effects.length > 0);

  const tabs: InspectorTab<ClipTabId>[] = available.map((tabId) => ({
    id: tabId,
    label: TAB_LABELS[tabId],
    count: tabId === "effects" && isOne ? effectCount : undefined,
    changed:
      (tabId === "video" && videoModified) ||
      (tabId === "audio" && audioModified) ||
      (tabId === "effects" && multiHasEffects),
  }));

  const unlockTracks = () =>
    editSequence("Unlock track", (before) =>
      lockedTracks.reduce(
        (current, trackId) => updateTrack(current, trackId, { locked: false }),
        before,
      ),
    );

  return (
    <>
      <Head
        icon={isOne ? KIND_ICONS[firstKind] : "layers"}
        kind={isOne ? CLIP_KIND_LABELS[firstKind] : "Selection"}
        tone={
          isOne
            ? firstKind === "missing"
              ? "danger"
              : shownColors[0]
            : "accent"
        }
        tag={
          isOne && firstTrack
            ? trackTag(firstTrack, sequence.tracks)
            : undefined
        }
        status={isOne && !first.clip.enabled ? "Off" : undefined}
        subtitle={
          isOne
            ? clipSubtitle(first.clip, firstShownName, known, component)
            : clipSelectionSummary(
                picked.map(({ clip }) => kindOf(clip, known)),
                picked.map(({ clip }) => {
                  const track = trackOf(clip);
                  return track ? trackTag(track, sequence.tracks) : "";
                }),
              )
        }
        onClear={clearSelection}
        aside={
          <>
            {nestedSequence && nestedId !== null && (
              <Tooltip content={`Open ${nestedSequence.name ?? nestedId}`}>
                <Button
                  size="sm"
                  onClick={() => stepInto(nestedId)}
                  className="gap-1 px-1.5"
                >
                  <Icon name="layers" className="size-3.5" />
                  Open
                </Button>
              </Tooltip>
            )}
            <LabelButton
              shown={sharedShown === MIXED ? null : sharedShown}
              own={sharedOwn === MIXED ? null : sharedOwn}
              hasOwn={hasOwnColor}
              onChange={(color) =>
                changeClips(picked, "Change label", (clip) => ({
                  ...clip,
                  color,
                }))
              }
            />
            <EnableButton picked={picked} />
          </>
        }
      >
        {isOne ? (
          <NameField
            label="Name of the clip"
            value={first.clip.name ?? ""}
            placeholder={nameOf({ ...first.clip, name: null }, known)}
            onChange={(name) =>
              changeClips(
                picked,
                "Rename clip",
                (clip) => ({ ...clip, name: name || null }),
                "name",
              )
            }
          />
        ) : (
          <HeadTitle>{countLabel(picked.length, "clip")}</HeadTitle>
        )}
      </Head>
      {isLocked && (
        <div className="flex shrink-0 items-center gap-1.5 border-b border-line bg-field px-3 py-1.5 text-caption text-ink-muted">
          <Icon name="lock" className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1">
            {isOne
              ? "Its track is locked."
              : "Some clips are on a locked track."}
          </span>
          <Button
            size="sm"
            variant="secondary"
            onClick={unlockTracks}
            className="h-5 px-2 text-caption"
          >
            Unlock
          </Button>
        </div>
      )}
      {issue && activeTab !== "clip" && (
        <div className="flex shrink-0 items-center gap-1.5 border-b border-line bg-danger-soft px-3 py-1.5 text-caption text-danger">
          <Icon name="warning" className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{issue.message}</span>
          {issue.canPickFile && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => chosenTab.set(nextChosenTab("clip", fallback))}
              className="h-5 px-2 text-caption"
            >
              Replace
            </Button>
          )}
        </div>
      )}
      {tabs.length > 1 && (
        <InspectorTabs
          label="Clip sections"
          value={activeTab}
          tabs={tabs}
          onChange={(next) => chosenTab.set(nextChosenTab(next, fallback))}
        />
      )}
      {/* What is typed or open for one clip is not for the next. */}
      <Body key={`${ids.join()}:${activeTab}`} inert={isLocked && isOne}>
        {activeTab === "content" && component && (
          <ContentGroups picked={picked} component={component} />
        )}
        {activeTab === "video" && hasVideo && (
          <>
            <TransformGroup picked={picked} />
            <CompositingGroup picked={picked} />
            <CropGroup picked={picked} />
            <SpeedGroup picked={picked} isSeen={hasVideo} hasSpeed={hasSpeed} />
          </>
        )}
        {activeTab === "audio" && hasAudio && (
          <>
            <SoundGroup picked={picked} />
            {!hasVideo && (
              <SpeedGroup picked={picked} isSeen={false} hasSpeed={hasSpeed} />
            )}
          </>
        )}
        {activeTab === "effects" && effectsOn.length > 0 && (
          <ClipEffects picked={picked} on={effectsOn} standalone />
        )}
        {activeTab === "clip" && (
          <>
            {isOne ? (
              <TimeGroup
                id={first.id}
                clip={first.clip}
                hasPart={traits[0].hasPart}
              />
            ) : (
              <Several
                picked={picked}
                hasMore={hasVideo || hasAudio || hasSpeed}
              />
            )}
            <SourceGroup picked={picked} known={known} />
            {component && <CodeGroup picked={picked} component={component} />}
          </>
        )}
      </Body>
    </>
  );
}

function EnableButton({ picked }: { picked: Picked }) {
  const { label, keys, run } = COMMANDS.toggleEnabled;
  const on = picked.some(({ clip }) => clip.enabled);
  return (
    <Tooltip content={on ? "Turn off" : "Turn on"} keys={keysLabel(keys[0])}>
      <Button
        size="sm"
        icon
        aria-label={label}
        aria-pressed={!on}
        onClick={run}
      >
        <Icon name={on ? "eye" : "eye-off"} />
      </Button>
    </Tooltip>
  );
}

/** Where several clips are, taken together. */
function Several({
  picked,
  hasMore,
}: {
  picked: Picked;
  /** Whether there is anything to set on all of them. */
  hasMore: boolean;
}) {
  const { fps } = useDocument();
  const from = Math.min(...picked.map(({ clip }) => clip.start));
  const to = Math.max(...picked.map(({ clip }) => endOf(clip)));
  return (
    <Group name="Time">
      <Fact label="From">{timecode(from, fps)}</Fact>
      <Fact label="To">{timecode(to, fps)}</Fact>
      <Fact label="Span">{lengthLabel(to - from)}</Fact>
      {!hasMore && (
        <p className="pt-0.5 text-caption text-ink-muted">
          Pictures and sounds have nothing to set in common. Pick clips of one
          kind to change them together.
        </p>
      )}
    </Group>
  );
}
