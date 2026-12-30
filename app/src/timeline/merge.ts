type Json = unknown;
type Bag = Record<string, Json>;

const isBag = (value: Json): value is Bag =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isListOfNamed = (value: Json): value is (Bag & { id: string })[] =>
  Array.isArray(value) &&
  value.every((each) => isBag(each) && typeof each.id === "string");

/** Whether two values are written the same, whatever order their fields are in. */
export function isSame(a: Json, b: Json): boolean {
  if (a === b) {
    return true;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return (
      a.length === b.length && a.every((each, index) => isSame(each, b[index]))
    );
  }
  if (isBag(a) && isBag(b)) {
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length &&
      keys.every((key) => key in b && isSame(a[key], b[key]))
    );
  }
  return false;
}

function mergeBags(base: Bag, ours: Bag, theirs: Bag): Bag {
  const merged: Bag = {};
  for (const key of new Set([...Object.keys(ours), ...Object.keys(theirs)])) {
    const value = mergeAny(base[key], ours[key], theirs[key]);
    if (value !== undefined) {
      merged[key] = value;
    }
  }
  return merged;
}

/**
 * Whether they are the same kind of thing: a clip's content by its `type`, and a value by whether it has keys. Fields of
 * two kinds merged together would be neither.
 */
const isAlike = (a: Bag, b: Bag) =>
  a.type === b.type && "$keys" in a === "$keys" in b;

/**
 * The order of what either has: that of the one that changed it, ours when both did, with what only the other has after
 * what it comes after there.
 */
function ordered(base: string[], ours: string[], theirs: string[]): string[] {
  const shared = ours.filter((id) => theirs.includes(id));
  const was = base.filter((id) => shared.includes(id));
  const [first, second] = isSame(shared, was) ? [theirs, ours] : [ours, theirs];
  const order = [...first];
  second.forEach((id, at) => {
    if (!order.includes(id)) {
      const before = second
        .slice(0, at)
        .findLast((each) => order.includes(each));
      order.splice(before === undefined ? 0 : order.indexOf(before) + 1, 0, id);
    }
  });
  return order;
}

const idsOf = (list: { id: string }[]) => list.map(({ id }) => id);

const byId = (list: (Bag & { id: string })[]): Bag =>
  Object.fromEntries(list.map((each) => [each.id, each]));

function mergeAny(base: Json, ours: Json, theirs: Json): Json {
  if (isSame(ours, theirs) || isSame(theirs, base)) {
    return ours;
  }
  if (isSame(ours, base)) {
    return theirs;
  }
  if (
    isBag(base) &&
    isBag(ours) &&
    isBag(theirs) &&
    isAlike(base, ours) &&
    isAlike(ours, theirs)
  ) {
    return mergeBags(base, ours, theirs);
  }
  if (isListOfNamed(base) && isListOfNamed(ours) && isListOfNamed(theirs)) {
    const merged = mergeBags(byId(base), byId(ours), byId(theirs));
    return ordered(idsOf(base), idsOf(ours), idsOf(theirs)).flatMap(
      (id) => merged[id] ?? [],
    );
  }
  return ours;
}

/**
 * What `ours` and `theirs` each changed since `base`, together: field by field, with what is in a list told apart by its
 * id. Where both changed the same thing, `ours` stands. The library merges what it saves the same way.
 */
export function merge<Value>(base: Value, ours: Value, theirs: Value): Value {
  return mergeAny(base, ours, theirs) as Value;
}
