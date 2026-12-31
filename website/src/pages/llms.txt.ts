import type { APIRoute } from "astro";
import {
  AMPLIFIER_SMART_TOOLS_URL,
  DOCS_URL,
  RELEASES_URL,
  REPO_URL,
  SEO_DESCRIPTION,
  SITE_NAME,
  absoluteUrl,
} from "../lib/site";

export const GET: APIRoute = ({ site }) => {
  const siteUrl = absoluteUrl("", site);
  const docsBase = `${REPO_URL}/blob/main/docs`;

  const body = `# ${SITE_NAME}

> ${SEO_DESCRIPTION}

Video Production is an open-source (MIT) [Amplifier Smart Tool](${AMPLIFIER_SMART_TOOLS_URL}) for creating, planning, editing, recording, and versioning videos inside a project's \`.video-production/\` workspace.

- Website: ${siteUrl}
- Repository: ${REPO_URL}
- Documentation index: ${DOCS_URL}
- Latest releases (including Windows installer): ${RELEASES_URL}

## Core capabilities

- **Chat, plan, or timeline**: Direct videos purely through chat (\`produce-video\`), shape them section by section in an editable plan (\`Plan\` mode), or edit clips, keyframes, transitions, and audio tracks directly on a multi-track timeline. All three views stay in sync against \`video.json\`.
- **Direct frame markup and versioned cuts**: Draw boxes, circles, arrows, sketches, or notes directly on any video frame (\`P\` / \`N\`) and send them straight to an agent. Every edit is versioned so you can compare cuts side by side, restore earlier versions, or fork alternative directions.
- **Bundled recording**: Capture windows (with per-app sound), monitors, hidden 2x web pages (\`agent-browser\`), scripted terminals (VHS), cameras, and lossless 24-bit microphones directly onto synced timeline tracks on Windows, with global recording hotkeys.
- **Bundled image and audio generation**: Ships with [Image Design](https://github.com/DavidKoleczek/image-design-smart-tool) and [Audio Production](https://github.com/DavidKoleczek/audio-production-smart-tool) so agents can create pictures, SVGs, sound effects, voice-overs, and word-timed transcripts inside the same workspace.
- **Components and 4K export**: Includes 38 built-in title, motion graphic, effect, and transition components plus deterministic custom JS or HTML components with live Inspector parameters, and frame-exact MP4 export up to 4K on Windows.

## Interfaces

- **Coding agents**: Agent Skill (\`npx skills add DavidKoleczek/video-production-smart-tool\`) for Claude Code, Codex, and other coding agents.
- **Windows desktop app**: Standalone installer (\`VideoProductionSetup.exe\`) bundling the CLI, Agent Skill, tray icon, automatic updates, and global recording hotkeys.
- **Browser editor**: \`video-production app\` serves the full local editor with live sync to files edited by agents or scripts.
- **CLI**: \`video-production\` (\`app\`, \`produce-video\`, \`create-video\`, \`read-plan\`, \`record\`, \`record-terminal\`, \`export\`, \`save-version\`, \`fork-version\`, \`list-components\`).
- **Python library**: \`video_production.lib\` exposes every capability programmatically with typed Pydantic schemas.

## Installation

Windows desktop app (recommended on Windows):

- Download \`VideoProductionSetup.exe\` from ${RELEASES_URL}

Agent Skill and CLI (Windows, macOS, Linux):

\`\`\`bash
npx skills add DavidKoleczek/video-production-smart-tool
uv tool install "video-production[all] @ git+https://github.com/DavidKoleczek/video-production-smart-tool"
video-production setup
\`\`\`

Python library:

\`\`\`bash
uv add "video-production[all] @ git+https://github.com/DavidKoleczek/video-production-smart-tool"
\`\`\`

## Documentation

- [Documentation index](${docsBase}/01-index.md): All guides, feature pages, and references.
- [Vision](${docsBase}/00-vision.md): Goals and design principles.
- [Getting started](${docsBase}/02-getting-started.md): Install, create a video, import assets, and open the editor.
- [Producing](${docsBase}/features/producing.md): Agent-driven editing, checks, and bundled image, audio, and recording tools.
- [Planning](${docsBase}/features/planning.md): Section-by-section plans, timing, and syncing with the timeline.
- [Chats](${docsBase}/features/chats.md): Agent chats, clip references, frame marks, and attached files.
- [App](${docsBase}/features/app.md): Browser editor layout, Overview/Plan/Timeline modes, shortcuts, and settings.
- [Recording](${docsBase}/features/recording.md): Windows, monitors, web pages, terminals, camera, and microphone capture.
- [Tools for agents](${docsBase}/features/tools.md): Driving web pages, desktop apps, and window input.
- [Components](${docsBase}/features/components.md): Built-in and custom generators, effects, and transitions.
- [Versions](${docsBase}/features/versions.md): Snapshots, forks, comparing cuts, and restoring versions.
- [Exporting](${docsBase}/features/exporting.md): Rendering MP4s up to 4K.
- [CLI overview](${docsBase}/04-cli.md): Commands, flags, and exit codes.
- [Library overview](${docsBase}/03-library.md): Python \`video_production.lib\` API reference.
- [Data model](${docsBase}/05-data-model.md): \`video.json\` document structure, keyframes, and component runtime.

## Common questions

- **Which agent providers are supported?** OpenAI Codex SDK (\`codex\`) and Claude Agent SDK (\`claude\`).
- **Can I edit without AI accounts or API keys?** Yes. Timeline editing, planning, built-in and custom components, versioning, recording, and MP4 export all work locally without any AI credentials.
- **Which platforms are supported?** Windows, macOS, and Linux for the CLI, Python library, and browser editor. Desktop/window/web/terminal recording, frame viewing, MP4 export, global hotkeys, and the standalone desktop installer currently target Windows.
- **What is the license?** MIT License (free and open source).
`;

  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
    },
  });
};
