import { SettingsMenu } from "@/features/settings/SettingsMenu";
import { WorkspacePicker } from "@/features/workspaces/WorkspacePicker";
import { AppMark, Wordmark } from "@/shell/Wordmark";

/** Picking a workspace, in place of everything else, until the app shows one. */
export function FirstStep() {
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-canvas text-ink">
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-line bg-panel pr-2 pl-3">
        <h1 className="flex shrink-0 items-center gap-2">
          <AppMark />
          <Wordmark />
        </h1>
        <span className="flex-1" />
        <SettingsMenu />
      </header>
      <main className="flex min-h-0 flex-1 justify-center overflow-y-auto px-4 py-16">
        <section
          aria-labelledby="choose-workspace"
          className="w-full max-w-110"
        >
          <h2 id="choose-workspace" className="text-title">
            Choose a workspace
          </h2>
          <p className="mt-1 mb-4 text-ink-muted">
            Your project's top-level folder. Videos made together live side by
            side in its .video-production folder.
          </p>
          <WorkspacePicker />
        </section>
      </main>
    </div>
  );
}
