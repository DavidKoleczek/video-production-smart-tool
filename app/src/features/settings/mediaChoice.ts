import type { MediaModels } from "../../connection/api.gen.ts";

export type ModelsOfKind = MediaModels["kinds"][number];
type MediaModel = ModelsOfKind["models"][number];

/** The model that is used for a kind: the one that is picked, while it is offered, or else the tool's own choice. */
export const modelIn = (
  { models, default: first }: ModelsOfKind,
  picked: string | undefined,
): MediaModel | null =>
  models.find(({ id }) => id === picked) ??
  models.find(({ id }) => id === first) ??
  null;

/** What a model is called where its provider is not beside it. */
export const fullName = ({ provider, label }: MediaModel): string =>
  label === null ? provider : `${provider}, ${label}`;
