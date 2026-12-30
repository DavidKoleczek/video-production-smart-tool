import { callTool } from "@/connection/api";
import { describe } from "@/connection/errors";
import type { ModelsOfKind } from "@/features/settings/mediaChoice";
import { updateSettings } from "@/features/settings/settings";
import { createStore } from "@/lib/store";

type Offered = {
  /** Null until read. */
  kinds: ModelsOfKind[] | null;
  /** Whether it is known which are set up. */
  isChecked: boolean;
  problem: string | null;
};

export const mediaModels = createStore<Offered>({
  kinds: null,
  isChecked: false,
  problem: null,
});
let checking = false;

const isAllSetUp = ({ kinds, isChecked }: Offered): boolean =>
  isChecked &&
  kinds !== null &&
  kinds.every(({ models }) => models.every(({ problem }) => problem === null));

/** Read the models, and then which are set up, which takes seconds. That is looked at again until all are. */
export async function loadMediaModels(): Promise<void> {
  if (checking || isAllSetUp(mediaModels.get())) {
    return;
  }
  checking = true;
  try {
    if (mediaModels.get().kinds === null) {
      const { kinds } = await callTool("list_media_models", { checked: false });
      mediaModels.set({ kinds, isChecked: false, problem: null });
    }
    const { kinds } = await callTool("list_media_models", { checked: true });
    mediaModels.set({ kinds, isChecked: true, problem: null });
  } catch (cause) {
    mediaModels.set((current) => ({ ...current, problem: describe(cause) }));
  } finally {
    checking = false;
  }
}

/** Have agents make things of a kind with a model unless they are asked for another. */
export const pickMediaModel = (kind: ModelsOfKind["kind"], id: string) =>
  updateSettings((current) => ({
    ...current,
    media_models: { ...current.media_models, [kind]: id },
  }));
