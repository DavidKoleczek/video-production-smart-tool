import { Icon, type IconName } from "@/components/ui/icon";
import { LoadingMark } from "@/components/ui/loading-mark";
import { attachmentPictureUrl } from "@/connection/api";
import { RemoveButton } from "@/features/feedback/ReferenceChips";
import { useOpenedVideo } from "@/features/video/video";
import { machineName } from "@/lib/paths";
import { cn } from "@/lib/utils";

const PICTURE_HEIGHT = 48;
const PICTURE = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;
const FOOTAGE = /\.(mp4|mov|m4v|webm|mkv|avi)$/i;
const SOUND = /\.(mp3|wav|flac|ogg|oga|opus|m4a|aac)$/i;

const iconOf = (name: string): IconName =>
  FOOTAGE.test(name) ? "film" : SOUND.test(name) ? "waveform" : "file";

/** A file that goes with a message, by its name, with a picture of one that is a picture or footage. */
export function AttachedChip({
  name,
  path,
  error = null,
  onRemove,
}: {
  name: string;
  /** Where it is on the computer; null while it is still on its way up. */
  path: string | null;
  error?: string | null;
  onRemove?: () => void;
}) {
  const { id } = useOpenedVideo();
  const hasPicture =
    path !== null && (PICTURE.test(name) || FOOTAGE.test(name));
  return (
    <span
      title={error ? `${name} was not attached. ${error}` : (path ?? name)}
      className={cn(
        "inline-flex h-6 max-w-48 min-w-0 items-stretch overflow-hidden rounded-sm border bg-panel text-ink",
        error
          ? "border-danger text-danger"
          : onRemove
            ? "border-line-control"
            : "border-line",
      )}
    >
      <span className="grid w-6 shrink-0 place-items-center text-ink-muted">
        {error ? (
          <Icon name="warning" className="text-danger" />
        ) : path === null ? (
          <LoadingMark size={8} />
        ) : hasPicture ? (
          <img
            src={attachmentPictureUrl(id, path, PICTURE_HEIGHT)}
            alt=""
            className="size-full object-cover"
          />
        ) : (
          <Icon name={iconOf(name)} />
        )}
      </span>
      <span className="truncate px-1.5 text-label leading-5.5">{name}</span>
      {onRemove && <RemoveButton name={name} onClick={onRemove} />}
    </span>
  );
}

/** What was attached to a message that was sent, each by its path in the video's folder, or its whole path. */
export function AttachedFiles({ files }: { files: string[] }) {
  const { directory } = useOpenedVideo();
  return files.map((file) => (
    <AttachedChip
      key={file}
      name={machineName(file)}
      path={/^([a-z]:)?[\\/]/i.test(file) ? file : `${directory}/${file}`}
    />
  ));
}
