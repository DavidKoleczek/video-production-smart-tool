import type { Component } from "../../connection/api.gen.ts";

export type Kind = Component["kind"];

/** Components under one heading. */
export type Section = { id: string; title: string; components: Component[] };

// In the order people reach for them; a category that is not here comes after, by name.
const CATEGORIES = [
  "Titles",
  "Shapes and backgrounds",
  "Motion graphics",
  "Animation",
  "Planning",
  "Picture",
  "Camera",
  "Texture",
  "Sound",
  "Plain",
  "Moving",
  "Expressive",
];

const KINDS: Kind[] = ["generator", "effect", "transition"];
const KIND_TITLES: Record<Kind, string> = {
  generator: "Graphics",
  effect: "Effects",
  transition: "Transitions",
};

/** Whose a component is, by where its folder is. */
export const isOwn = (component: Component) =>
  component.ref.startsWith("local/");
const isShared = (component: Component) => component.ref.startsWith("shared/");

/** Whether every word of `query` is in what the component says of itself. */
export function describes(component: Component, query: string): boolean {
  const text = [
    component.title,
    component.description,
    component.category ?? "",
    KIND_TITLES[component.kind],
  ]
    .join(" ")
    .toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

function rankOf(component: Component): number {
  const at = CATEGORIES.indexOf(component.category ?? "");
  return at < 0 ? CATEGORIES.length : at;
}

/**
 * The library's components of one kind under their headings, the video's own first and then those its workspace
 * shares. While something is looked for, those of every kind that match.
 */
export function sectionsOf(
  components: Component[],
  kind: Kind,
  query: string,
): Section[] {
  const looked = query.trim();
  const shown = components.filter((component) =>
    looked === "" ? component.kind === kind : describes(component, looked),
  );
  const sections: Section[] = [
    { id: "own", title: "This video's own", components: shown.filter(isOwn) },
    {
      id: "shared",
      title: "Shared in this workspace",
      components: shown.filter(isShared),
    },
  ];
  const rest = shown
    .filter((component) => !isOwn(component) && !isShared(component))
    .toSorted(
      (a, b) =>
        KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) ||
        rankOf(a) - rankOf(b) ||
        (a.category ?? "").localeCompare(b.category ?? ""),
    );
  for (const component of rest) {
    const category = component.category ?? "Other";
    const id = `${component.kind} ${category}`;
    const last = sections.at(-1)!;
    if (last.id === id) {
      last.components.push(component);
    } else {
      sections.push({
        id,
        title:
          looked === ""
            ? category
            : component.kind === "generator"
              ? category
              : `${KIND_TITLES[component.kind]}, ${category.toLowerCase()}`,
        components: [component],
      });
    }
  }
  return sections.filter((section) => section.components.length > 0);
}

// What the description leaves to name; the rest are counted.
const MOST_NAMED = 4;

/** What can be set on a component, in a sentence. */
export function settingsOf({ params }: Component): string {
  const names = params.map(({ label }, index) =>
    index === 0 ? label : label.charAt(0).toLowerCase() + label.slice(1),
  );
  const left = names.length - MOST_NAMED;
  const listed =
    left > 1 ? [...names.slice(0, MOST_NAMED), `${left} more`] : names;
  return listed.length === 1
    ? `${listed[0]}.`
    : `${listed.slice(0, -1).join(", ")}${listed.length > 2 ? "," : ""} and ${listed.at(-1)}.`;
}
