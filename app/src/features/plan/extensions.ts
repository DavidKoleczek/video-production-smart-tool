import { Extension } from "@tiptap/react";
import {
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
  type Transaction,
} from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import StarterKit from "@tiptap/starter-kit";

/** What can be written in the details of a section. */
export const DETAILS_KIT = StarterKit.configure({
  heading: false,
  codeBlock: false,
  horizontalRule: false,
  blockquote: false,
  link: false,
});

export const CUE_PATTERN = /\[[^\]\n]{1,48}\]/g;
const CUE_PLUGIN_KEY = new PluginKey("planDeliveryCues");

function buildCueDecorations(doc: ProseMirrorNode): DecorationSet {
  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) {
      return;
    }
    CUE_PATTERN.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = CUE_PATTERN.exec(node.text)) !== null) {
      const from = pos + match.index;
      const to = from + match[0].length;
      decorations.push(Decoration.inline(from, to, { class: "plan-cue" }));
    }
  });
  return DecorationSet.create(doc, decorations);
}

/** Visually highlights bracketed delivery and audio cues such as `[measured]` or `[short pause]` without altering text. */
export const DeliveryCueHighlight = Extension.create({
  name: "deliveryCueHighlight",

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: CUE_PLUGIN_KEY,
        state: {
          init: (_, { doc }) => buildCueDecorations(doc),
          apply: (transaction, old) =>
            transaction.docChanged ? buildCueDecorations(transaction.doc) : old,
        },
        props: {
          decorations(state) {
            return CUE_PLUGIN_KEY.getState(state) as DecorationSet;
          },
        },
      }),
    ];
  },
});

function swapListItem(
  state: EditorState,
  dispatch: ((tr: Transaction) => void) | undefined,
  direction: -1 | 1,
): boolean {
  const { $from } = state.selection;
  let itemDepth = -1;
  for (let depth = $from.depth; depth >= 1; depth -= 1) {
    if ($from.node(depth).type.name === "listItem") {
      itemDepth = depth;
      break;
    }
  }
  if (itemDepth < 1) {
    return false;
  }

  const listDepth = itemDepth - 1;
  const listNode = $from.node(listDepth);
  const index = $from.index(listDepth);
  const siblingIndex = index + direction;
  if (siblingIndex < 0 || siblingIndex >= listNode.childCount) {
    return false;
  }

  const currentNode = listNode.child(index);
  const siblingNode = listNode.child(siblingIndex);
  const listStart = $from.start(listDepth);

  let currentStart = listStart;
  for (let i = 0; i < index; i += 1) {
    currentStart += listNode.child(i).nodeSize;
  }
  const offsetInItem = $from.pos - currentStart;

  if (!dispatch) {
    return true;
  }

  const tr = state.tr;
  if (direction === -1) {
    const siblingStart = currentStart - siblingNode.nodeSize;
    tr.replaceWith(siblingStart, currentStart + currentNode.nodeSize, [
      currentNode,
      siblingNode,
    ]);
    tr.setSelection(
      TextSelection.near(tr.doc.resolve(siblingStart + offsetInItem)),
    );
  } else {
    const siblingEnd =
      currentStart + currentNode.nodeSize + siblingNode.nodeSize;
    tr.replaceWith(currentStart, siblingEnd, [siblingNode, currentNode]);
    const nextItemStart = currentStart + siblingNode.nodeSize;
    tr.setSelection(
      TextSelection.near(tr.doc.resolve(nextItemStart + offsetInItem)),
    );
  }

  dispatch(tr.scrollIntoView());
  return true;
}

/** Tab/Shift-Tab indentation and Alt+Up/Down reordering inside bullet and numbered lists. */
export const ListErgonomics = Extension.create({
  name: "listErgonomics",

  addKeyboardShortcuts() {
    return {
      Tab: () => {
        if (this.editor.isActive("listItem")) {
          this.editor.commands.sinkListItem("listItem");
          return true;
        }
        return false;
      },
      "Shift-Tab": () => {
        if (this.editor.isActive("listItem")) {
          this.editor.commands.liftListItem("listItem");
          return true;
        }
        return false;
      },
      "Alt-ArrowUp": () =>
        this.editor.commands.command(({ state, dispatch }) =>
          swapListItem(state, dispatch, -1),
        ),
      "Alt-ArrowDown": () =>
        this.editor.commands.command(({ state, dispatch }) =>
          swapListItem(state, dispatch, 1),
        ),
    };
  },
});
