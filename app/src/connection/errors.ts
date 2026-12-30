/** A failure from the server, with which one it was when the library named it. */
export class AppError extends Error {
  readonly reason: string | null;

  constructor(message: string, reason: string | null = null) {
    super(message);
    this.reason = reason;
  }
}

/**
 * The library's message names commands and arguments for an agent, so each failure it names is worded here for the
 * person, in the app's terms. One without a wording here shows the library's message.
 */
function worded(error: AppError): string | null {
  switch (error.reason) {
    case "no-such-workspace":
      return "That folder isn't there anymore, or isn't a folder. Pick another workspace.";
    case "no-workspace":
      return "Pick a workspace first: your project's top-level folder.";
    case "workspace-changed":
      return "The app had switched to another workspace, so that wasn't done. Try it again here.";
    case "no-such-video":
      return "That video is no longer there. It may have been moved or deleted outside the app.";
    case "name-taken":
      return "There is already a video with that name here. Pick another.";
    case "no-such-asset":
      return "That file is no longer there. It may have been moved or deleted outside the app.";
    case "no-such-file":
      return "It is no longer where it was.";
    case "in-use":
      return "Another program has it open. Close it there, then try again.";
    case "no-such-version":
      return "That version is no longer there.";
    case "no-such-window":
      return "That window is no longer open. Pick another.";
    case "window-minimized":
      return "That window is minimized and didn't open. Open it yourself, then pick it again.";
    case "no-such-microphone":
      return "That microphone is no longer connected. Pick another.";
    case "no-such-camera":
      return "That camera is no longer connected. Pick another.";
    case "microphone-unavailable":
      return "The microphone didn't work. Close other programs that use it, and check that Windows lets desktop apps use the microphone.";
    case "camera-unavailable":
      return "The camera didn't work. Close other programs that use it, and check that Windows lets desktop apps use the camera.";
    case "already-recording":
      return "A recording is already going on. Stop it first.";
    case "already-exporting":
      return "An export is already going on. Cancel it, or wait until it is done.";
    case "not-installed":
      return "No agent is installed. Install Video Production with its codex or claude extra.";
    case "already-running":
      return "The agent of this chat is still at work. Stop it first.";
    case "not-running":
      return "The agent was done already.";
    case "no-such-chat":
      return "That chat is no longer there.";
    case "not-offered":
      return "A file that was attached is no longer there. Take it off, then send again.";
    case "dialog-open":
      return "A window asking for something is already open. It may be behind another window.";
    case "unreachable":
      return "Video Production is not running. Start it again, then try again.";
    case "bad-arguments":
      return "The app and its server don't match. Reload the app and try again.";
    default:
      return null;
  }
}

/** Whether it failed since there is no such video, or none any more. */
export function isMissing(cause: unknown): boolean {
  return cause instanceof AppError && cause.reason === "no-such-video";
}

/** What went wrong, for the person. */
export function describe(cause: unknown): string {
  if (cause instanceof AppError) {
    return worded(cause) ?? cause.message;
  }
  return cause instanceof Error ? cause.message : String(cause);
}
