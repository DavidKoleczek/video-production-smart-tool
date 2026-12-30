"""The plan of a video, which its document has in `meta.plan`: read, and compared with how it was."""

from collections.abc import Sequence
from typing import Any

from pydantic import ValidationError

from video_production.schemas import PlanSection, Problem, VideoDocument, VideoPlan

PLAN = "plan"
# What of a section does not say what the video is to be, only how it is shown in the app.
NOT_SAID = {"id", "collapsed"}
WHERE = f"meta.{PLAN}"


def parse_plan(document: VideoDocument) -> VideoPlan | None:
    """The plan of the video; None when it has none. Raises pydantic's `ValidationError` when it is not one."""
    raw = document.meta.get(PLAN)
    return None if raw is None else VideoPlan.model_validate(raw, by_alias=True, by_name=False)


def plan_of(document: VideoDocument) -> VideoPlan | None:
    """`parse_plan`, with None for one that is not right as well."""
    try:
        return parse_plan(document)
    except ValidationError:
        return None


def plan_data(plan: VideoPlan) -> dict[str, Any]:
    """The plan as a document has it: without what is at its default."""
    return plan.model_dump(mode="json", by_alias=True, exclude_defaults=True)


def is_of_plan(problem: Problem) -> bool:
    """Whether a problem of a video is in its plan, which is never drawn or heard."""
    return problem.where == WHERE or problem.where.startswith(f"{WHERE}.")


def plan_changes(before: VideoPlan | None, now: VideoPlan | None) -> list[str]:
    """What the plan says other than it did, in words. How it is shown, such as folded sections or pace, is not part
    of that."""
    if before is None or now is None:
        if before is now:
            return []
        return ["The video has a plan now, in `meta.plan`." if before is None else "The plan was removed."]
    was, is_now = _by_id(before.sections), _by_id(now.sections)
    changes: list[str] = []
    for id in {**was, **is_now}:
        changes += _change(f"The section `{id}` of the plan", was.get(id), is_now.get(id))
    stayed = [[id for id in here if id in there] for here, there in ((was, is_now), (is_now, was))]
    if stayed[0] != stayed[1]:
        changes.append("The sections of the plan are in another order.")
    return changes


def without_files(plan: VideoPlan | None) -> VideoPlan | None:
    """The plan without the file paths its assets link to, which change whenever a file is moved or organized."""
    if plan is None:
        return None
    sections = [
        section.model_copy(update={"assets": [entry.model_copy(update={"asset": None}) for entry in section.assets]})
        for section in plan.sections
    ]
    return plan.model_copy(update={"sections": sections})


def _by_id(entries: Sequence[PlanSection]) -> dict[str, dict[str, Any]]:
    return {entry.id: entry.model_dump(exclude=NOT_SAID, by_alias=True, exclude_defaults=True) for entry in entries}


def _change(what: str, before: dict[str, Any] | None, now: dict[str, Any] | None) -> list[str]:
    if before is None:
        return [f"{what} was added."]
    if now is None:
        return [f"{what} was removed."]
    changed = [key for key in {**before, **now} if before.get(key) != now.get(key)]
    return [f"{what} was changed: {', '.join(changed)}."] if changed else []
