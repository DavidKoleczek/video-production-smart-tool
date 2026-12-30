import { Notice } from "@/components/ui/notice";
import { useFiles } from "@/features/assets/assets";
import { dismissFailures, organizing } from "@/features/assets/organize";
import type { Top } from "@/features/assets/tree";
import { useStore } from "@/lib/store";

/** What could not be done to the files, until it is dismissed or something else is done. */
export function Failures({ top }: { top: Top }) {
  const { error } = useFiles(top);
  const failures = useStore(organizing, (current) => current.failures);
  const told = [
    ...(error ? [{ what: "The files could not be read.", why: error }] : []),
    ...failures,
  ];
  return (
    told.length > 0 && (
      <Notice
        onDismiss={failures.length > 0 ? dismissFailures : undefined}
        className="m-2 max-h-32 shrink-0 overflow-y-auto"
      >
        {told.map(({ what, why }, index) => (
          <p key={index}>
            <b className="font-medium text-danger">{what}</b> {why}
          </p>
        ))}
      </Notice>
    )
  );
}
