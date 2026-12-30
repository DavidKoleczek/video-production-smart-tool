import type {
  Asset,
  ChosenFiles,
  Draft,
  Reference,
  VideoDocument,
  VideoViewState,
  ViewTools,
} from "@/connection/api.gen";
import { AppError } from "@/connection/errors";
import { answered } from "@/connection/online";

// What the server takes and returns is written from its own tools, so a call here cannot name what it does not have.
export type * from "@/connection/api.gen";

// What a call fails with when the app no longer shows the workspace this page does.
const WORKSPACE_LOST: ReadonlySet<string | null> = new Set([
  "workspace-changed",
  "no-workspace",
  "no-such-workspace",
]);

// The workspace this page shows, which every call names, so the server refuses one sent as the app switched rather
// than make it in the other workspace; null before one is picked.
let shown: string | null = null;
let lost: () => void = () => {};

/** Name `workspace` in every call from now on. */
export function showWorkspace(workspace: string | null) {
  shown = workspace;
}

/** Call `listener` whenever a call finds the app shows another workspace, none, or one whose folder is gone. */
export function onWorkspaceLost(listener: () => void) {
  lost = listener;
}

async function failure(response: Response): Promise<AppError> {
  const { message, reason } = (await response.json().catch(() => ({}))) as {
    message?: string;
    reason?: string | null;
  };
  if (WORKSPACE_LOST.has(reason ?? null)) {
    lost();
  }
  return new AppError(
    message ?? `The server answered with status ${response.status}.`,
    reason ?? null,
  );
}

/** Call one of the tools the server has for the app, with what it takes, for what it returns. */
export async function callTool<Name extends keyof ViewTools>(
  name: Name,
  args: ViewTools[Name]["arguments"],
): Promise<ViewTools[Name]["result"]> {
  const response = await answered(
    fetch(`/api/${name}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        shown === null ? args : { ...args, workspace: shown },
      ),
    }),
  );
  if (!response.ok) {
    throw await failure(response);
  }
  return (await response.json()) as ViewTools[Name]["result"];
}

/** Send up a file for a message about a video, and return where it is on the computer the app runs on. */
export async function uploadAttachment(
  video: string,
  file: File,
): Promise<string> {
  const query = new URLSearchParams({
    workspace: shown ?? "",
    video,
    name: file.name,
  });
  const response = await answered(
    fetch(`/api/attachment?${query}`, { method: "PUT", body: file }),
  );
  if (!response.ok) {
    throw await failure(response);
  }
  const { paths } = (await response.json()) as ChosenFiles;
  return paths[0];
}

/** Where a file the app offers to attach is to be played from. */
export const attachmentUrl = (path: string): string =>
  `/api/attachment?${new URLSearchParams({ workspace: shown ?? "", path })}`;

/** Where a picture of such a file is, `height` pixels high. */
export const attachmentPictureUrl = (
  video: string,
  path: string,
  height: number,
): string =>
  `/api/attachment-picture?${new URLSearchParams({ workspace: shown ?? "", video, path, height: `${height}` })}`;

/** Copy a file the person dropped into a video's `folder`, telling how much of it has gone, from 0 to 1. */
export function uploadAsset(
  video: string,
  folder: string,
  file: File,
  onProgress: (sent: number) => void,
): Promise<Asset> {
  const query = new URLSearchParams({
    workspace: shown ?? "",
    video,
    folder,
    name: file.name,
  });
  // `fetch` does not say how far an upload has come.
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", `/api/upload?${query}`);
    request.upload.onprogress = ({ loaded, total }) =>
      onProgress(total > 0 ? loaded / total : 0);
    request.onload = () => {
      const response = new Response(request.responseText, {
        status: request.status,
      });
      if (response.ok) {
        void response.json().then(resolve, reject);
      } else {
        void failure(response).then(reject);
      }
    };
    request.onerror = () =>
      reject(new AppError(`${file.name} could not be sent.`, "unreachable"));
    request.send(file);
  });
}

/** Save a document, a view, or a draft as the page goes away, when there is no time left for an answer. */
export function saveOnLeave(
  name: "save_video" | "save_view" | "save_draft" | "save_marked",
  args: { video: string } & (
    | { document: VideoDocument; base: VideoDocument }
    | { view: VideoViewState }
    | { chat: string | null; draft: Draft }
    | { frames: Reference[] }
  ),
) {
  const body = JSON.stringify({ ...args, workspace: shown });
  // The browser refuses to keep a request alive that is larger than this.
  const keepalive = body.length < 60_000;
  void fetch(`/api/${name}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive,
  }).catch(() => {});
}
