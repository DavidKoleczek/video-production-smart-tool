import { Markdown } from "@/components/ui/markdown";
import { useFiles } from "@/features/assets/assets";
import { REFERENCES } from "@/features/assets/tree";
import { openPlace } from "@/features/chat/opening";
import { placeOf } from "@/features/chat/places";
import { video } from "@/features/video/video";
import { useStore } from "@/lib/store";

/** What an agent wrote in a chat, with its links to what the app has opening there. */
export function AgentText({
  children,
  className,
}: {
  children: string;
  className?: string;
}) {
  const directory = useStore(video, (open) => open!.directory);
  const { linked } = useFiles(REFERENCES);
  return (
    <Markdown
      className={className}
      openerOf={(href) => {
        const place = placeOf(href, directory, linked);
        return place && (() => openPlace(place));
      }}
    >
      {children}
    </Markdown>
  );
}
