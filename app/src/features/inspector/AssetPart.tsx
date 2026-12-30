import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Notice } from "@/components/ui/notice";
import type { Asset } from "@/connection/api";
import { useAssets, useFile, useUses } from "@/features/assets/assets";
import { KIND_ICONS } from "@/features/assets/looks";
import { showAsset } from "@/features/assets/organize";
import { REFERENCES, topOf } from "@/features/assets/tree";
import { clearSelection } from "@/features/editor/editor";
import { goTo, referenceTo } from "@/features/feedback/references";
import { Body, Fact, Group } from "@/features/inspector/Group";
import { Head, HeadTitle } from "@/features/inspector/Head";
import { ASSET_KIND_LABELS } from "@/features/inspector/summary";
import { useComponents } from "@/features/library/components";
import { useDocument, useOpenedVideo } from "@/features/video/video";
import { sizeLabel } from "@/lib/format";
import { fileManager } from "@/lib/machine";
import { baseName, folderOf } from "@/lib/paths";
import { nameOf } from "@/timeline/labels";
import { lengthLabel, timecode } from "@/timeline/time";

const KINDS: Record<Asset["kind"], string> = {
  video: "Video",
  image: "Picture",
  audio: "Sound",
  other: "Other",
};

function assetSubtitle(path: string, asset: Asset | undefined): string {
  const parts: string[] = [folderOf(path)];
  if (!asset) {
    parts.push("Missing");
  } else if (asset.width !== null && asset.height !== null) {
    parts.push(`${asset.width} × ${asset.height}`);
  } else if (asset.duration !== null) {
    parts.push(lengthLabel(asset.duration));
  }
  return parts.join(" · ");
}

/** A file of the video, or a reference: what it is, and where it plays. */
export function AssetPart({ path }: { path: string }) {
  const asset = useFile(path);
  const { directory } = useOpenedVideo();
  return (
    <>
      <Head
        icon={asset ? KIND_ICONS[asset.kind] : "warning"}
        kind={asset ? ASSET_KIND_LABELS[asset.kind] : "Missing file"}
        tone={asset ? "neutral" : "danger"}
        subtitle={assetSubtitle(path, asset)}
        onClear={clearSelection}
      >
        <HeadTitle>{baseName(path)}</HeadTitle>
      </Head>
      <Body key={path}>
        <Group name="File">
          {asset ? (
            <>
              <Facts asset={asset} />
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void showAsset(path)}
                className="mt-1"
              >
                <Icon name="folder" />
                Open in {fileManager(directory)}
              </Button>
            </>
          ) : (
            <Notice title="The file is gone.">
              Put it back in {folderOf(path)}, or pick another.
            </Notice>
          )}
        </Group>
        {topOf(path) !== REFERENCES && <Uses path={path} />}
      </Body>
    </>
  );
}

function Facts({ asset }: { asset: Asset }) {
  const { fps } = useDocument();
  const { kind, width, height, duration, has_audio, size_bytes, path } = asset;
  return (
    <>
      <Fact label="Kind">{KINDS[kind]}</Fact>
      {width !== null && height !== null && (
        <Fact label="Frame">
          {width} × {height}
        </Fact>
      )}
      {duration !== null && (
        <Fact label="Length">{timecode(duration, fps)}</Fact>
      )}
      {asset.fps !== null && (
        <Fact label="Frame rate">{Number(asset.fps.toFixed(3))} fps</Fact>
      )}
      {kind === "video" && (
        <Fact label="Sound">{has_audio ? "Yes" : "None"}</Fact>
      )}
      <Fact label="Size">{sizeLabel(size_bytes)}</Fact>
      <Fact label="Folder">{folderOf(path)}</Fact>
    </>
  );
}

/** The clips that play a file, each of which goes to it. */
function Uses({ path }: { path: string }) {
  const { assets } = useAssets();
  const { components } = useComponents();
  const document = useDocument();
  const uses = useUses().get(path) ?? [];
  const { fps, sequences, main } = document;
  return (
    <Group
      id="Uses"
      name="Used in timeline"
      badge={uses.length > 0 ? `${uses.length}x` : undefined}
    >
      {uses.length === 0 && (
        <p className="text-caption text-ink-muted">Not on the timeline yet.</p>
      )}
      <ul className="-mx-1.5">
        {uses.map(({ sequence, clip: id, from, to }) => {
          const there = sequences[sequence];
          const clip = there.clips[id];
          return (
            <li key={`${sequence}/${id}`}>
              <button
                type="button"
                title={`Plays ${timecode(from, fps)} to ${timecode(to, fps)} of the file`}
                onClick={() => {
                  const reference = referenceTo("clips", id, there);
                  if (reference) {
                    goTo({ ...reference, sequence });
                  }
                }}
                className="flex h-7 w-full cursor-default items-center gap-2 rounded-sm px-1.5 text-left hover:bg-hover focus-visible:focus-ring focus-visible:outline-none"
              >
                <span className="min-w-0 flex-1 truncate text-label">
                  {nameOf(clip, { document, assets, components })}
                  {sequence !== main && (
                    <span className="text-ink-muted">
                      {" "}
                      in {there.name ?? sequence}
                    </span>
                  )}
                </span>
                <span className="mono-annotation text-ink-muted">
                  {timecode(clip.start, fps)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Group>
  );
}
