import { callTool, uploadAttachment } from "@/connection/api";
import { describe } from "@/connection/errors";
import { readDrop } from "@/features/assets/drops";
import { shownChat } from "@/features/chat/chats";
import { say } from "@/features/editor/ui";
import {
  changeDraftOf,
  type Attached,
  type Written,
} from "@/features/feedback/draft";
import { video } from "@/features/video/video";
import { machineName } from "@/lib/paths";

const withFiles =
  (change: (files: Attached[]) => Attached[]) =>
  (written: Written): Written => ({ ...written, files: change(written.files) });

let uploads = 0;

/** Attach files that are not on this computer's disk for all the page knows, such as those dropped or pasted. */
export async function attachFiles(files: File[]): Promise<void> {
  const id = video.get()?.id;
  const chat = shownChat();
  if (!id) {
    return;
  }
  const sent = files.map((file) => ({
    file,
    id: `upload-${(uploads += 1)}`,
  }));
  changeDraftOf(
    chat,
    withFiles((before) => [
      ...before,
      ...sent.map(({ id, file }) => ({
        id,
        name: file.name,
        path: null,
        error: null,
      })),
    ]),
  );
  for (const each of sent) {
    let change: Partial<Attached>;
    try {
      const path = await uploadAttachment(id, each.file);
      change = { id: path, path };
    } catch (cause) {
      change = { error: describe(cause) };
    }
    if (video.get()?.id !== id) {
      return;
    }
    changeDraftOf(
      chat,
      withFiles((before) =>
        before.map((file) =>
          file.id === each.id ? { ...file, ...change } : file,
        ),
      ),
    );
  }
}

/** Attach the files of a drop. Call it in the drop's handler, as `readDrop` says. */
export async function attachDropped(transfer: DataTransfer): Promise<void> {
  const { folders, files } = await readDrop(transfer);
  if (folders.length > 0) {
    say(`${folders[0]} is a folder. Attach the files in it instead.`);
  }
  // One in a folder is by its path from it.
  await attachFiles(
    files.filter(({ path }) => !path.includes("/")).map(({ file }) => file),
  );
}

/** Attach files that are on this computer, each once. */
export function attachPaths(paths: string[]) {
  changeDraftOf(
    shownChat(),
    withFiles((before) => [
      ...before,
      ...paths
        .filter((path) => !before.some((file) => file.path === path))
        .map((path) => ({
          id: path,
          name: machineName(path),
          path,
          error: null,
        })),
    ]),
  );
}

export const detach = (id: string) =>
  changeDraftOf(
    shownChat(),
    withFiles((before) => before.filter((file) => file.id !== id)),
  );

/** Ask the person for files to attach, in the computer's own dialog. */
export async function attachChosen(): Promise<void> {
  const { paths } = await callTool("choose_attachments", {});
  attachPaths(paths);
}
