"""Merging two changes to one document, so a person in the app and an agent editing its file both keep their work."""

from typing import Any

# Where one of the three documents has nothing.
MISSING: Any = object()


def merge(base: Any, ours: Any, theirs: Any, path: str, conflicts: list[str]) -> Any:
    """What `ours` and `theirs`, both made from `base`, come to together. Objects merge by key and lists of things with
    an id by their ids, and anything else is taken whole. Where both changed the same thing `ours` stands, and its path
    is added to `conflicts`."""
    if ours == theirs or theirs == base:
        return ours
    if ours == base:
        return theirs
    if all(isinstance(each, dict) for each in (base, ours, theirs)) and _alike(base, ours, theirs):
        merged = {}
        for key in [*ours, *(key for key in theirs if key not in ours)]:
            inside = f"{path}.{key}" if path else str(key)
            found = [each.get(key, MISSING) for each in (base, ours, theirs)]
            value = merge(*found, inside, conflicts)
            if value is not MISSING:
                merged[key] = value
        return merged
    if all(_has_ids(each) for each in (base, ours, theirs)):
        by_id = [{item["id"]: item for item in each} for each in (base, ours, theirs)]
        merged = merge(*by_id, path, conflicts)
        return [merged[id] for id in _order(*(list(each) for each in by_id)) if id in merged]
    conflicts.append(path)
    return ours


def _alike(*values: dict[str, Any]) -> bool:
    """Whether they are the same kind of thing: a clip's content by its `type`, and a value by whether it has keys.
    Fields of two kinds merged together would be neither."""
    kinds = [(each.get("type"), "$keys" in each) for each in values]
    return all(kind == kinds[0] for kind in kinds)


def _has_ids(value: Any) -> bool:
    if not isinstance(value, list) or not all(isinstance(item, dict) and "id" in item for item in value):
        return False
    return len({str(item["id"]) for item in value}) == len(value)


def _order(base: list[str], ours: list[str], theirs: list[str]) -> list[str]:
    """The order of what either has: that of the one that changed it, ours when both did, with what only the other has
    after what it comes after there."""
    shared = [id for id in ours if id in theirs]
    moved = shared != [id for id in base if id in shared]
    first, second = (ours, theirs) if moved else (theirs, ours)
    order = list(first)
    for at, id in enumerate(second):
        if id not in order:
            before = next((each for each in reversed(second[:at]) if each in order), None)
            order.insert(0 if before is None else order.index(before) + 1, id)
    return order
