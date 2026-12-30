import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Notice } from "@/components/ui/notice";
import { Select } from "@/components/ui/select";
import { Tooltip } from "@/components/ui/tooltip";
import {
  fullName,
  modelIn,
  type ModelsOfKind,
} from "@/features/settings/mediaChoice";
import {
  loadMediaModels,
  mediaModels,
  pickMediaModel,
} from "@/features/settings/mediaModels";
import { useSettings } from "@/features/settings/settings";
import { useStore } from "@/lib/store";

const LABELS: Record<ModelsOfKind["kind"], string> = {
  image: "Make images with",
  "sound-effect": "Make sound effects with",
};

/** The models agents make things with unless a request names another, one for each kind of thing. */
export function MediaModelFields() {
  const { kinds, isChecked, problem } = useStore(mediaModels);
  const picked = useSettings().settings.media_models;

  useEffect(() => void loadMediaModels(), []);

  return (
    <>
      {kinds?.map((offered) => {
        const { kind, models, setup } = offered;
        const model = modelIn(offered, picked?.[kind]);
        return (
          <div key={kind} className="px-2 pb-2.5">
            <div className="mb-1 flex h-6 items-center justify-between">
              <p className="text-label text-ink-muted">{LABELS[kind]}</p>
              <Tooltip content="Set up providers">
                <Button
                  size="sm"
                  icon
                  aria-label={`Set up providers, ${LABELS[kind]}`}
                  render={
                    <a href={setup} target="_blank" rel="noreferrer noopener" />
                  }
                >
                  <Icon name="link-out" />
                </Button>
              </Tooltip>
            </div>
            <Select
              label={LABELS[kind]}
              value={model?.id ?? null}
              placeholder={isChecked ? "None set up" : "Checking..."}
              onChange={(id) => pickMediaModel(kind, id)}
              items={models.map((each) => ({
                value: each.id,
                label: each.label ?? "Automatic",
                picked: fullName(each),
                group: each.provider,
                disabled: each.problem ?? undefined,
              }))}
            />
            {model?.problem && (
              <Notice className="mt-1.5">{model.problem}</Notice>
            )}
          </div>
        );
      })}
      {problem && <Notice className="mx-1 mb-1">{problem}</Notice>}
    </>
  );
}
