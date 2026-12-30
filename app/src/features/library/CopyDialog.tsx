import { useRef, useState, type FormEvent, type RefObject } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/field";
import type { Component } from "@/connection/api";
import { look } from "@/features/library/browse";
import { copyComponent } from "@/features/library/components";

function CopyForm({
  component,
  field,
  onClose,
}: {
  component: Component;
  field: RefObject<HTMLInputElement | null>;
  onClose: () => void;
}) {
  const [name, setName] = useState(
    `My ${component.title.charAt(0).toLowerCase()}${component.title.slice(1)}`,
  );
  const [making, setMaking] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setMaking(true);
    const ref = await copyComponent(component.ref, name.trim());
    if (ref) {
      look({ kind: component.kind, query: "", picked: ref });
    }
    onClose();
  };
  return (
    <form onSubmit={(event) => void submit(event)} className="contents">
      <div className="flex flex-col gap-4 px-5 py-4">
        <p>
          The copy goes in this video's folder. You or an agent can change its
          code there, and the one it came from stays as it is.
        </p>
        <div>
          <Label htmlFor="copy-name">Name</Label>
          <Input
            id="copy-name"
            ref={field}
            value={name}
            onFocus={(event) => event.target.select()}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
      </div>
      <DialogFooter className="justify-end">
        <Button size="lg" onClick={onClose}>
          Cancel
        </Button>
        <Button
          size="lg"
          variant="primary"
          type="submit"
          disabled={making || name.trim() === ""}
        >
          Make a copy
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Asks what to call a copy of a component, which is then the video's own to change. */
export function CopyDialog({
  component,
  onClose,
}: {
  /** What to copy; the dialog is closed while null. */
  component: Component | null;
  onClose: () => void;
}) {
  // What it asked last, which it keeps showing while it closes.
  const [last, setLast] = useState(component);
  if (component !== null && component !== last) {
    setLast(component);
  }
  const field = useRef<HTMLInputElement>(null);
  return (
    <Dialog
      open={component !== null}
      onOpenChange={(open) => !open && onClose()}
    >
      <DialogContent
        title={`Make your own ${last?.title.toLowerCase() ?? ""}`}
        initialFocus={field}
        className="max-w-100"
      >
        {last && (
          <CopyForm
            key={last.ref}
            component={last}
            field={field}
            onClose={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
