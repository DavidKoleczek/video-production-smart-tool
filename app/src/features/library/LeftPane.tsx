import { Segmented } from "@/components/ui/segmented";
import { FilterButton } from "@/features/assets/FileControls";
import { FilesPane } from "@/features/assets/FilesPane";
import { REFERENCES, TOP } from "@/features/assets/tree";
import { useActivity } from "@/features/chat/activity";
import { ChatList } from "@/features/chat/ChatList";
import { leftPane } from "@/features/editor/ui";
import { LibraryPane } from "@/features/library/LibraryPane";
import { useWorkspaceMode } from "@/features/plan/store";
import { useStore } from "@/lib/store";

/** The left pane: the open video's own files, its references, the components it can use, and the chats about it. */
export function LeftPane() {
  const shown = useStore(leftPane);
  const mode = useWorkspaceMode();
  const hideLibrary = mode === "plan";
  const active = hideLibrary && shown === "library" ? "files" : shown;
  const { runs } = useActivity();
  const isWorkedOn = runs.some(({ status }) => status === "running");
  const options = [
    { value: "files" as const, label: "Files" },
    { value: "refs" as const, label: "Refs" },
    ...(!hideLibrary ? [{ value: "library" as const, label: "Library" }] : []),
    {
      value: "chats" as const,
      label: "Chats",
      working: isWorkedOn && active !== "chats",
    },
  ];
  return (
    <>
      <header className="flex h-9 shrink-0 items-center gap-1 border-b border-line px-1.5">
        <Segmented
          label="Show"
          size="sm"
          className="*:px-1.5"
          value={active}
          onChange={leftPane.set}
          options={options}
        />
        <span className="flex-1" />
        {active === "files" && <FilterButton top={TOP} />}
        {active === "refs" && <FilterButton top={REFERENCES} />}
      </header>
      {active === "files" ? (
        <FilesPane key={TOP} top={TOP} />
      ) : active === "refs" ? (
        <FilesPane key={REFERENCES} top={REFERENCES} />
      ) : active === "library" ? (
        <LibraryPane />
      ) : (
        <ChatList />
      )}
    </>
  );
}
