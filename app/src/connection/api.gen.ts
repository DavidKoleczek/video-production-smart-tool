// Written by `uv run build-app.py types` from the tools the app calls, in
// src/video_production/capabilities/app/view_tools.py. Change them there, not here.

export type AgentProviderArguments = {
  agent_provider: "codex" | "claude";
};

/** The export the app makes, or the last one it made. */
export type AppExport = {
  /** The id of the video it is of; None when there is none */
  video: string | null;
  /** How much of it is made, from 0 to 1 */
  done: number;
  /** What it made; None until then */
  exported: ExportedVideo | null;
  /** Why it ended without a file; None when it did not */
  problem: string | null;
};

/** How the hotkey in the app's settings is doing. */
export type AppHotkey = {
  /** Whether the app can take a hotkey on this system, which is on Windows */
  is_supported: boolean;
  /** Why it does not work; None when it does, or has no keys */
  problem: "taken" | "not-a-hotkey" | null;
};

/** The recording the app makes, and what became of those before it. */
export type AppRecording = {
  /** The id of the video it is for; None when there is none */
  video: string | null;
  progress: RecordingProgress;
  /** The folders of the videos with recordings that `take_recording` gives */
  waiting: string[];
  /** The last one; None when there was none */
  hotkey_failure: HotkeyFailure | null;
};

/** The person's settings for the app, the same in every workspace. */
export type AppSettings = {
  theme: "dark" | "light" | "system";
  files: PaneLayout;
  chat: PaneLayout;
  inspector: PaneLayout;
  timeline: PaneLayout;
  asset_view: "list" | "details" | "grid";
  asset_sort: "name" | "newest" | "kind";
  snapping: boolean;
  /** What they picked last */
  record_picks: RecordingPick[];
  record_sound: boolean;
  record_pointer: boolean;
  /** The id of the microphone they record with, in whose place the system's default is used while it is not connected; None for none */
  record_microphone: string | null;
  /** The same for a camera */
  record_camera: string | null;
  record_quality: "highest" | "high" | "smaller";
  record_fps: 30 | 60;
  /** As in `start_recording` */
  record_size: number | null;
  /** Whether to make recordings smaller once they are over */
  record_shrink: boolean;
  export_quality: "highest" | "high" | "smaller";
  /** As in `export_video` */
  export_size: number | null;
  /** The model they picked last; None before they picked any */
  chat_model: string | null;
  /** The reasoning effort they picked last */
  chat_effort: "low" | "medium" | "high" | "xhigh" | "max" | "ultra" | "persistent" | null;
  /** Whether a video is exported once an agent is done with it, also from the command line */
  export_when_done: boolean;
  /** The models agents make things with unless asked for another, as `list_media_models` has their ids, also from the command line */
  media_models: Record<string, string>;
  /** Starts and stops a recording, whatever program is in front: modifiers and a key; None for no keys */
  record_hotkey: string | null;
  dialogs: Record<string, DialogSize>;
};

/** The workspace the app shows, and those it offers to switch to. */
export type AppWorkspaces = {
  /** None before one is picked */
  current: string | null;
  /** Those opened in the app, the one opened last first */
  recent: RecentWorkspace[];
};

/** An effect on a clip or a track, with what was set on it. */
export type AppliedEffect = {
  id: string;
  component: string;
  params: Record<string, Keys | JsonValue>;
  /** How far into it the clip starts, as after a split */
  source_in: number;
  /** How long it is in itself; None for as long as the clip */
  length: number | null;
  enabled: boolean;
};

export type AskAgentArguments = {
  /** As `list_videos` names it in `id` */
  video: string;
  text: string;
  /** The chat's id; None to start one */
  chat?: string | null;
  /** What it points at */
  references?: Reference[];
  /** What is attached, of what the app offers */
  files?: string[];
  /** As `list_intelligence_models` names it in `id` */
  model?: string | null;
  reasoning_effort?: "low" | "medium" | "high" | "xhigh" | "max" | "ultra" | "persistent" | null;
};

/** What became of a message for an agent. */
export type AskedAgent = {
  chats: Chats;
  /** The id of the chat it is in */
  chat: string;
  /** The id of the run it began, or was sent to */
  run: string;
};

/** A file in a video's `assets` folder, or one of its references. */
export type Asset = {
  /** In the video's folder, such as assets/city.mp4 */
  path: string;
  kind: "video" | "image" | "audio" | "other";
  size_bytes: number;
  modified: string;
  /** Seconds; None for a picture, or when it cannot be read */
  duration: number | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  has_audio: boolean;
};

export type AssetArguments = {
  /** As `list_videos` names it in `id` */
  video: string;
  /** Its path in the video's folder, such as assets/city.mp4 or .references/mood.png */
  path: string;
};

/** What was brought into a video's assets. */
export type AssetImports = {
  /** The paths the new files have in the video's folder */
  assets: string[];
  refused: AssetRefusal[];
};

/** The files a video is made from, as they are on disk. */
export type AssetListing = {
  directory: string;
  assets: Asset[];
  /** Every folder they are in, such as assets/interviews, and those that hold no file */
  folders: string[];
};

/** What a file or a folder of a video's assets is named once it was made, moved, or copied. */
export type AssetPath = {
  /** Numbered when the one asked for was taken */
  path: string;
};

/** A file that was not brought in. */
export type AssetRefusal = {
  name: string;
  reason: string | null;
  message: string;
};

/** A file the app offers to attach to a message. */
export type AttachableFile = {
  name: string;
  path: string;
  kind: "video" | "image" | "audio" | "other";
  /** Where it is in the folder that is listed */
  folder: string;
  modified: string;
};

/** What there is to attach besides the files of the video. */
export type AttachableFiles = {
  /** Those attached before, the latest first */
  used: AttachableFile[];
  pinned: AttachableFile[];
  /** The folders the person added to attach files from */
  folders: string[];
};

/** The files in one of the folders the person added. */
export type AttachableFolder = {
  files: AttachableFile[];
  /** Whether there are more than are listed */
  is_cut: boolean;
};

export type Author = {
  kind: "person" | "agent";
  name: string | null;
};

export type Canvas = {
  width: number;
  height: number;
  background: string;
};

export type ChangeWindowsAppArguments = {
  /** Whether it starts when the person signs in to Windows; None to leave it */
  start_at_sign_in?: boolean | null;
};

/** What a run did to one video. */
export type ChangedVideo = {
  video: string;
  title: string;
  /** The id of the version it was at, to compare with or go back to */
  before: string;
  /** How the agent found the video, by an id that `restore_version` takes to take back what it did. None for a run that an earlier version of the tool kept */
  started_from: string | null;
  /** The one with what the agent changed; None when that was only its title or the files linked in its plan */
  version: Version | null;
  /** Whether the person changed it meanwhile, which is in it too */
  with_person: boolean;
  /** The file it was exported to; None when it was not */
  export: string | null;
  /** Why it was not exported, when that is not about the video */
  export_problem: string | null;
  /** What is still wrong with it, which the agent was told of */
  problems: Problem[];
};

export type Chat = {
  id: string;
  title: string;
  /** Whether it was given its title, and not named after its start */
  is_named: boolean;
  /** When it was last written in */
  at: string;
  messages: Message[];
};

export type ChatArguments = {
  /** As `list_videos` names it in `id` */
  video: string;
  /** As `read_chats` names it in `id` */
  chat: string;
};

export type Chats = {
  /** The one written in last first */
  chats: Chat[];
};

export type Choice = {
  value: string;
  label: string;
};

export type ChooseAssetsArguments = {
  /** True to ask for a folder of files */
  folders?: boolean;
};

export type ChooseWorkspaceArguments = {
  /** True to ask for a new workspace's folder: one they pick or make in the dialog, or name there, which is then made */
  is_new?: boolean;
};

/** The files, or the folder of files, the person chose in a dialog. */
export type ChosenFiles = {
  /** Empty when they cancelled */
  paths: string[];
};

/** The folder the person chose in the folder dialog. */
export type ChosenFolder = {
  /** None when they cancelled */
  path: string | null;
};

/** Something that plays for a stretch of a track. */
export type Clip = {
  track: string;
  start: number;
  duration: number;
  content: MediaContent | GeneratedContent | SequenceContent;
  /** What the person calls it; None for its content's own name */
  name: string | null;
  /** The label on the timeline; None for its kind's own */
  color: "blue" | "lilac" | "rose" | "peach" | "butter" | "mint" | "sage" | "stone" | null;
  enabled: boolean;
  layout: Layout;
  sound: Sound;
  /** In the order they are applied */
  effects: AppliedEffect[];
  /** Why it is there, for whoever edits it next */
  note: string | null;
  /** Anything else, by the name of the tool it is for */
  meta: Record<string, JsonValue>;
};

/** A component a video can use. */
export type Component = {
  format: 1;
  kind: "generator" | "effect" | "transition";
  /** What an effect works on */
  medium: "picture" | "sound";
  title: string;
  description: string;
  /** The heading it is under in the library */
  category: string | null;
  /** How it is drawn: `module` for a JavaScript module, `page` for an HTML page of its own */
  runtime: string;
  /** The file it starts from, in its folder */
  entry: string;
  /** Seconds it is given at first */
  duration: number | null;
  params: Parameter[];
  ref: string;
  directory: string;
  /** Why it cannot be used, when its manifest cannot be read */
  problem: string | null;
};

export type ComponentLibrary = {
  components: Component[];
};

export type CopyComponentArguments = {
  /** As `list_videos` names it in `id` */
  video: string;
  /** The component to copy, such as builtin/title */
  ref: string;
  /** What to call the copy */
  name: string;
};

export type CreatePlanArguments = {
  /** As `list_videos` names it in `id` */
  video: string;
  /** Whether to leave out what is on the timeline */
  blank?: boolean;
};

export type CreateVideoArguments = {
  title: string;
  /** The canvas's, in pixels, as is `height` */
  width?: number;
  height?: number;
  fps?: number;
  /** Whether to start it with a blank plan */
  plan?: boolean;
};

export type DialogSize = {
  width: number | null;
  height: number | null;
};

/** What a tool that returns nothing returns. */
export type Done = Record<string, never>;

/** The message the person is writing in a chat in the app, until they send it. */
export type Draft = {
  text: string;
  /** The marked frames they added, and what they kept */
  references: Reference[];
  /** What they attached */
  files: string[];
};

/** What the person is writing about a video: in a chat not started yet, and in each of the others. */
export type Drafts = {
  text: string;
  /** The marked frames they added, and what they kept */
  references: Reference[];
  /** What they attached */
  files: string[];
  /** By the chat's id */
  chats: Record<string, Draft>;
  /** The frames they marked, for any chat, until a message with them is sent */
  marked: Reference[];
};

/** Has a track's sound step down while something plays on others, as music does under a voice. */
export type Ducking = {
  /** The tracks it makes room for */
  under: string[];
  gain_db: number;
  /** How long it takes to step down, which it does ahead of the sound */
  attack: number;
  /** How long it takes to come back */
  release: number;
};

/** What was exported of a video. */
export type ExportListing = {
  /** What `export_video` calls the next, unless it is given a name */
  name: string;
  /** The names of the files in the video's `exports` folder */
  files: string[];
};

/** A video as a file of its own. */
export type ExportedVideo = {
  file: string;
  duration: number;
  width: number;
  height: number;
  fps: number;
};

/** Frames of a video evenly spaced in time, side by side in one picture. */
export type Filmstrip = {
  /** The picture's name in the video's cache */
  file: string;
  count: number;
  /** Seconds from one frame to the next; the first is at 0 */
  interval: number;
  tile_width: number;
  tile_height: number;
};

export type FolderArguments = {
  /** As `list_attachable` has it in `folders` */
  folder: string;
};

/** A line of versions. Each video starts on one, and trying another direction makes another. */
export type Fork = {
  id: string;
  name: string;
  /** Its newest version */
  head: string;
};

export type ForkArguments = {
  /** As `list_videos` names it in `id` */
  video: string;
  /** As `list_versions` names it in `id` */
  fork: string;
};

export type ForkVersionArguments = {
  /** As `list_videos` names it in `id` */
  video: string;
  /** What to call the new fork */
  name: string;
  /** The version it starts from; None for the video as it is now */
  version?: string | null;
};

/** A picture made by a component as it plays: a title, a motion graphic, a drawn or a code-driven scene. */
export type GeneratedContent = {
  type: "generated";
  component: string;
  /** Those that differ from the component's defaults */
  params: Record<string, Keys | JsonValue>;
  /** How far into it the clip starts, as after a split */
  source_in: number;
  /** How long it is in itself, of which the clip plays a part; None for as long as the clip */
  length: number | null;
  /** What anything random in it is drawn from */
  seed: number;
  step: number | null;
};

export type HearMicrophoneArguments = {
  /** As `list_recording_sources` names it in `id`; None to stop listening to it */
  microphone: string | null;
};

/** Why what the hotkey was pressed for was not done, for the app to say, since the press has nobody to answer. */
export type HotkeyFailure = {
  /** How many there were with it, so a page knows one it has not shown */
  number: number;
  /** The id of the video it was for */
  video: string | null;
  message: string;
  reason: string | null;
};

export type ImportAssetsArguments = {
  /** As `list_videos` names it in `id` */
  video: string;
  /** Files and folders on this machine, as `choose_assets` returns them */
  paths: string[];
  /** The folder in `assets` or `.references` to put them in; None for the top of `assets` */
  folder?: string | null;
};

export type InstallSkillArguments = {
  /** Ids from `list_skill_agents`; those that read the shared folder have it anyway */
  agents: string[];
  /** How an agent with a folder of its own gets it: a link to the shared copy, or a copy */
  mode: "symlink" | "copy";
};

/** The Windows app's Agent Skill, where it is installed. */
export type InstalledSkill = {
  /** The agents it is for, as the skills CLI names them */
  agents: string[];
  mode: "symlink" | "copy";
};

/** An AI model that a model-backed capability can run on. */
export type IntelligenceModel = {
  agent_provider: "codex" | "claude";
  /** The agent provider's own model ID */
  id: string;
  label: string;
  reasoning_efforts: ("low" | "medium" | "high" | "xhigh" | "max" | "ultra" | "persistent")[];
  default_reasoning_effort: "low" | "medium" | "high" | "xhigh" | "max" | "ultra" | "persistent";
};

/** The models an agent can run on here. */
export type IntelligenceModels = {
  /** Those whose agent provider is installed. The first is used when none is named */
  models: IntelligenceModel[];
  /** What to do when there are none */
  problem: string | null;
};

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

/** A value at a moment, and how it goes from there to the next. */
export type Key = {
  /** Seconds from the clip's start */
  t: number;
  v: JsonValue;
  /** How the value goes from this key to the next */
  ease: "linear" | "hold" | "in" | "out" | "in-out" | [number, number, number, number];
};

/** A value that changes over a clip. */
export type Keys = {
  $keys: Key[];
};

/** Where a clip's picture sits on the canvas. */
export type Layout = {
  /** Its center, as a fraction of the canvas's width */
  x: Keys | number;
  /** Its center, as a fraction of the canvas's height */
  y: Keys | number;
  scale: Keys | number;
  /** Degrees, clockwise */
  rotation: Keys | number;
  opacity: Keys | number;
  /** How the picture fills the canvas at a scale of 1 */
  fit: "contain" | "cover" | "fill";
  /** What is cut off the top, right, bottom, and left, as fractions */
  crop: [number, number, number, number];
  blend: "normal" | "multiply" | "screen" | "overlay" | "darken" | "lighten" | "soft-light" | "hard-light" | "difference" | "plus-lighter";
};

export type LinkFolderArguments = {
  /** As `list_videos` names it in `id` */
  video: string;
  /** A folder on this machine, as `choose_linked_folder` returns it */
  folder: string;
};

/** A folder elsewhere on the computer that is among a video's references, and stays where it is. */
export type LinkedFolder = {
  /** What it goes by in the video's folder, such as .references/footage */
  path: string;
  /** Where it is */
  folder: string;
  /** Whether it is not there now, as when its drive is not connected */
  is_missing: boolean;
  /** Whether it has more files than are listed */
  is_cut: boolean;
};

export type ListMediaModelsArguments = {
  /** Whether to look which are set up, which takes a few seconds */
  checked: boolean;
};

/** Something drawn on a frame to point at a part of it, in fractions of the canvas from its top left, or a note about all of the frame. */
export type Mark = {
  shape: "box" | "circle" | "arrow" | "sketch" | "note";
  /** Two opposite corners of a box or a circle's bounds, an arrow's tail and head, or a sketch's points; none for a note */
  points: [number, number][];
  /** What was written at it */
  note: string;
};

/** A named moment of the video, or with a duration a named stretch, such as a scene. */
export type Marker = {
  start: number;
  duration: number;
  label: string;
  color: "blue" | "lilac" | "rose" | "peach" | "butter" | "mint" | "sage" | "stone" | null;
};

/** Footage, a picture, or sound from a file. */
export type MediaContent = {
  type: "media";
  /** The file's path in the video's folder, such as assets/city.mp4 */
  asset: string;
  /** Where in the file the clip starts, in seconds */
  source_in: number;
  speed: number;
  loop: boolean;
  step: number | null;
};

/** A model that agents can make pictures or sounds with. */
export type MediaModel = {
  /** Its provider and the provider's name for it, such as openai/gpt-image-2.6-flare */
  id: string;
  /** What people call the provider */
  provider: string;
  /** What people call the model; None when the provider chooses its own */
  label: string | null;
  /** What to do before it can be used; None when it can, or when it was not checked */
  problem: string | null;
};

/** What agents can make pictures and sounds with. */
export type MediaModels = {
  kinds: ModelsOfKind[];
};

export type Message = {
  id: string;
  at: string;
  author: Author;
  text: string;
  references: Reference[];
  /** What was attached, each by its path in the video's folder, or its whole path */
  files: string[];
  /** The run of an agent it began, was sent to, or came of */
  run: string | null;
  /** Whether it is what the agent of the run said last */
  is_answer: boolean;
};

/** How loud a microphone is before it is recorded. */
export type MicrophoneLevel = {
  /** From 0 to 1, the loudest since it was last read; None while anything is recorded */
  level: number | null;
};

/** The models for one kind of thing. */
export type ModelsOfKind = {
  kind: "image" | "sound-effect";
  models: MediaModel[];
  /** The one agents use until the person picks one, by its id: the first that is set up. None when none is, or for sound effects when that was not checked */
  default: string | null;
  /** The page that says how to set the providers up */
  setup: string;
};

/** What a tool that takes nothing takes. */
export type NoArguments = Record<string, never>;

/** A video as the app opens it, and where the stage reads it from. */
export type OpenVideo = {
  video: Video;
  view: VideoViewState;
  drafts: Drafts;
  /** The URL of the page that draws it */
  stage: string;
  /** The URL its own files are under, with no slash at the end */
  files: string;
  /** The URL its files, thumbs, and cache are under, with no slash at the end */
  media: string;
};

export type OpenWindowArguments = {
  /** As `list_recording_sources` names it in `id` */
  window: string;
};

export type PaneLayout = {
  open: boolean;
  /** Pixels; None for its default */
  size: number | null;
};

/** One thing to set on a component, which the inspector makes a control of. */
export type Parameter = {
  /** Its key in `params` */
  id: string;
  label: string;
  type: "number" | "text" | "bool" | "choice" | "color" | "asset" | "json";
  default: JsonValue;
  description: string | null;
  /** The heading it is under in the inspector */
  group: string | null;
  /** Whether it takes keys; only numbers and colors do */
  animatable: boolean;
  unit: string | null;
  /** The least it can be */
  min: number | null;
  /** The most it can be */
  max: number | null;
  /** Where its slider starts, when above `min` */
  soft_min: number | null;
  /** Where its slider ends, when below `max` */
  soft_max: number | null;
  step: number | null;
  /** Whether a text takes more than one line */
  multiline: boolean;
  /** What a choice is between */
  choices: Choice[];
  /** The kinds of file an asset can be; all when empty */
  accepts: ("video" | "image" | "audio" | "other")[];
};

/** How loud a file is over time. */
export type Peaks = {
  /** Values a second */
  rate: number;
  /** The loudest sample of each step, from 0 to 1 */
  peaks: number[];
};

export type PinArguments = {
  /** A file, or a folder to attach files from */
  path: string;
  /** False to take it out */
  is_pinned: boolean;
};

export type PlaceAssetArguments = {
  /** As `list_videos` names it in `id` */
  video: string;
  /** Its path in the video's folder, such as assets/city.mp4 or .references/mood.png */
  path: string;
  /** The path to give it, or its copy; when it is taken, the next free one like it is used */
  to: string;
};

/** An asset used in a section, linked to a project file when available. */
export type PlanAsset = {
  id: string;
  /** The file's path in the video's folder, such as assets/demo.mp4 */
  asset: string | null;
  /** What the asset is, or which moment in it is used */
  description: string;
};

/** One section of a video's plan. */
export type PlanSection = {
  id: string;
  /** Short 1-4 word section label, such as Intro or Drafting sounds */
  title: string;
  /** High-level summary of the section in a short sentence or less */
  summary: string;
  /** Whether it is folded in the app */
  collapsed: boolean;
  /** Estimated length in seconds; None to infer from narration when present */
  duration: number | null;
  /** The marker of the main sequence that spans it */
  markerId: string | null;
  /** How the section enters, if anything specific */
  transitionIn: string;
  /** How the section leaves, if anything specific */
  transitionOut: string;
  /** Text shown on screen during the section, organized by timestamp */
  onScreenText: PlanTextCue[];
  /** Spoken narration or voice transcription as Markdown */
  narration: string;
  /** Assets used in the section */
  assets: PlanAsset[];
  /** Ordered bullet points of everything in the section as Markdown */
  bullets: string;
};

/** Text shown on screen during a section, optionally tied to a timestamp. */
export type PlanTextCue = {
  id: string;
  /** Timestamp or short span within the section, such as 0:00 or 0:02.5 */
  at: string;
  /** The text shown on screen */
  text: string;
};

/** Something in a document that does not hold together. The video still opens and plays around it. */
export type Problem = {
  /** The path in the document, such as sequences.main.clips.title.start, with tracks and effects by their ids */
  where: string;
  message: string;
};

/** A message for an agent, with everything it refers to written out. */
export type Prompt = {
  text: string;
};

export type ReadActivityArguments = {
  /** As `list_videos` names it in `id` */
  video: string;
  /** The `cursor` of the last answer; None to read all */
  after?: string | null;
};

export type ReadHotkeyArguments = {
  /** Let go of the hotkey for the next 2 seconds, so the person can type its keys in the app */
  hold?: boolean;
};

export type ReadPromptArguments = {
  /** As `list_videos` names it in `id` */
  video: string;
  /** As `read_chats` names it in `id` */
  chat: string;
  /** The id of the message in it */
  message: string;
};

export type RecentWorkspace = {
  path: string;
  /** Whether its folder is gone */
  missing: boolean;
};

/** One of the things that were recorded. */
export type RecordedFile = {
  /** In the video's folder, such as assets/recordings/demo.mp4 */
  path: string;
  /** What was recorded in it */
  kind: "monitor" | "window" | "camera" | "microphone" | "terminal" | "web";
  duration: number;
  /** Whether what is heard in it is in another of the files too, as a window's sound is in that of a monitor, so only one of them is to be heard */
  repeats_sound: boolean;
  /** What ended it before it was stopped, as when its window was closed or its camera was unplugged; None otherwise */
  ended_by: string | null;
};

/** What a recording left in a video's assets. */
export type RecordedFiles = {
  /** One for each monitor, by number, then for each window, as they were named, and then for the camera and the microphone. They start together */
  files: RecordedFile[];
  /** That of the longest */
  duration: number;
};

/** A microphone or a camera that can be recorded. */
export type RecordingDevice = {
  /** What `start_recording` takes for it, which stays the same */
  id: string;
  name: string;
};

/** A monitor that can be recorded. */
export type RecordingMonitor = {
  /** Counts from 1, the main one, then from left to right */
  number: number;
  width: number;
  height: number;
  is_main: boolean;
};

/** What the person picked to record: a window or a monitor. */
export type RecordingPick = {
  /** The window's id, which is another one once it is opened again */
  window: string | null;
  /** The window's program, by which it is found once it is opened again */
  program: string;
  monitor: number | null;
};

/** How far a recording has come. */
export type RecordingProgress = {
  seconds: number;
  /** How loud what programs play is now, from 0 to 1; None when it is not recorded, or before any came */
  level: number | null;
  /** The same for the microphone */
  microphone_level: number | null;
  /** Whether it was stopped, and its files are being made */
  is_saving: boolean;
  /** How much of making its files smaller is done, from 0 to 1; None while it is not */
  shrunk: number | null;
  /** Whether it is over, by itself or stopped, and `stop` answers */
  has_ended: boolean;
};

/** What there is to record on this computer. */
export type RecordingSources = {
  /** The one in front first */
  windows: RecordingWindow[];
  monitors: RecordingMonitor[];
  /** The system's default first */
  microphones: RecordingDevice[];
  cameras: RecordingDevice[];
};

/** A window that can be recorded. */
export type RecordingWindow = {
  /** What `start_recording` takes for it. It is another one once the window is opened again */
  id: string;
  title: string;
  /** What its program's file is called, such as notepad; empty when it is not known */
  program: string;
  /** Pixels; None while it is minimized, as is `height` */
  width: number | null;
  height: number | null;
  /** Nothing draws it until it is open, so `start_recording` opens it */
  is_minimized: boolean;
};

/** Something of a video that a message is about. */
export type Reference = {
  kind: "clip" | "transition" | "track" | "marker" | "asset" | "moment" | "range";
  /** The id in its sequence, or an asset's path; None for a time */
  id: string | null;
  sequence: string | null;
  /** Seconds into the sequence */
  start: number | null;
  end: number | null;
  /** What it was called when it was pointed at */
  label: string;
  /** What was drawn on the frame at `start` */
  marks: Mark[];
  /** The document's revision when it was pointed at */
  revision: string | null;
};

/** What a video is to be like or to draw on, which is not part of it. The path of a file in a linked folder starts with that of the folder. */
export type ReferenceListing = {
  directory: string;
  assets: Asset[];
  /** Every folder they are in, such as assets/interviews, and those that hold no file */
  folders: string[];
  linked: LinkedFolder[];
};

export type RenameChatArguments = {
  /** As `list_videos` names it in `id` */
  video: string;
  /** As `read_chats` names it in `id` */
  chat: string;
  name: string;
};

export type RenameForkArguments = {
  /** As `list_videos` names it in `id` */
  video: string;
  /** As `list_versions` names it in `id` */
  fork: string;
  name: string;
};

/** One line of a run's events.jsonl. */
export type RunEvent = {
  time: string;
  kind: "started" | "agent" | "steered" | "checking" | "checked" | "finished" | "failed";
  /** What happened, for a person to read */
  text: string;
  data: Record<string, unknown>;
};

/** One request to an agent, as runs.json keeps it while it runs and after. */
export type RunRecord = {
  id: string;
  prompt: string;
  /** The chat it is in, by its id */
  chat: string | null;
  model: string;
  reasoning_effort: "low" | "medium" | "high" | "xhigh" | "max" | "ultra" | "persistent";
  /** Whether the video is exported at the end */
  export: boolean;
  /** The commands it makes things with that are not named, of the kinds picked */
  makes_with: Record<string, string>;
  /** The agent provider's own name for the agent's session */
  session_id: string | null;
  /** Whether its agent went on in the session of an earlier run in the chat */
  goes_on: boolean;
  status: "running" | "done" | "failed" | "cancelled" | "timed-out";
  /** The process running it; a `running` run whose process is gone has crashed */
  pid: number;
  started: string;
  finished: string | null;
  usage: RunUsage;
  /** What has the video as its agent left it, or last saw it, by the video's id: a version, or what is kept apart from them. A run that goes on in the session is told what changed since */
  known: Record<string, string>;
  /** The video it is about, when it changed that */
  changed: ChangedVideo[];
  error: string | null;
};

/** The tokens an agent's run used, as its agent provider counted them. */
export type RunUsage = {
  input_tokens: number;
  /** Those of the input that cost less, since they were sent before */
  cached_input_tokens: number;
  output_tokens: number;
};

export type SaveDraftArguments = {
  /** As `list_videos` names it in `id` */
  video: string;
  /** The id of the chat it is for; None for one not started yet */
  chat?: string | null;
  draft: Draft;
};

export type SaveMarkedArguments = {
  /** As `list_videos` names it in `id` */
  video: string;
  frames: Reference[];
};

export type SaveSettingsArguments = {
  /** What `read_app_settings` returns, changed */
  settings: AppSettings;
};

export type SaveVersionArguments = {
  /** As `list_videos` names it in `id` */
  video: string;
  /** What it is called; empty for its number */
  label: string;
};

export type SaveVideoArguments = {
  /** As `list_videos` names it in `id` */
  video: string;
  document: VideoDocument;
  /** The document it was edited from, so what others changed meanwhile is kept */
  base?: VideoDocument | null;
};

export type SaveViewArguments = {
  /** As `list_videos` names it in `id` */
  video: string;
  view: VideoViewState;
};

/** A document as it was kept, which has what others changed since it was read. */
export type SavedVideo = {
  revision: string;
  document: VideoDocument;
  /** The paths changed both here and elsewhere, which kept what was saved here */
  conflicts: string[];
  problems: Problem[];
};

export type SeeCameraArguments = {
  /** As `list_recording_sources` names it in `id`; None to turn it off */
  camera: string | null;
};

export type SendMessageArguments = {
  /** As `list_videos` names it in `id` */
  video: string;
  text: string;
  /** The chat's id; None to start one */
  chat?: string | null;
  /** What it points at */
  references?: Reference[];
};

/** One timeline. */
export type Sequence = {
  name: string | null;
  /** Visual tracks from the bottom of the picture to the top, and audio tracks from the first down */
  tracks: Track[];
  clips: Record<string, Clip>;
  transitions: Record<string, Transition>;
  markers: Record<string, Marker>;
};

/** Another sequence of the same video, played as one clip. */
export type SequenceContent = {
  type: "sequence";
  sequence: string;
  source_in: number;
};

export type ShowAssetArguments = {
  /** As `list_videos` names it in `id` */
  video: string;
  /** A file's or a folder's path, or `.references`; None for `assets` itself */
  path?: string | null;
};

export type ShowComponentArguments = {
  /** As `list_videos` names it in `id` */
  video: string;
  /** As `list_components` names it in `ref` */
  ref: string;
};

/** An agent the skills CLI knows, which the Windows app's Agent Skill can be installed for. */
export type SkillAgent = {
  id: string;
  name: string;
  /** Where it reads its skills from */
  folder: string;
  /** Whether it reads the shared folder, which always has the skill */
  shares: boolean;
  /** Whether it is on this computer */
  detected: boolean;
};

/** The agents, as the skills CLI lists them. */
export type SkillAgents = {
  /** The person's folder, which the agents' folders are in */
  home: string;
  /** The shared folder */
  shared: string;
  agents: SkillAgent[];
  /** The ids of the agents on this computer that have the skill */
  installed: string[];
};

/** How a clip's sound is played. */
export type Sound = {
  gain_db: Keys | number;
  /** From -1, left, to 1, right */
  pan: Keys | number;
  fade_in: number;
  fade_out: number;
  muted: boolean;
};

export type SourceArguments = {
  /** As `list_recording_sources` names it in `id` */
  window?: string | null;
  /** Its number, in place of a window */
  monitor?: number | null;
};

/** What something that can be recorded shows now. */
export type SourcePicture = {
  /** A data URL; None when it cannot be drawn, or there is none yet */
  picture: string | null;
};

export type StartExportArguments = {
  /** As `list_videos` names it in `id` */
  video: string;
  /** What to call the file; None for the video's title */
  name?: string | null;
  /** Whether it takes the place of the last export of that name */
  replace?: boolean;
  /** The pixels of the shorter side; None for the canvas's */
  size?: number | null;
  quality?: "highest" | "high" | "smaller";
  /** The second of the video to start at */
  start?: number;
  /** The second to end at; None for the video's end */
  end?: number | null;
};

export type StartRecordingArguments = {
  /** As `list_videos` names it in `id` */
  video: string;
  /** As `list_recording_sources` names them in `id` */
  windows?: string[];
  /** Their numbers */
  monitors?: number[];
  /** What to call the file */
  name?: string | null;
  sound: boolean;
  /** Whether the mouse pointer is in the picture */
  pointer?: boolean;
  /** As `list_recording_sources` names it in `id` */
  microphone?: string | null;
  /** As `list_recording_sources` names it in `id` */
  camera?: string | null;
  quality?: "highest" | "high" | "smaller";
  fps?: 30 | 60;
  /** The most pixels the shorter side of a picture has */
  size?: number | null;
  /** Make the files smaller once it is over */
  shrink?: boolean;
};

/** What started this server. */
export type StartedBy = {
  /** None when it was not the Windows app */
  windows_app: WindowsApp | null;
};

/** A recording of the app that is over. */
export type TakenRecording = {
  /** None when there is none left to take */
  recorded: RecordedFiles | null;
};

/** A row of clips that never overlap. */
export type Track = {
  id: string;
  kind: "visual" | "audio";
  name: string | null;
  hidden: boolean;
  muted: boolean;
  /** Whether only it and others like it are heard, once a clip plays on it or through it */
  solo: boolean;
  locked: boolean;
  gain_db: number;
  duck: Ducking | null;
  /** The audio track its sound plays through, whose gain and effects then go for all of it */
  into: string | null;
  /** Pixels on the timeline */
  height: number | null;
  effects: AppliedEffect[];
};

/** How one clip gives way to the next. It sits on their cut and changes neither clip's length. */
export type Transition = {
  /** The clip before the cut; None for one that only brings in `right` */
  left: string | null;
  /** The clip after the cut; None for one that only takes out `left` */
  right: string | null;
  duration: number;
  /** Whether it is centered on the cut, starts at it, or ends at it */
  align: "center" | "start" | "end";
  component: string;
  params: Record<string, Keys | JsonValue>;
};

/** The video as it was at a moment. It never changes once it is saved. */
export type Version = {
  id: string;
  /** Counts up over every fork, in the order they were saved */
  number: number;
  /** The version it was made from */
  parent: string | null;
  /** The fork it was saved on */
  fork: string;
  at: string;
  author: Author;
  label: string;
  /** Whether the tool saved it, so a change could not lose anything */
  automatic: boolean;
  /** The run of an agent it was saved in; None for any other */
  run: string | null;
  duration: number;
  /** The document and the video's own components, by path, as content hashes */
  files: Record<string, string>;
};

export type VersionArguments = {
  /** As `list_videos` names it in `id` */
  video: string;
  /** As `list_versions` names it in `id` */
  version: string;
};

export type VersionHistory = {
  /** Oldest first */
  versions: Version[];
  forks: Fork[];
  /** The fork being worked on; None before the first version */
  current: string | null;
  /** Whether the video differs from the newest version of that fork */
  unsaved: boolean;
  /** Which parts of it do. Empty while `unsaved` when only its title or the files linked in its plan do, which no version is saved for by itself */
  unsaved_parts: ("timeline" | "components" | "plan")[];
};

/** The document of one version. */
export type VersionView = {
  version: Version;
  document: VideoDocument;
};

/** A video's document as it is on disk. */
export type Video = {
  id: string;
  directory: string;
  /** Changes whenever the document does */
  revision: string;
  document: VideoDocument;
  problems: Problem[];
};

/** What the agents of a video's chats did. */
export type VideoActivity = {
  /** Every run, oldest first */
  runs: RunRecord[];
  /** What happened in each, by its id */
  events: Record<string, RunEvent[]>;
  /** What to read on from, for only what happened since */
  cursor: string | null;
};

export type VideoArguments = {
  /** As `list_videos` names it in `id` */
  video: string;
};

/** What tells the app that a part of a video changed on disk: each changes when that part does. */
export type VideoChanges = {
  document: string;
  assets: string;
  /** Without what is in the linked folders, which may be too much to look through */
  references: string;
  components: string;
  versions: string;
  chats: string;
  runs: string;
  /** Empty unless a person changed the plan and no agent was told of it yet */
  plan: string;
};

/** A video as it is edited: `video.json` in its folder. Fields at their defaults are left out of the file. */
export type VideoDocument = {
  format: 1;
  title: string;
  canvas: Canvas;
  /** Frames a second. 23.976, 29.97, and 59.94 stand for the exact NTSC rates */
  fps: number;
  /** The sequence that is the video */
  main: string;
  sequences: Record<string, Sequence>;
  meta: Record<string, JsonValue>;
};

/** The videos of a workspace, the one changed last first. */
export type VideoListing = {
  workspace: string;
  /** The workspace's .video-production */
  directory: string;
  videos: VideoSummary[];
  /** The id of the one the person had open last, for the app; None outside it */
  last: string | null;
};

/** What a video is to be: its section-by-section plan. */
export type VideoPlan = {
  version: 2;
  /** The words a minute that are spoken, for estimating a section's length from narration */
  wpm: number;
  sections: PlanSection[];
};

/** A video of the workspace, as a list of them shows it. */
export type VideoSummary = {
  /** Its folder's name in .video-production */
  id: string;
  title: string;
  width: number;
  height: number;
  fps: number;
  duration: number;
  clips: number;
  /** When its document was last changed, as ISO 8601 */
  modified: string;
  /** Where the app reads a picture of it; None outside the app */
  poster: string | null;
  /** Whether an agent of one of its chats is at work, for the app */
  is_worked_on: boolean;
  /** Why its document cannot be read */
  problem: string | null;
};

/** Where the person left a video in the app. */
export type VideoViewState = {
  sequence: string | null;
  playhead: number;
  /** Pixels a second on the timeline; None to fit the whole video */
  zoom: number | null;
  /** Seconds at the timeline's left edge */
  scroll: number;
  range_in: number | null;
  range_out: number | null;
  /** The folders of its files that are closed, such as assets/interviews */
  closed_folders: string[];
};

/** What the Windows app that started the app's server is like now. */
export type WindowsApp = {
  version: string;
  /** The newer version there is to update to; None when there is none */
  update: string | null;
  updating: boolean;
  /** Whether it starts when the person signs in to Windows */
  start_at_sign_in: boolean;
  /** None when the Agent Skill is not installed */
  skill: InstalledSkill | null;
};

export type WorkspaceArguments = {
  /** The project's top-level directory; its .video-production opens the project too */
  path: string;
};

/** `AppExport()` in Python. */
export const DEFAULT_APP_EXPORT: AppExport = {
  "video": null,
  "done": 0.0,
  "exported": null,
  "problem": null
};

/** `AppRecording()` in Python. */
export const DEFAULT_APP_RECORDING: AppRecording = {
  "video": null,
  "progress": {
    "seconds": 0.0,
    "level": null,
    "microphone_level": null,
    "is_saving": false,
    "shrunk": null,
    "has_ended": false
  },
  "waiting": [],
  "hotkey_failure": null
};

/** `AppSettings()` in Python. */
export const DEFAULT_APP_SETTINGS: AppSettings = {
  "theme": "dark",
  "files": {
    "open": true,
    "size": null
  },
  "chat": {
    "open": true,
    "size": null
  },
  "inspector": {
    "open": true,
    "size": null
  },
  "timeline": {
    "open": true,
    "size": null
  },
  "asset_view": "list",
  "asset_sort": "name",
  "snapping": true,
  "record_picks": [],
  "record_sound": true,
  "record_pointer": true,
  "record_microphone": null,
  "record_camera": null,
  "record_quality": "high",
  "record_fps": 60,
  "record_size": null,
  "record_shrink": false,
  "export_quality": "high",
  "export_size": null,
  "chat_model": null,
  "chat_effort": null,
  "export_when_done": true,
  "media_models": {},
  "record_hotkey": "Ctrl+Alt+F7",
  "dialogs": {}
};

/** `AssetImports()` in Python. */
export const DEFAULT_ASSET_IMPORTS: AssetImports = {
  "assets": [],
  "refused": []
};

/** `Chats()` in Python. */
export const DEFAULT_CHATS: Chats = {
  "chats": []
};

/** `Done()` in Python. */
export const DEFAULT_DONE: Done = {};

/** `VersionHistory()` in Python. */
export const DEFAULT_VERSION_HISTORY: VersionHistory = {
  "versions": [],
  "forks": [],
  "current": null,
  "unsaved": true,
  "unsaved_parts": []
};

/** `VideoViewState()` in Python. */
export const DEFAULT_VIDEO_VIEW_STATE: VideoViewState = {
  "sequence": null,
  "playhead": 0.0,
  "zoom": null,
  "scroll": 0.0,
  "range_in": null,
  "range_out": null,
  "closed_folders": []
};

/** Each tool the app calls: what it takes, and what it returns. */
export type ViewTools = {
  read_app_settings: { arguments: NoArguments; result: AppSettings };
  save_app_settings: { arguments: SaveSettingsArguments; result: AppSettings };
  read_app_hotkey: { arguments: ReadHotkeyArguments; result: AppHotkey };
  read_app_workspaces: { arguments: NoArguments; result: AppWorkspaces };
  open_app_workspace: { arguments: WorkspaceArguments; result: AppWorkspaces };
  choose_app_workspace: { arguments: ChooseWorkspaceArguments; result: ChosenFolder };
  forget_app_workspace: { arguments: WorkspaceArguments; result: AppWorkspaces };
  list_videos: { arguments: NoArguments; result: VideoListing };
  create_video: { arguments: CreateVideoArguments; result: VideoSummary };
  duplicate_video: { arguments: VideoArguments; result: VideoSummary };
  delete_video: { arguments: VideoArguments; result: Done };
  show_video: { arguments: VideoArguments; result: Done };
  open_video: { arguments: VideoArguments; result: OpenVideo };
  save_video: { arguments: SaveVideoArguments; result: SavedVideo };
  create_plan: { arguments: CreatePlanArguments; result: VideoPlan };
  read_changes: { arguments: VideoArguments; result: VideoChanges };
  save_view: { arguments: SaveViewArguments; result: VideoViewState };
  save_draft: { arguments: SaveDraftArguments; result: Done };
  save_marked: { arguments: SaveMarkedArguments; result: Done };
  list_assets: { arguments: VideoArguments; result: AssetListing };
  list_references: { arguments: VideoArguments; result: ReferenceListing };
  choose_linked_folder: { arguments: NoArguments; result: ChosenFolder };
  link_folder: { arguments: LinkFolderArguments; result: AssetPath };
  choose_assets: { arguments: ChooseAssetsArguments; result: ChosenFiles };
  import_assets: { arguments: ImportAssetsArguments; result: AssetImports };
  create_asset_folder: { arguments: AssetArguments; result: AssetPath };
  move_asset: { arguments: PlaceAssetArguments; result: AssetPath };
  copy_asset: { arguments: PlaceAssetArguments; result: AssetPath };
  delete_asset: { arguments: AssetArguments; result: Done };
  show_asset: { arguments: ShowAssetArguments; result: Done };
  read_filmstrip: { arguments: AssetArguments; result: Filmstrip };
  read_peaks: { arguments: AssetArguments; result: Peaks };
  list_recording_sources: { arguments: NoArguments; result: RecordingSources };
  read_recording_picture: { arguments: SourceArguments; result: SourcePicture };
  see_recording_camera: { arguments: SeeCameraArguments; result: SourcePicture };
  hear_recording_microphone: { arguments: HearMicrophoneArguments; result: MicrophoneLevel };
  open_recording_window: { arguments: OpenWindowArguments; result: Done };
  start_recording: { arguments: StartRecordingArguments; result: AppRecording };
  read_recording: { arguments: NoArguments; result: AppRecording };
  stop_recording: { arguments: NoArguments; result: AppRecording };
  take_recording: { arguments: VideoArguments; result: TakenRecording };
  list_exports: { arguments: VideoArguments; result: ExportListing };
  show_exports: { arguments: VideoArguments; result: Done };
  start_export: { arguments: StartExportArguments; result: AppExport };
  read_export: { arguments: NoArguments; result: AppExport };
  end_export: { arguments: NoArguments; result: AppExport };
  show_export: { arguments: NoArguments; result: Done };
  list_components: { arguments: VideoArguments; result: ComponentLibrary };
  copy_component: { arguments: CopyComponentArguments; result: Component };
  show_component: { arguments: ShowComponentArguments; result: Done };
  list_versions: { arguments: VideoArguments; result: VersionHistory };
  save_version: { arguments: SaveVersionArguments; result: VersionHistory };
  discard_changes: { arguments: VideoArguments; result: VersionHistory };
  read_version: { arguments: VersionArguments; result: VersionView };
  restore_version: { arguments: VersionArguments; result: VersionHistory };
  fork_version: { arguments: ForkVersionArguments; result: VersionHistory };
  switch_fork: { arguments: ForkArguments; result: VersionHistory };
  rename_fork: { arguments: RenameForkArguments; result: VersionHistory };
  read_chats: { arguments: VideoArguments; result: Chats };
  send_message: { arguments: SendMessageArguments; result: Chats };
  ask_agent: { arguments: AskAgentArguments; result: AskedAgent };
  stop_agent: { arguments: ChatArguments; result: Done };
  read_activity: { arguments: ReadActivityArguments; result: VideoActivity };
  list_intelligence_models: { arguments: NoArguments; result: IntelligenceModels };
  list_media_models: { arguments: ListMediaModelsArguments; result: MediaModels };
  list_attachable: { arguments: VideoArguments; result: AttachableFiles };
  list_attachable_folder: { arguments: FolderArguments; result: AttachableFolder };
  choose_attachments: { arguments: NoArguments; result: ChosenFiles };
  add_attachment_folder: { arguments: NoArguments; result: ChosenFolder };
  pin_attachment: { arguments: PinArguments; result: Done };
  rename_chat: { arguments: RenameChatArguments; result: Chat };
  delete_chat: { arguments: ChatArguments; result: Chats };
  read_prompt: { arguments: ReadPromptArguments; result: Prompt };
  read_windows_app: { arguments: NoArguments; result: StartedBy };
  change_windows_app: { arguments: ChangeWindowsAppArguments; result: WindowsApp };
  check_for_update: { arguments: NoArguments; result: WindowsApp };
  install_update: { arguments: NoArguments; result: WindowsApp };
  install_agent_provider: { arguments: AgentProviderArguments; result: WindowsApp };
  list_skill_agents: { arguments: NoArguments; result: SkillAgents };
  install_skill: { arguments: InstallSkillArguments; result: WindowsApp };
  remove_skill: { arguments: NoArguments; result: WindowsApp };
};
