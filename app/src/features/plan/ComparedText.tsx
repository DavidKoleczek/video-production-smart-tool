import "./rich-editor.css";

import { Fragment, type ReactNode } from "react";
import { MarkdownManager } from "@tiptap/markdown";
import type { Node } from "@tiptap/pm/model";
import { getSchema } from "@tiptap/react";

import type { Side } from "./compare";
import { CUE_PATTERN, DETAILS_KIT } from "./extensions";
import {
  diffDocuments,
  diffTexts,
  NO_DIFF,
  piecesOf,
  type Range,
} from "./textDiff";

// Read as the editors read it, but drawn without one: a long plan has far more texts than are worth an editor each.
const manager = new MarkdownManager({ extensions: [DETAILS_KIT] });
const schema = getSchema([DETAILS_KIT]);

const documentOf = (markdown: string): Node =>
  schema.nodeFromJSON(manager.parse(markdown));

/** A text on one side, with the same text as it is on the other. */
type Compared = {
  side: Side;
  text: string;
  /** Null when all of what it is in is only on this side, which is told once for all of that. */
  other: string | null;
};

/** What only this side has. */
export function Changed({
  side,
  children,
}: {
  side: Side;
  children: ReactNode;
}) {
  return side === "before" ? (
    <del className="rounded-[2px] bg-danger-soft box-decoration-clone decoration-danger">
      {children}
    </del>
  ) : (
    <ins className="rounded-[2px] bg-accent-soft box-decoration-clone decoration-accent-ink underline-offset-3">
      {children}
    </ins>
  );
}

type Drawn = { at: number; ranges: Range[]; side: Side };

function Pieces({ text, at, ranges, side }: Drawn & { text: string }) {
  return piecesOf(text, at, ranges).map((piece, index) =>
    piece.isChanged ? (
      <Changed key={index} side={side}>
        {piece.text}
      </Changed>
    ) : (
      <Fragment key={index}>{piece.text}</Fragment>
    ),
  );
}

/** Text with its cues, such as `[measured]`, set in mono. Their usual color is that of what was added. */
function WithCues({ text, at, ...rest }: Drawn & { text: string }) {
  const parts: ReactNode[] = [];
  let done = 0;
  const upTo = (end: number) => {
    if (end > done) {
      parts.push(
        <Pieces
          key={done}
          text={text.slice(done, end)}
          at={at + done}
          {...rest}
        />,
      );
      done = end;
    }
  };
  for (const { 0: cue, index } of text.matchAll(CUE_PATTERN)) {
    upTo(index);
    parts.push(
      <span key={index} className="mono-value">
        <Pieces text={cue} at={at + index} {...rest} />
      </span>,
    );
    done = index + cue.length;
  }
  upTo(text.length);
  return parts;
}

const BLOCKS: Record<string, "p" | "ul" | "ol" | "li"> = {
  paragraph: "p",
  bulletList: "ul",
  orderedList: "ol",
  listItem: "li",
};
const MARKS: Record<string, "strong" | "em" | "u" | "s" | "code"> = {
  bold: "strong",
  italic: "em",
  underline: "u",
  strike: "s",
  code: "code",
};

function Inside({ node, at, ...rest }: Drawn & { node: Node }) {
  const children: ReactNode[] = [];
  node.forEach((child, offset) => {
    children.push(
      <Part key={offset} node={child} at={at + offset} {...rest} />,
    );
  });
  return children;
}

function Part({ node, at, ...rest }: Drawn & { node: Node }) {
  if (node.isText) {
    return node.marks.reduceRight<ReactNode>(
      (inside, { type }) => {
        const Mark = MARKS[type.name];
        return Mark ? <Mark>{inside}</Mark> : inside;
      },
      <WithCues text={node.text ?? ""} at={at} {...rest} />,
    );
  }
  if (node.type.name === "hardBreak") {
    return <br />;
  }
  // What it has starts one in, past its own start.
  const inside = <Inside node={node} at={at + 1} {...rest} />;
  const Block = BLOCKS[node.type.name];
  return Block === "ol" ? (
    <ol start={node.attrs.start ?? 1}>{inside}</ol>
  ) : Block ? (
    <Block>{inside}</Block>
  ) : (
    <div>{inside}</div>
  );
}

/** A plain text, with the words that only this side has set off. */
export function ComparedText({ side, text, other }: Compared) {
  const diff =
    other === null
      ? NO_DIFF
      : side === "before"
        ? diffTexts(text, other)
        : diffTexts(other, text);
  return <Pieces text={text} at={0} ranges={diff[side]} side={side} />;
}

/** Narration or section details, with the words that only this side has set off. */
export function ComparedMarkdown({
  side,
  text,
  other,
  kind,
}: Compared & { kind: "narration" | "bullets" }) {
  const node = documentOf(text);
  const against = other === null || other === text ? null : documentOf(other);
  const diff =
    against === null
      ? NO_DIFF
      : side === "before"
        ? diffDocuments(node, against)
        : diffDocuments(against, node);
  return (
    <div className={`plan-editor plan-editor--${kind}`}>
      <div className="tiptap whitespace-pre-wrap" style={{ minHeight: 0 }}>
        <Inside node={node} at={0} ranges={diff[side]} side={side} />
      </div>
    </div>
  );
}
