import { ErrorBoundary } from "@/components/ErrorBoundary";
import { useCommandKeys } from "@/features/editor/commands";
import { DeleteChatDialog } from "@/features/chat/DeleteChatDialog";
import { ExportDialog } from "@/features/exporting/ExportDialog";
import { RecordDialog } from "@/features/recording/RecordDialog";
import { DeleteVideoDialog } from "@/features/videos/DeleteVideoDialog";
import { NewVideoDialog } from "@/features/videos/NewVideoDialog";
import { NoVideo } from "@/features/videos/NoVideo";
import { video } from "@/features/video/video";
import { useStore } from "@/lib/store";
import { Editor } from "@/shell/Editor";
import { TopBar } from "@/shell/TopBar";

/** The video that is open, made anew for each one, or what there is in place of it under the same bar. */
export function VideoPage() {
  const opened = useStore(video, (current) => current?.id);
  useCommandKeys();
  return (
    <>
      {opened ? (
        <ErrorBoundary key={opened} what="The editor" className="m-4">
          <Editor />
        </ErrorBoundary>
      ) : (
        <div className="flex h-dvh flex-col overflow-hidden bg-canvas text-ink">
          <TopBar />
          <main className="grid min-h-0 flex-1 place-items-center overflow-y-auto p-6">
            <NoVideo />
          </main>
        </div>
      )}
      <NewVideoDialog />
      <DeleteVideoDialog />
      <DeleteChatDialog />
      <RecordDialog />
      <ExportDialog />
    </>
  );
}
