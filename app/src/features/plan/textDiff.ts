import {
  ChangeSet,
  simplifyChanges,
  type TokenEncoder,
} from "@tiptap/pm/changeset";
import { Schema, type Node } from "@tiptap/pm/model";
import { StepMap } from "@tiptap/pm/transform";

/** A stretch of a text or a document, up to `to`. */
export type Range = { from: number; to: number };

/** What each of two has that the other does not. */
export type TextDiff = { before: Range[]; after: Range[] };

export const NO_DIFF: TextDiff = { before: [], after: [] };

// The default one leaves out marks, so text that only became bold would not be a change.
const WITH_MARKS: TokenEncoder<string | number> = {
  encodeCharacter: (char, marks) =>
    marks.length === 0
      ? char
      : `${char} ${marks.map(({ type }) => type.name).join(" ")}`,
  encodeNodeStart: ({ type }) => type.name,
  encodeNodeEnd: ({ type }) => `/${type.name}`,
  compareTokens: (a, b) => a === b,
};

const wholeOf = (size: number): Range[] =>
  size === 0 ? [] : [{ from: 0, to: size }];

/** Where two documents of one schema differ, in whole words. */
export function diffDocuments(before: Node, after: Node): TextDiff {
  const { size: was } = before.content;
  const { size: is } = after.content;
  if (was === 0 || is === 0) {
    return { before: wholeOf(was), after: wholeOf(is) };
  }
  const { changes } = ChangeSet.create(before, undefined, WITH_MARKS).addSteps(
    after,
    [new StepMap([0, was, is])],
    null,
  );
  const simplified = simplifyChanges(changes, after);
  return {
    before: simplified
      .map(({ fromA, toA }) => ({ from: fromA, to: toA }))
      .filter(({ from, to }) => to > from),
    after: simplified
      .map(({ fromB, toB }) => ({ from: fromB, to: toB }))
      .filter(({ from, to }) => to > from),
  };
}

const PLAIN = new Schema({
  nodes: { doc: { content: "line" }, line: { content: "text*" }, text: {} },
});

/** Where two plain texts differ, in whole words. */
export function diffTexts(before: string, after: string): TextDiff {
  if (before === after) {
    return NO_DIFF;
  }
  if (before === "" || after === "") {
    return { before: wholeOf(before.length), after: wholeOf(after.length) };
  }
  const documentOf = (text: string) =>
    PLAIN.node("doc", null, PLAIN.node("line", null, PLAIN.text(text)));
  const diff = diffDocuments(documentOf(before), documentOf(after));
  // The text starts one in, past the start of its line.
  const inText = (ranges: Range[]) =>
    ranges.map(({ from, to }) => ({ from: from - 1, to: to - 1 }));
  return { before: inText(diff.before), after: inText(diff.after) };
}

/** `text`, which starts at `at`, cut where the ones in `ranges` start and end. */
export function piecesOf(
  text: string,
  at: number,
  ranges: Range[],
): { text: string; isChanged: boolean }[] {
  const pieces: { text: string; isChanged: boolean }[] = [];
  let done = 0;
  const upTo = (end: number, isChanged: boolean) => {
    if (end > done) {
      pieces.push({ text: text.slice(done, end), isChanged });
      done = end;
    }
  };
  for (const { from, to } of ranges) {
    upTo(Math.min(text.length, from - at), false);
    upTo(Math.min(text.length, to - at), true);
  }
  upTo(text.length, false);
  return pieces;
}
