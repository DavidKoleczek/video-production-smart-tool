from datetime import UTC, datetime
import json
from pathlib import Path
import re
from typing import Annotated, Any, Literal, NamedTuple, get_args

from pydantic import AfterValidator, BaseModel, ConfigDict, Discriminator, Field, JsonValue, Tag
from pydantic.alias_generators import to_camel

SEMVER_PATTERN = r"^\d+\.\d+\.\d+$"
SLUG_PATTERN = r"^[a-z0-9]+(-[a-z0-9]+)*$"


class VideoProductionError(Exception):
    """Raised for any failure the library can name and explain how to fix.

    `reason` is a stable name for the failure, for code that acts on it.
    """

    def __init__(self, message: str, reason: str | None = None) -> None:
        super().__init__(message)
        self.reason = reason


# region: Manifest


class ManifestRequirement(BaseModel):
    """One environment prerequisite; `install` references documentation, never a command."""

    name: str
    purpose: str
    install: str
    optional: bool = False


class Manifest(BaseModel):
    """The structured form of SMART_TOOL.md."""

    smart_tool_format: int
    name: str = Field(pattern=SLUG_PATTERN)
    version: str = Field(pattern=SEMVER_PATTERN)
    description: str
    use_cases: list[str]
    platforms: list[str]
    requires: list[ManifestRequirement] = Field(default_factory=list)
    body: str = Field(description="The Markdown below the frontmatter: the skill `--help` renders")


# endregion

# region: Skill


class Capability(NamedTuple):
    """One capability of the tool: its line in the skill's capability list and its own skill."""

    name: str
    summary: str
    model_backed: bool
    skill: str  # the capability's skill body, a Markdown file relative to the skill directory
    resources: tuple[str, ...] = ()  # the files that skill refers to, relative to the skill directory


# endregion

# region: Video

DOCUMENT_FORMAT = 1
VIDEO_FOLDER = ".video-production"
# The least a clip plays, so none is ever too short to see or to pick up.
SHORTEST_CLIP_SECONDS = 0.001


def _settled(value: float) -> float:
    return round(value, 6)


def _inside(path: str) -> str:
    if not path or path.startswith("/") or ":" in path or "\\" in path or ".." in path.split("/"):
        raise ValueError("is not a path inside the video's folder, with forward slashes, such as assets/city.mp4")
    return path


AssetKind = Literal["video", "image", "audio", "other"]
ComponentKind = Literal["generator", "effect", "transition"]
Medium = Literal["picture", "sound"]
# The pastels of the design system, which a person labels clips and markers with.
LabelColor = Literal["blue", "lilac", "rose", "peach", "butter", "mint", "sage", "stone"]
BlendMode = Literal[
    "normal",
    "multiply",
    "screen",
    "overlay",
    "darken",
    "lighten",
    "soft-light",
    "hard-light",
    "difference",
    "plus-lighter",
]
Color = Annotated[str, Field(pattern=r"^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$")]
# Seconds, to the microsecond, so what a person drags and what an agent writes come out as the same digits.
Time = Annotated[float, AfterValidator(_settled)]
Seconds = Annotated[Time, Field(ge=0)]
Id = Annotated[str, Field(pattern=SLUG_PATTERN, max_length=64)]
FilePath = Annotated[str, AfterValidator(_inside)]
# A file's SHA-256, which it is kept under.
ContentHash = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]
# Where a component comes from, and its name there: `builtin` ships with the tool, `shared` is the workspace's, and
# `local` is the video's own.
ComponentRef = Annotated[str, Field(pattern=r"^(builtin|shared|local)/[a-z0-9]+(-[a-z0-9]+)*$")]
Ease = Literal["linear", "hold", "in", "out", "in-out"] | tuple[float, float, float, float]


class Part(BaseModel):
    """A part of a video's document. A field it does not have is an error, so a misspelled one is never lost."""

    model_config = ConfigDict(extra="forbid", populate_by_name=True, serialize_by_alias=True, allow_inf_nan=False)


class Key(Part):
    """A value at a moment, and how it goes from there to the next."""

    t: Time = Field(description="Seconds from the clip's start")
    v: JsonValue
    ease: Ease = Field(default="linear", description="How the value goes from this key to the next")


class Keys(Part):
    """A value that changes over a clip."""

    keys: list[Key] = Field(alias="$keys", min_length=1)


def _animated(value: Any) -> str:
    return "keys" if isinstance(value, Keys) or (isinstance(value, dict) and "$keys" in value) else "value"


Animatable = Annotated[Annotated[Keys, Tag("keys")] | Annotated[float, Tag("value")], Discriminator(_animated)]
Param = Annotated[Annotated[Keys, Tag("keys")] | Annotated[JsonValue, Tag("value")], Discriminator(_animated)]


# Holds each drawing while the clip's own motion stays smooth, as animation on twos does: 12 at 24 frames a second.
Step = Annotated[
    float, Field(gt=0, le=240, description="Pictures a second, each held until the next; None for every frame")
]


class MediaContent(Part):
    """Footage, a picture, or sound from a file."""

    type: Literal["media"]
    asset: FilePath = Field(description="The file's path in the video's folder, such as assets/city.mp4")
    source_in: Seconds = Field(default=0, description="Where in the file the clip starts, in seconds")
    speed: Annotated[float, Field(gt=0, le=100)] = 1.0
    loop: bool = False
    step: Step | None = None


class GeneratedContent(Part):
    """A picture made by a component as it plays: a title, a motion graphic, a drawn or a code-driven scene."""

    type: Literal["generated"]
    component: ComponentRef
    params: dict[str, Param] = Field(
        default_factory=dict, description="Those that differ from the component's defaults"
    )
    source_in: Seconds = Field(default=0, description="How far into it the clip starts, as after a split")
    length: Annotated[Seconds, Field(gt=0)] | None = Field(
        default=None,
        description="How long it is in itself, of which the clip plays a part; None for as long as the clip",
    )
    seed: int = Field(default=0, description="What anything random in it is drawn from")
    step: Step | None = None


class SequenceContent(Part):
    """Another sequence of the same video, played as one clip."""

    type: Literal["sequence"]
    sequence: Id
    source_in: Seconds = 0


Content = Annotated[MediaContent | GeneratedContent | SequenceContent, Field(discriminator="type")]


class Layout(Part):
    """Where a clip's picture sits on the canvas."""

    x: Animatable = Field(default=0.5, description="Its center, as a fraction of the canvas's width")
    y: Animatable = Field(default=0.5, description="Its center, as a fraction of the canvas's height")
    scale: Animatable = 1.0
    rotation: Animatable = Field(default=0.0, description="Degrees, clockwise")
    opacity: Animatable = 1.0
    fit: Literal["contain", "cover", "fill"] = Field(
        default="contain", description="How the picture fills the canvas at a scale of 1"
    )
    crop: tuple[float, float, float, float] = Field(
        default=(0.0, 0.0, 0.0, 0.0), description="What is cut off the top, right, bottom, and left, as fractions"
    )
    blend: BlendMode = "normal"


class Sound(Part):
    """How a clip's sound is played."""

    gain_db: Animatable = 0.0
    pan: Animatable = Field(default=0.0, description="From -1, left, to 1, right")
    fade_in: Seconds = 0
    fade_out: Seconds = 0
    muted: bool = False


class AppliedEffect(Part):
    """An effect on a clip or a track, with what was set on it."""

    id: Id
    component: ComponentRef
    params: dict[str, Param] = Field(default_factory=dict)
    source_in: Seconds = Field(default=0, description="How far into it the clip starts, as after a split")
    length: Annotated[Seconds, Field(gt=0)] | None = Field(
        default=None, description="How long it is in itself; None for as long as the clip"
    )
    enabled: bool = True


class Clip(Part):
    """Something that plays for a stretch of a track."""

    track: Id
    start: Seconds
    duration: Annotated[Seconds, Field(ge=SHORTEST_CLIP_SECONDS)]
    content: Content
    name: str | None = Field(default=None, description="What the person calls it; None for its content's own name")
    color: LabelColor | None = Field(default=None, description="The label on the timeline; None for its kind's own")
    enabled: bool = True
    layout: Layout = Field(default_factory=Layout)
    sound: Sound = Field(default_factory=Sound)
    effects: list[AppliedEffect] = Field(default_factory=list, description="In the order they are applied")
    note: str | None = Field(default=None, description="Why it is there, for whoever edits it next")
    meta: dict[str, JsonValue] = Field(
        default_factory=dict, description="Anything else, by the name of the tool it is for"
    )


class Transition(Part):
    """How one clip gives way to the next. It sits on their cut and changes neither clip's length."""

    left: Id | None = Field(
        default=None, description="The clip before the cut; None for one that only brings in `right`"
    )
    right: Id | None = Field(
        default=None, description="The clip after the cut; None for one that only takes out `left`"
    )
    duration: Annotated[Seconds, Field(gt=0)]
    align: Literal["center", "start", "end"] = Field(
        default="center", description="Whether it is centered on the cut, starts at it, or ends at it"
    )
    component: ComponentRef = "builtin/dissolve"
    params: dict[str, Param] = Field(default_factory=dict)


class Ducking(Part):
    """Has a track's sound step down while something plays on others, as music does under a voice."""

    under: list[Id] = Field(min_length=1, description="The tracks it makes room for")
    gain_db: float = -12.0
    attack: Seconds = Field(default=0.2, description="How long it takes to step down, which it does ahead of the sound")
    release: Seconds = Field(default=0.6, description="How long it takes to come back")


class Track(Part):
    """A row of clips that never overlap."""

    id: Id
    kind: Literal["visual", "audio"]
    name: str | None = None
    hidden: bool = False
    muted: bool = False
    solo: bool = Field(
        default=False, description="Whether only it and others like it are heard, once a clip plays on it or through it"
    )
    locked: bool = False
    gain_db: float = 0.0
    duck: Ducking | None = None
    into: Id | None = Field(
        default=None,
        description="The audio track its sound plays through, whose gain and effects then go for all of it",
    )
    height: Annotated[int, Field(ge=24, le=240)] | None = Field(default=None, description="Pixels on the timeline")
    effects: list[AppliedEffect] = Field(default_factory=list)


class Marker(Part):
    """A named moment of the video, or with a duration a named stretch, such as a scene."""

    start: Seconds
    duration: Seconds = 0
    label: str = ""
    color: LabelColor | None = None


class Sequence(Part):
    """One timeline."""

    name: str | None = None
    tracks: list[Track] = Field(
        default_factory=list,
        description="Visual tracks from the bottom of the picture to the top, and audio tracks from the first down",
    )
    clips: dict[Id, Clip] = Field(default_factory=dict)
    transitions: dict[Id, Transition] = Field(default_factory=dict)
    markers: dict[Id, Marker] = Field(default_factory=dict)


class Canvas(Part):
    width: Annotated[int, Field(ge=16, le=16384)] = 1920
    height: Annotated[int, Field(ge=16, le=16384)] = 1080
    background: Color = "#000000"


class VideoDocument(Part):
    """A video as it is edited: `video.json` in its folder. Fields at their defaults are left out of the file."""

    format: Literal[1]
    title: str
    canvas: Canvas = Field(default_factory=Canvas)
    fps: Annotated[float, Field(ge=1, le=240)] = Field(
        default=30.0, description="Frames a second. 23.976, 29.97, and 59.94 stand for the exact NTSC rates"
    )
    main: Id = Field(default="main", description="The sequence that is the video")
    sequences: dict[Id, Sequence]
    meta: dict[str, JsonValue] = Field(default_factory=dict)


# endregion

# region: Plan

# At least how long a section with spoken narration is estimated to take.
WORDS_SECONDS = 1
# What of a section's narration is not spoken, such as [measured] and (pause).
CUES = re.compile(r"\[[^\]]*\]|\([^)]*\)")
MARKDOWN_SYNTAX = re.compile(r"[*_`>#~]")

Named = Annotated[str, Field(min_length=1)]


class PlanPart(Part):
    """A part of a video's plan, which the document has in `meta.plan` with its names in camel case."""

    model_config = ConfigDict(alias_generator=to_camel)


class PlanTextCue(PlanPart):
    """Text shown on screen during a section, optionally tied to a timestamp."""

    id: Named
    at: str = Field(default="", description="Timestamp or short span within the section, such as 0:00 or 0:02.5")
    text: str = Field(default="", description="The text shown on screen")


class PlanAsset(PlanPart):
    """An asset used in a section, linked to a project file when available."""

    id: Named
    asset: FilePath | None = Field(
        default=None, description="The file's path in the video's folder, such as assets/demo.mp4"
    )
    description: str = Field(default="", description="What the asset is, or which moment in it is used")


class PlanSection(PlanPart):
    """One section of a video's plan."""

    id: Named
    title: str = Field(default="", description="Short 1-4 word section label, such as Intro or Drafting sounds")
    summary: str = Field(default="", description="High-level summary of the section in a short sentence or less")
    collapsed: bool = Field(default=False, description="Whether it is folded in the app")
    duration: Annotated[Seconds, Field(gt=0)] | None = Field(
        default=None, description="Estimated length in seconds; None to infer from narration when present"
    )
    marker_id: str | None = Field(default=None, description="The marker of the main sequence that spans it")
    transition_in: str = Field(default="", description="How the section enters, if anything specific")
    transition_out: str = Field(default="", description="How the section leaves, if anything specific")
    on_screen_text: list[PlanTextCue] = Field(
        default_factory=list, description="Text shown on screen during the section, organized by timestamp"
    )
    narration: str = Field(default="", description="Spoken narration or voice transcription as Markdown")
    assets: list[PlanAsset] = Field(default_factory=list, description="Assets used in the section")
    bullets: str = Field(default="", description="Ordered bullet points of everything in the section as Markdown")

    def seconds(self, wpm: float) -> float | None:
        """How long it is: what it says, or how long its narration takes; None when neither is set."""
        if self.duration is not None:
            return self.duration
        words = len(MARKDOWN_SYNTAX.sub(" ", CUES.sub(" ", self.narration)).split())
        return round(max(WORDS_SECONDS, words / wpm * 60), 6) if words else None


class VideoPlan(PlanPart):
    """What a video is to be: its section-by-section plan."""

    version: Literal[2] = 2
    wpm: Annotated[float, Field(ge=50, le=300)] = Field(
        default=140, description="The words a minute that are spoken, for estimating a section's length from narration"
    )
    sections: list[PlanSection]


class PlanView(BaseModel):
    """A video's plan, with what there is to know of it."""

    plan: VideoPlan
    unseen: list[str] = Field(
        description="What a person changed in it that no agent was told of yet, each change in words"
    )

    def lines(self) -> list[str]:
        """Each section by its id, with when it is and what is written down for it."""
        plan = self.plan
        lengths = [section.seconds(plan.wpm) for section in plan.sections]
        total = sum(length for length in lengths if length is not None)
        count = f"{len(plan.sections)} {'section' if len(plan.sections) == 1 else 'sections'}"
        said = [f"{count}, about {_clock(total)}" if total > 0 else count]
        at = 0.0
        for index, (section, length) in enumerate(zip(plan.sections, lengths, strict=True), start=1):
            title = section.title or f"Section {index}"
            if length is not None:
                start, at = at, at + length
                heading = f"{title} (`{section.id}`), {_clock(start)} to {_clock(at)}"
            else:
                heading = f"{title} (`{section.id}`)"
            said += ["", heading]
            if section.summary.strip():
                said.append(f"- Summary: {' / '.join(section.summary.strip().splitlines())}")
            if section.transition_in.strip():
                said.append(f"- Transition in: {' / '.join(section.transition_in.strip().splitlines())}")
            if section.on_screen_text:
                said.append("- On-screen text:")
                for cue in section.on_screen_text:
                    when = f" ({cue.at})" if cue.at.strip() else ""
                    body = " / ".join(cue.text.strip().splitlines())
                    said.append(f"  - `{cue.id}`{when}: {body}" if body else f"  - `{cue.id}`{when}")
            if section.narration.strip():
                said.append(f"- Narration: {' / '.join(section.narration.strip().splitlines())}")
            if section.assets:
                said.append("- Assets:")
                for entry in section.assets:
                    file = f" ({entry.asset})" if entry.asset else ""
                    desc = " / ".join(entry.description.strip().splitlines())
                    said.append(f"  - `{entry.id}`{file}: {desc}" if desc else f"  - `{entry.id}`{file}")
            if section.bullets.strip():
                said.append("- Section details:")
                said += [f"  {line}" for line in section.bullets.strip().splitlines() if line.strip()]
            if section.transition_out.strip():
                said.append(f"- Transition out: {' / '.join(section.transition_out.strip().splitlines())}")
        if self.unseen:
            said += ["", "The user changed since an agent last worked on it:", *(f"- {each}" for each in self.unseen)]
        return said


def _clock(seconds: float) -> str:
    return f"{int(seconds // 60)}:{seconds % 60:04.1f}"


# endregion

# region: Components


class Choice(BaseModel):
    value: str
    label: str


class Parameter(BaseModel):
    """One thing to set on a component, which the inspector makes a control of."""

    id: str = Field(pattern=r"^[a-z][a-z0-9_]*$", description="Its key in `params`")
    label: str
    type: Literal["number", "text", "bool", "choice", "color", "asset", "json"]
    default: JsonValue
    description: str | None = None
    group: str | None = Field(default=None, description="The heading it is under in the inspector")
    animatable: bool = Field(default=True, description="Whether it takes keys; only numbers and colors do")
    unit: str | None = None
    min: float | None = Field(default=None, description="The least it can be")
    max: float | None = Field(default=None, description="The most it can be")
    soft_min: float | None = Field(default=None, description="Where its slider starts, when above `min`")
    soft_max: float | None = Field(default=None, description="Where its slider ends, when below `max`")
    step: float | None = None
    multiline: bool = Field(default=False, description="Whether a text takes more than one line")
    choices: list[Choice] = Field(default_factory=list, description="What a choice is between")
    accepts: list[AssetKind] = Field(
        default_factory=list, description="The kinds of file an asset can be; all when empty"
    )

    def line(self) -> str:
        """Its key, what it takes, and what it is when it is not set."""
        takes: str = self.type
        if self.choices:
            takes = " or ".join(choice.value for choice in self.choices)
        elif self.min is not None and self.max is not None:
            takes = f"{self.type} from {self.min:g} to {self.max:g}"
        if self.unit:
            takes = f"{takes}, in {self.unit}"
        default = json.dumps(self.default, ensure_ascii=False)
        said = f": {self.description}" if self.description else ""
        return f"{self.id} ({takes}; {default}){said}"


class ComponentManifest(BaseModel):
    """`component.json` in a component's folder: what it is, and what can be set on it."""

    model_config = ConfigDict(extra="forbid")

    format: Literal[1]
    kind: ComponentKind
    medium: Medium = Field(default="picture", description="What an effect works on")
    title: str
    description: str = ""
    category: str | None = Field(default=None, description="The heading it is under in the library")
    runtime: str = Field(
        default="module",
        description="How it is drawn: `module` for a JavaScript module, `page` for an HTML page of its own",
    )
    entry: FilePath = Field(default="index.js", description="The file it starts from, in its folder")
    duration: Annotated[float, Field(gt=0)] | None = Field(default=None, description="Seconds it is given at first")
    params: list[Parameter] = Field(default_factory=list)


# endregion

# region: Videos


class VideoSummary(BaseModel):
    """A video of the workspace, as a list of them shows it."""

    id: str = Field(description="Its folder's name in .video-production")
    title: str
    width: int
    height: int
    fps: float
    duration: float
    clips: int
    modified: str = Field(description="When its document was last changed, as ISO 8601")
    poster: str | None = Field(default=None, description="Where the app reads a picture of it; None outside the app")
    is_worked_on: bool = Field(
        default=False, description="Whether an agent of one of its chats is at work, for the app"
    )
    problem: str | None = Field(default=None, description="Why its document cannot be read")

    def line(self) -> str:
        if self.problem:
            return f"- {self.id}: {self.problem}"
        size = f"{self.width}x{self.height}, {self.fps:g} fps, {self.duration:g} s"
        return f"- {self.id}: {self.title}, {size}, {self.clips} {'clip' if self.clips == 1 else 'clips'}"


class VideoListing(BaseModel):
    """The videos of a workspace, the one changed last first."""

    workspace: Path
    directory: Path = Field(description="The workspace's .video-production")
    videos: list[VideoSummary]
    last: str | None = Field(
        default=None, description="The id of the one the person had open last, for the app; None outside it"
    )


class Problem(BaseModel):
    """Something in a document that does not hold together. The video still opens and plays around it."""

    where: str = Field(
        description="The path in the document, such as sequences.main.clips.title.start, with tracks and effects by "
        "their ids"
    )
    message: str


class VideoProblemsError(VideoProductionError):
    """Raised for a video with something in it that is not right, which `problems` has."""

    def __init__(self, message: str, reason: str, problems: list[Problem]) -> None:
        super().__init__(message, reason)
        self.problems = problems


class Video(BaseModel):
    """A video's document as it is on disk."""

    id: str
    directory: Path
    revision: str = Field(description="Changes whenever the document does")
    document: VideoDocument
    problems: list[Problem] = Field(default_factory=list)


class SavedVideo(BaseModel):
    """A document as it was kept, which has what others changed since it was read."""

    revision: str
    document: VideoDocument
    conflicts: list[str] = Field(
        default_factory=list, description="The paths changed both here and elsewhere, which kept what was saved here"
    )
    problems: list[Problem] = Field(default_factory=list)


# endregion

# region: Assets


class Asset(BaseModel):
    """A file in a video's `assets` folder, or one of its references."""

    path: str = Field(description="In the video's folder, such as assets/city.mp4")
    kind: AssetKind
    size_bytes: int
    modified: str
    duration: float | None = Field(default=None, description="Seconds; None for a picture, or when it cannot be read")
    width: int | None = None
    height: int | None = None
    fps: float | None = None
    has_audio: bool = False

    def line(self) -> str:
        facts = [
            self.kind,
            f"{self.width}x{self.height}" if self.width else None,
            f"{self.fps:g} fps" if self.fps else None,
            f"{self.duration:g} s" if self.duration is not None else None,
            "with sound" if self.kind == "video" and self.has_audio else None,
        ]
        return f"- {self.path}: {', '.join(fact for fact in facts if fact)}"


class AssetListing(BaseModel):
    """The files a video is made from, as they are on disk."""

    directory: Path
    assets: list[Asset]
    folders: list[str] = Field(
        description="Every folder they are in, such as assets/interviews, and those that hold no file"
    )

    def where(self, path: str) -> Path:
        """Where the file or folder at `path` is on disk."""
        return self.directory / path


class LinkedFolder(BaseModel):
    """A folder elsewhere on the computer that is among a video's references, and stays where it is."""

    path: str = Field(description="What it goes by in the video's folder, such as .references/footage")
    folder: Path = Field(description="Where it is")
    is_missing: bool = Field(description="Whether it is not there now, as when its drive is not connected")
    is_cut: bool = Field(description="Whether it has more files than are listed")


class ReferenceListing(AssetListing):
    """What a video is to be like or to draw on, which is not part of it. The path of a file in a linked folder starts
    with that of the folder."""

    linked: list[LinkedFolder]

    def where(self, path: str) -> Path:
        link = next((each for each in self.linked if f"{path}/".startswith(f"{each.path}/")), None)
        return super().where(path) if link is None else link.folder / path[len(link.path) + 1 :]


class AssetRefusal(BaseModel):
    """A file that was not brought in."""

    name: str
    reason: str | None
    message: str


class AssetImports(BaseModel):
    """What was brought into a video's assets."""

    assets: list[str] = Field(default_factory=list, description="The paths the new files have in the video's folder")
    refused: list[AssetRefusal] = Field(default_factory=list)


class Filmstrip(BaseModel):
    """Frames of a video evenly spaced in time, side by side in one picture."""

    file: str = Field(description="The picture's name in the video's cache")
    count: int
    interval: float = Field(description="Seconds from one frame to the next; the first is at 0")
    tile_width: int
    tile_height: int


class Peaks(BaseModel):
    """How loud a file is over time."""

    rate: float = Field(description="Values a second")
    peaks: list[float] = Field(description="The loudest sample of each step, from 0 to 1")


# endregion

# region: Recording

RecordedKind = Literal["monitor", "window", "camera", "microphone", "terminal", "web"]
RecordingQuality = Literal["highest", "high", "smaller"]
RecordingFps = Literal[30, 60]


class RecordingWindow(BaseModel):
    """A window that can be recorded."""

    id: str = Field(
        description="What `start_recording` takes for it. It is another one once the window is opened again"
    )
    title: str
    program: str = Field(description="What its program's file is called, such as notepad; empty when it is not known")
    width: int | None = Field(description="Pixels; None while it is minimized, as is `height`")
    height: int | None
    is_minimized: bool = Field(description="Nothing draws it until it is open, so `start_recording` opens it")


class RecordingMonitor(BaseModel):
    """A monitor that can be recorded."""

    number: int = Field(description="Counts from 1, the main one, then from left to right")
    width: int
    height: int
    is_main: bool


class RecordingDevice(BaseModel):
    """A microphone or a camera that can be recorded."""

    id: str = Field(description="What `start_recording` takes for it, which stays the same")
    name: str


class RecordingSources(BaseModel):
    """What there is to record on this computer."""

    windows: list[RecordingWindow] = Field(description="The one in front first")
    monitors: list[RecordingMonitor]
    microphones: list[RecordingDevice] = Field(default_factory=list, description="The system's default first")
    cameras: list[RecordingDevice] = Field(default_factory=list)


class WebPage(BaseModel):
    """A tab of a browser that is open."""

    browser: str = Field(description="Where the browser is operated by its DevTools protocol")
    tab: str = Field(description="The tab's id there")


class RecordedFile(BaseModel):
    """One of the things that were recorded."""

    path: str = Field(description="In the video's folder, such as assets/recordings/demo.mp4")
    kind: RecordedKind = Field(description="What was recorded in it")
    duration: float
    repeats_sound: bool = Field(
        default=False,
        description="Whether what is heard in it is in another of the files too, as a window's sound is in that of a "
        "monitor, so only one of them is to be heard",
    )
    ended_by: str | None = Field(
        default=None,
        description="What ended it before it was stopped, as when its window was closed or its camera was unplugged; "
        "None otherwise",
    )


class RecordedFiles(BaseModel):
    """What a recording left in a video's assets."""

    files: list[RecordedFile] = Field(
        description="One for each monitor, by number, then for each window, as they were named, and then for the "
        "camera and the microphone. They start together"
    )
    duration: float = Field(description="That of the longest")


class ExportedVideo(BaseModel):
    """A video as a file of its own."""

    file: Path
    duration: float
    width: int
    height: int
    fps: float


class ViewedFrame(BaseModel):
    """A frame in a picture that was made to look at."""

    time: float | None = Field(description="Its second in the video, or in the file; None for a file that is a picture")
    shows: list[str] = Field(description="The clips on screen, from the bottom to the top, or the file it is of")


class ViewPicture(BaseModel):
    """A picture of one or more frames, with when each is and what it shows written under it when it is a sheet."""

    file: Path
    frames: list[ViewedFrame] = Field(description="From left to right, and then from the top down")


class VideoPictures(BaseModel):
    """What there is to see in a video, or in its files."""

    pictures: list[ViewPicture]
    problems: list[Problem] = Field(
        default_factory=list, description="What `check_video` finds, and what could not be drawn in these frames"
    )


class ExportListing(BaseModel):
    """What was exported of a video."""

    name: str = Field(description="What `export_video` calls the next, unless it is given a name")
    files: list[str] = Field(description="The names of the files in the video's `exports` folder")


class RecordingProgress(BaseModel):
    """How far a recording has come."""

    seconds: float = 0
    level: float | None = Field(
        default=None,
        description="How loud what programs play is now, from 0 to 1; None when it is not recorded, or before any came",
    )
    microphone_level: float | None = Field(default=None, description="The same for the microphone")
    is_saving: bool = Field(default=False, description="Whether it was stopped, and its files are being made")
    shrunk: float | None = Field(
        default=None, description="How much of making its files smaller is done, from 0 to 1; None while it is not"
    )
    has_ended: bool = Field(default=False, description="Whether it is over, by itself or stopped, and `stop` answers")


class SentInput(BaseModel):
    """What came of sending keys and the mouse to a window."""

    still_down: list[str] = Field(
        description="The keys, and buttons of the mouse, that were pressed and not let go of, by this or an earlier call"
    )


# endregion

# region: Tools

ToolName = Literal["agent-browser", "cua-driver", "vhs"]


class InstalledTool(BaseModel):
    """A program of others that the tool downloaded to run."""

    name: ToolName
    version: str
    folder: str


class ToolRun(BaseModel):
    """What came of running a tool."""

    exit_code: int
    output: str | None = Field(default=None, description="All it printed; None when that was not captured")


# endregion

# region: Component library


class Component(ComponentManifest):
    """A component a video can use."""

    model_config = ConfigDict(extra="ignore")

    ref: ComponentRef
    directory: Path
    problem: str | None = Field(default=None, description="Why it cannot be used, when its manifest cannot be read")

    def lines(self) -> list[str]:
        """What it is, and under that each thing to set on it."""
        broken = [f"    It cannot be used: {self.problem}"] if self.problem else []
        return [
            f"- {self.ref} ({self.kind}): {self.description or self.title}",
            *broken,
            *(f"    {parameter.line()}" for parameter in self.params),
        ]


class ComponentLibrary(BaseModel):
    components: list[Component]


# endregion

# region: Versions


class Author(BaseModel):
    kind: Literal["person", "agent"]
    name: str | None = None


# What a version is saved for: everything that is drawn or heard, the video's own components, and what its plan says but
# for the files its assets link to.
VideoPart = Literal["timeline", "components", "plan"]


class Version(BaseModel):
    """The video as it was at a moment. It never changes once it is saved."""

    id: str
    number: int = Field(description="Counts up over every fork, in the order they were saved")
    parent: str | None = Field(default=None, description="The version it was made from")
    fork: str = Field(description="The fork it was saved on")
    at: str
    author: Author
    label: str
    automatic: bool = Field(default=False, description="Whether the tool saved it, so a change could not lose anything")
    run: str | None = Field(default=None, description="The run of an agent it was saved in; None for any other")
    duration: float
    files: dict[FilePath, ContentHash] = Field(
        description="The document and the video's own components, by path, as content hashes"
    )


class KeptVideo(BaseModel):
    """What has a video as it was at a moment."""

    id: str = Field(description="What has all of it: `version`, or what is kept apart from the versions")
    version: str = Field(description="The newest version at that moment")


class Fork(BaseModel):
    """A line of versions. Each video starts on one, and trying another direction makes another."""

    id: str
    name: str
    head: str = Field(description="Its newest version")


class VersionHistory(BaseModel):
    versions: list[Version] = Field(default_factory=list, description="Oldest first")
    forks: list[Fork] = Field(default_factory=list)
    current: str | None = Field(default=None, description="The fork being worked on; None before the first version")
    unsaved: bool = Field(default=True, description="Whether the video differs from the newest version of that fork")
    unsaved_parts: list[VideoPart] = Field(
        default_factory=list,
        description="Which parts of it do. Empty while `unsaved` when only its title or the files linked in its plan do, "
        "which no version is saved for by itself",
    )


class VersionView(BaseModel):
    """The document of one version."""

    version: Version
    document: VideoDocument


# endregion

# region: Intelligence

# What runs an agent, each an extra of the package.
AgentProvider = Literal["codex", "claude"]
AGENT_PROVIDERS: tuple[AgentProvider, ...] = get_args(AgentProvider)
ReasoningEffort = Literal["low", "medium", "high", "xhigh", "max", "ultra", "persistent"]


class IntelligenceModel(BaseModel):
    """An AI model that a model-backed capability can run on."""

    agent_provider: AgentProvider
    id: str = Field(description="The agent provider's own model ID")
    label: str
    reasoning_efforts: list[ReasoningEffort]
    default_reasoning_effort: ReasoningEffort


# The first whose agent provider is installed is used when none is named.
INTELLIGENCE_MODELS = (
    IntelligenceModel(
        agent_provider="codex",
        id="gpt-6.3-astra",
        label="Astra 6.3",
        reasoning_efforts=["low", "medium", "high", "xhigh", "max", "ultra", "persistent"],
        default_reasoning_effort="high",
    ),
    IntelligenceModel(
        agent_provider="codex",
        id="gpt-6.2-sol",
        label="Sol 6.2",
        reasoning_efforts=["low", "medium", "high", "xhigh", "max", "ultra"],
        default_reasoning_effort="high",
    ),
    IntelligenceModel(
        agent_provider="claude",
        id="claude-opus-5-6",
        label="Opus 5.6",
        reasoning_efforts=["low", "medium", "high", "xhigh", "max"],
        default_reasoning_effort="high",
    ),
    IntelligenceModel(
        agent_provider="claude",
        id="claude-sonnet-5-6",
        label="Sonnet 5.6",
        reasoning_efforts=["low", "medium", "high", "xhigh", "max"],
        default_reasoning_effort="high",
    ),
    IntelligenceModel(
        agent_provider="claude",
        id="claude-fable-5-2",
        label="Fable 5.2",
        reasoning_efforts=["low", "medium", "high", "xhigh", "max"],
        default_reasoning_effort="high",
    ),
)


class IntelligenceModels(BaseModel):
    """The models an agent can run on here."""

    models: list[IntelligenceModel] = Field(
        description="Those whose agent provider is installed. The first is used when none is named"
    )
    problem: str | None = Field(default=None, description="What to do when there are none")

    def lines(self) -> list[str]:
        return [
            f"- {each.id}: {each.label}, with {', '.join(each.reasoning_efforts)}. "
            f"{each.default_reasoning_effort.capitalize()} unless another is named."
            for each in self.models
        ]


class AgentProviderStatus(BaseModel):
    """Whether an agent provider is installed and signed in here."""

    agent_provider: AgentProvider
    installed: bool = Field(description="Whether the tool was installed with it, and so with its runtime")
    signed_in: bool
    signed_in_with: str | None = Field(
        description="How, such as ChatGPT, an API key, or a cloud provider; None when not signed in"
    )
    problem: str | None = Field(description="What keeps it from running an agent, and what to do; None when it can")


class AgentProviders(BaseModel):
    """Every agent provider, in the order of `AGENT_PROVIDERS`."""

    agent_providers: list[AgentProviderStatus]

    def lines(self) -> list[str]:
        return [
            f"- {each.agent_provider}: signed in with {each.signed_in_with}"
            if each.signed_in
            else f"- {each.agent_provider}: {'not signed in' if each.installed else 'not installed'}. {each.problem}"
            for each in self.agent_providers
        ]


MediaKind = Literal["image", "sound-effect"]


class MediaModel(BaseModel):
    """A model that agents can make pictures or sounds with."""

    id: str = Field(description="Its provider and the provider's name for it, such as openai/gpt-image-2.6-flare")
    provider: str = Field(description="What people call the provider")
    label: str | None = Field(description="What people call the model; None when the provider chooses its own")
    problem: str | None = Field(
        default=None, description="What to do before it can be used; None when it can, or when it was not checked"
    )


class ModelsOfKind(BaseModel):
    """The models for one kind of thing."""

    kind: MediaKind
    models: list[MediaModel]
    default: str | None = Field(
        description="The one agents use until the person picks one, by its id: the first that is set up. None when none "
        "is, or for sound effects when that was not checked"
    )
    setup: str = Field(description="The page that says how to set the providers up")


class MediaModels(BaseModel):
    """What agents can make pictures and sounds with."""

    kinds: list[ModelsOfKind]


# endregion

# region: Runs

RunStatus = Literal["running", "done", "failed", "cancelled", "timed-out"]
RunEventKind = Literal["started", "agent", "steered", "checking", "checked", "finished", "failed"]


class RunUsage(BaseModel):
    """The tokens an agent's run used, as its agent provider counted them."""

    input_tokens: int = 0
    cached_input_tokens: int = Field(
        default=0, description="Those of the input that cost less, since they were sent before"
    )
    output_tokens: int = 0


class ChangedVideo(BaseModel):
    """What a run did to one video."""

    video: str
    title: str
    before: str = Field(description="The id of the version it was at, to compare with or go back to")
    started_from: str | None = Field(
        default=None,
        description="How the agent found the video, by an id that `restore_version` takes to take back what it did. None "
        "for a run that an earlier version of the tool kept",
    )
    version: Version | None = Field(
        description="The one with what the agent changed; None when that was only its title or the files linked in its plan"
    )
    with_person: bool = Field(default=False, description="Whether the person changed it meanwhile, which is in it too")
    export: Path | None = Field(default=None, description="The file it was exported to; None when it was not")
    export_problem: str | None = Field(
        default=None, description="Why it was not exported, when that is not about the video"
    )
    problems: list[Problem] = Field(
        default_factory=list, description="What is still wrong with it, which the agent was told of"
    )


class RunRecord(BaseModel):
    """One request to an agent, as runs.json keeps it while it runs and after."""

    id: str
    prompt: str
    chat: str | None = Field(default=None, description="The chat it is in, by its id")
    model: str
    reasoning_effort: ReasoningEffort
    export: bool = Field(default=True, description="Whether the video is exported at the end")
    makes_with: dict[MediaKind, str] = Field(
        default_factory=dict, description="The commands it makes things with that are not named, of the kinds picked"
    )
    session_id: str | None = Field(default=None, description="The agent provider's own name for the agent's session")
    goes_on: bool = Field(
        default=False, description="Whether its agent went on in the session of an earlier run in the chat"
    )
    status: RunStatus = "running"
    pid: int = Field(description="The process running it; a `running` run whose process is gone has crashed")
    started: datetime = Field(default_factory=lambda: datetime.now(UTC))
    finished: datetime | None = None
    usage: RunUsage = Field(default_factory=RunUsage)
    known: dict[str, str] = Field(
        default_factory=dict,
        description="What has the video as its agent left it, or last saw it, by the video's id: a version, or what is "
        "kept apart from them. A run that goes on in the session is told what changed since",
    )
    changed: list[ChangedVideo] = Field(default_factory=list, description="The video it is about, when it changed that")
    error: str | None = None


class RunEvent(BaseModel):
    """One line of a run's events.jsonl."""

    time: datetime = Field(default_factory=lambda: datetime.now(UTC))
    kind: RunEventKind
    text: str = Field(default="", description="What happened, for a person to read")
    data: dict[str, Any] = Field(default_factory=dict)


class RunResult(BaseModel):
    """How an agent's run ended."""

    run_id: str
    video: str = Field(description="The one whose chat it is in")
    chat: str
    status: RunStatus
    message: str = Field(default="", description="What the agent said last")
    changed: list[ChangedVideo] = Field(default_factory=list, description="The video it is about, when it changed that")
    usage: RunUsage = Field(default_factory=RunUsage)
    error: str | None = Field(default=None, description="Why it did not get to its end")


class VideoActivity(BaseModel):
    """What the agents of a video's chats did."""

    runs: list[RunRecord] = Field(description="Every run, oldest first")
    events: dict[str, list[RunEvent]] = Field(description="What happened in each, by its id")
    cursor: str | None = Field(default=None, description="What to read on from, for only what happened since")


# endregion

# region: Feedback

Fraction = Annotated[float, Field(ge=0, le=1)]


class Mark(BaseModel):
    """Something drawn on a frame to point at a part of it, in fractions of the canvas from its top left, or a note about
    all of the frame."""

    shape: Literal["box", "circle", "arrow", "sketch", "note"]
    points: list[tuple[Fraction, Fraction]] = Field(
        default_factory=list,
        description="Two opposite corners of a box or a circle's bounds, an arrow's tail and head, or a sketch's points; "
        "none for a note",
    )
    note: str = Field(default="", description="What was written at it")


class Reference(BaseModel):
    """Something of a video that a message is about."""

    kind: Literal["clip", "transition", "track", "marker", "asset", "moment", "range"]
    id: str | None = Field(default=None, description="The id in its sequence, or an asset's path; None for a time")
    sequence: str | None = None
    start: float | None = Field(default=None, description="Seconds into the sequence")
    end: float | None = None
    label: str = Field(description="What it was called when it was pointed at")
    marks: list[Mark] = Field(default_factory=list, description="What was drawn on the frame at `start`")
    revision: str | None = Field(default=None, description="The document's revision when it was pointed at")


class Message(BaseModel):
    id: str
    at: str
    author: Author
    text: str
    references: list[Reference] = Field(default_factory=list)
    files: list[str] = Field(
        default_factory=list, description="What was attached, each by its path in the video's folder, or its whole path"
    )
    run: str | None = Field(default=None, description="The run of an agent it began, was sent to, or came of")
    is_answer: bool = Field(default=False, description="Whether it is what the agent of the run said last")


class Chat(BaseModel):
    id: str
    title: str
    is_named: bool = Field(default=False, description="Whether it was given its title, and not named after its start")
    at: str = Field(description="When it was last written in")
    messages: list[Message] = Field(default_factory=list)


class Chats(BaseModel):
    chats: list[Chat] = Field(default_factory=list, description="The one written in last first")


class SentMessage(BaseModel):
    """A message once it is in a chat."""

    chat: Chat
    message: Message


class Prompt(BaseModel):
    """A message for an agent, with everything it refers to written out."""

    text: str


# endregion

# region: Windows app

# How an agent with a skills folder of its own gets the Agent Skill: a link to the shared copy, or a copy of its own.
SkillMode = Literal["symlink", "copy"]


class InstalledSkill(BaseModel):
    """The Windows app's Agent Skill, where it is installed."""

    agents: list[str] = Field(description="The agents it is for, as the skills CLI names them")
    mode: SkillMode


class WindowsApp(BaseModel):
    """What the Windows app that started the app's server is like now."""

    version: str
    update: str | None = Field(description="The newer version there is to update to; None when there is none")
    updating: bool
    start_at_sign_in: bool = Field(description="Whether it starts when the person signs in to Windows")
    skill: InstalledSkill | None = Field(default=None, description="None when the Agent Skill is not installed")


class SkillAgent(BaseModel):
    """An agent the skills CLI knows, which the Windows app's Agent Skill can be installed for."""

    id: str
    name: str
    folder: str = Field(description="Where it reads its skills from")
    shares: bool = Field(description="Whether it reads the shared folder, which always has the skill")
    detected: bool = Field(description="Whether it is on this computer")


class SkillAgents(BaseModel):
    """The agents, as the skills CLI lists them."""

    home: str = Field(description="The person's folder, which the agents' folders are in")
    shared: str = Field(description="The shared folder")
    agents: list[SkillAgent]
    installed: list[str] = Field(description="The ids of the agents on this computer that have the skill")


# endregion

# region: App


class RecentWorkspace(BaseModel):
    path: Path
    missing: bool = Field(description="Whether its folder is gone")


class AppWorkspaces(BaseModel):
    """The workspace the app shows, and those it offers to switch to."""

    current: Path | None = Field(description="None before one is picked")
    recent: list[RecentWorkspace] = Field(description="Those opened in the app, the one opened last first")


class OpenedWorkspaces(BaseModel):
    """The workspaces opened in the app, as they are kept, the one opened last first."""

    workspaces: list[Path] = Field(default_factory=list)


# Why a hotkey does not work: another program has its keys, or they cannot be one.
HotkeyProblem = Literal["taken", "not-a-hotkey"]


class PaneLayout(BaseModel):
    open: bool = True
    size: int | None = Field(default=None, description="Pixels; None for its default")


class DialogSize(BaseModel):
    width: int | None = None
    height: int | None = None


class RecordingPick(BaseModel):
    """What the person picked to record: a window or a monitor."""

    window: str | None = Field(
        default=None, description="The window's id, which is another one once it is opened again"
    )
    program: str = Field(default="", description="The window's program, by which it is found once it is opened again")
    monitor: int | None = None


class AppSettings(BaseModel):
    """The person's settings for the app, the same in every workspace."""

    theme: Literal["dark", "light", "system"] = "dark"
    files: PaneLayout = Field(default_factory=PaneLayout)
    chat: PaneLayout = Field(default_factory=PaneLayout)
    inspector: PaneLayout = Field(default_factory=PaneLayout)
    timeline: PaneLayout = Field(default_factory=PaneLayout)
    asset_view: Literal["list", "details", "grid"] = "list"
    asset_sort: Literal["name", "newest", "kind"] = "name"
    snapping: bool = True
    record_picks: list[RecordingPick] = Field(default_factory=list, description="What they picked last")
    record_sound: bool = True
    record_pointer: bool = True
    record_microphone: str | None = Field(
        default=None,
        description="The id of the microphone they record with, in whose place the system's default is used while it is "
        "not connected; None for none",
    )
    record_camera: str | None = Field(default=None, description="The same for a camera")
    record_quality: RecordingQuality = "high"
    record_fps: RecordingFps = 60
    record_size: int | None = Field(default=None, description="As in `start_recording`")
    record_shrink: bool = Field(default=False, description="Whether to make recordings smaller once they are over")
    export_quality: RecordingQuality = "high"
    export_size: int | None = Field(default=None, description="As in `export_video`")
    chat_model: str | None = Field(default=None, description="The model they picked last; None before they picked any")
    chat_effort: ReasoningEffort | None = Field(default=None, description="The reasoning effort they picked last")
    export_when_done: bool = Field(
        default=True,
        description="Whether a video is exported once an agent is done with it, also from the command line",
    )
    media_models: dict[MediaKind, str] = Field(
        default_factory=dict,
        description="The models agents make things with unless asked for another, as `list_media_models` has their "
        "ids, also from the command line",
    )
    record_hotkey: str | None = Field(
        default="Ctrl+Alt+F7",
        description="Starts and stops a recording, whatever program is in front: modifiers and a key; None for no keys",
    )
    dialogs: dict[str, DialogSize] = Field(default_factory=dict)


class VideoViewState(BaseModel):
    """Where the person left a video in the app."""

    sequence: str | None = None
    playhead: float = 0
    zoom: float | None = Field(default=None, description="Pixels a second on the timeline; None to fit the whole video")
    scroll: float = Field(default=0, description="Seconds at the timeline's left edge")
    range_in: float | None = None
    range_out: float | None = None
    closed_folders: list[str] = Field(
        default_factory=list, description="The folders of its files that are closed, such as assets/interviews"
    )


class Draft(BaseModel):
    """The message the person is writing in a chat in the app, until they send it."""

    text: str = ""
    references: list[Reference] = Field(
        default_factory=list, description="The marked frames they added, and what they kept"
    )
    files: list[Path] = Field(default_factory=list, description="What they attached")


class Drafts(Draft):
    """What the person is writing about a video: in a chat not started yet, and in each of the others."""

    chats: dict[str, Draft] = Field(default_factory=dict, description="By the chat's id")
    marked: list[Reference] = Field(
        default_factory=list, description="The frames they marked, for any chat, until a message with them is sent"
    )


class AttachableFile(BaseModel):
    """A file the app offers to attach to a message."""

    name: str
    path: Path
    kind: AssetKind
    folder: str = Field(default="", description="Where it is in the folder that is listed")
    modified: str = ""


class AttachableFiles(BaseModel):
    """What there is to attach besides the files of the video."""

    used: list[AttachableFile] = Field(description="Those attached before, the latest first")
    pinned: list[AttachableFile]
    folders: list[Path] = Field(description="The folders the person added to attach files from")


class AttachableFolder(BaseModel):
    """The files in one of the folders the person added."""

    files: list[AttachableFile]
    is_cut: bool = Field(description="Whether there are more than are listed")


class PinnedFiles(BaseModel):
    """What the person pinned for attaching, as it is kept for the workspace."""

    files: list[Path] = Field(default_factory=list)
    folders: list[Path] = Field(default_factory=list)


class AskedAgent(BaseModel):
    """What became of a message for an agent."""

    chats: Chats
    chat: str = Field(description="The id of the chat it is in")
    run: str = Field(description="The id of the run it began, or was sent to")


class OpenVideo(BaseModel):
    """A video as the app opens it, and where the stage reads it from."""

    video: Video
    view: VideoViewState
    drafts: Drafts
    stage: str = Field(description="The URL of the page that draws it")
    files: str = Field(description="The URL its own files are under, with no slash at the end")
    media: str = Field(description="The URL its files, thumbs, and cache are under, with no slash at the end")


class ChosenFolder(BaseModel):
    """The folder the person chose in the folder dialog."""

    path: Path | None = Field(description="None when they cancelled")


class ChosenFiles(BaseModel):
    """The files, or the folder of files, the person chose in a dialog."""

    paths: list[Path] = Field(description="Empty when they cancelled")


class MicrophoneLevel(BaseModel):
    """How loud a microphone is before it is recorded."""

    level: float | None = Field(
        description="From 0 to 1, the loudest since it was last read; None while anything is recorded"
    )


class SourcePicture(BaseModel):
    """What something that can be recorded shows now."""

    picture: str | None = Field(description="A data URL; None when it cannot be drawn, or there is none yet")


class HotkeyFailure(BaseModel):
    """Why what the hotkey was pressed for was not done, for the app to say, since the press has nobody to answer."""

    number: int = Field(description="How many there were with it, so a page knows one it has not shown")
    video: str | None = Field(description="The id of the video it was for")
    message: str
    reason: str | None


class AppRecording(BaseModel):
    """The recording the app makes, and what became of those before it."""

    video: str | None = Field(default=None, description="The id of the video it is for; None when there is none")
    progress: RecordingProgress = Field(default_factory=RecordingProgress)
    waiting: list[Path] = Field(
        default_factory=list, description="The folders of the videos with recordings that `take_recording` gives"
    )
    hotkey_failure: HotkeyFailure | None = Field(default=None, description="The last one; None when there was none")


class TakenRecording(BaseModel):
    """A recording of the app that is over."""

    recorded: RecordedFiles | None = Field(description="None when there is none left to take")


class AppExport(BaseModel):
    """The export the app makes, or the last one it made."""

    video: str | None = Field(default=None, description="The id of the video it is of; None when there is none")
    done: float = Field(default=0, description="How much of it is made, from 0 to 1")
    exported: ExportedVideo | None = Field(default=None, description="What it made; None until then")
    problem: str | None = Field(default=None, description="Why it ended without a file; None when it did not")


class AppHotkey(BaseModel):
    """How the hotkey in the app's settings is doing."""

    is_supported: bool = Field(description="Whether the app can take a hotkey on this system, which is on Windows")
    problem: HotkeyProblem | None = Field(description="Why it does not work; None when it does, or has no keys")


class AssetPath(BaseModel):
    """What a file or a folder of a video's assets is named once it was made, moved, or copied."""

    path: str = Field(description="Numbered when the one asked for was taken")


class Done(BaseModel):
    """What a tool that returns nothing returns."""


class VideoChanges(BaseModel):
    """What tells the app that a part of a video changed on disk: each changes when that part does."""

    document: str
    assets: str
    references: str = Field(description="Without what is in the linked folders, which may be too much to look through")
    components: str
    versions: str
    chats: str
    runs: str
    plan: str = Field(description="Empty unless a person changed the plan and no agent was told of it yet")


# endregion
