/**
 * All editable website copy in one place.
 * Edit text here and save; `pnpm --dir site/website dev` reloads automatically.
 */
export const CONTENT = {
  site: {
    name: "Video Production",
    homeAriaLabel: "Video Production home",
    // Each item renders on its own line in the hero and joins with spaces for meta description.
    taglineLines: [
      "Create, plan, and edit videos with agents.",
    ],
    parentLabel: "Amplifier Smart Tool",
    nav: {
      primaryAriaLabel: "Primary",
      footerAriaLabel: "Footer",
      docs: "Docs",
      github: "GitHub",
    },
  },

  seo: {
    title: "Video Production - Create, plan, and edit videos with agents",
    description:
      "Create, plan, and edit videos with agents in one workspace. Direct through chat, a structured plan, or a multi-track timeline, mark up frames directly, and use bundled recording, images, and audio.",
    ogImageAlt:
      "Video Production workspace preview showing the multi-track timeline, live video preview, frame markup annotations, and agent chat.",
  },

  hero: {
    install: {
      tabsAriaLabel: "Install method",
      windowsTab: "Windows",
      agentTab: "Agent",
      agentTabNote: "(Other Platforms)",
      windowsLead: "Install the app from",
      windowsLinkLabel: "GitHub",
      agentPrefix: "Go to",
      agentSuffix: "and install it.",
      copyAriaLabel: "Copy install prompt",
      copyTitle: "Copy prompt",
      copiedTitle: "Copied",
      copiedStatus: "Install prompt copied to clipboard.",
    },
    videoFallback: "Watch the Video Production demo video",
  },

  modesBand: {
    title: "Work at any level",
    lead: "Direct a video in chat with AI, outline it section by section in a plan and see it come to life, or fine-tune clips on a multi-track timeline. Everything stays in sync.",
    carouselAriaLabel: "Video Production workspace modes",
    tabsAriaLabel: "Workspace views",
    slides: {
      chat: {
        label: "Chat",
        alt: "Video Production Overview mode pairing a clean video monitor with an agent chat showing steps, reply, and saved version changes.",
      },
      plan: {
        label: "Plan",
        alt: "Video Production Plan mode showing an editable section card with timestamped on-screen text, linked assets, narration, and a side-by-side video preview.",
      },
      timeline: {
        label: "Timeline",
        alt: "Video Production Timeline mode showing the live Inspector parameters for a selected clip alongside the monitor and multi-track visual and audio timeline.",
      },
    },
  },

  feedbackBand: {
    title: "Mark up videos and compare versions",
    lead: "Draw any video frame and send them to your agent. Every edit is versioned so you can compare cuts or try a new direction.",
    carouselAriaLabel: "Frame markup and version comparison",
    tabsAriaLabel: "Feedback tools",
    slides: {
      markup: {
        label: "Frame markup",
        alt: "Video Production frame markup mode with a numbered red circle and arrow drawn directly over an Apollo 10 lunar tracking map, listed beside the monitor and attached to the chat composer.",
      },
      compare: {
        label: "Compare cuts",
        alt: "Video Production version comparison bar and timeline diff badges highlighting an added lunar surface clip and edited timings between the current cut and the previous version.",
      },
    },
  },

  bundledBand: {
    title: "Everything to make a video, built in",
    lead: "Record screens, windows, web pages, terminals, camera, and mic straight onto your timeline. Agents also generate images, sound effects, and voice-overs through bundled tools, or write custom motion graphics.",
    tabsAriaLabel: "Bundled video creation tools",
    tabs: {
      recording: "Recording",
      media: "Images & Audio",
    },
    recording: {
      sources: [
        {
          icon: "monitor" as const,
          name: "Windows & monitors",
          detail: "Including per-app audio",
          tone: "blue" as const,
        },
        {
          icon: "record" as const,
          name: "Web pages",
          detail: "Recorded in the background",
          tone: "lilac" as const,
        },
        {
          icon: "terminal" as const,
          name: "Terminals",
          detail: "Scripted CLI demos",
          tone: "mint" as const,
        },
        {
          icon: "camera" as const,
          name: "Camera",
          detail: "Auto picture-in-picture overlay",
          tone: "peach" as const,
        },
        {
          icon: "microphone" as const,
          name: "Microphone",
          detail: "Lossless voice recording",
          tone: "rose" as const,
        },
        {
          icon: "keyboard" as const,
          name: "App automation",
          detail: "Drive desktop apps and sends input",
          tone: "butter" as const,
        },
      ],
      tracksHeader: "Placed in sync on your timeline",
      tracks: [
        {
          lane: "V2",
          file: "camera.mp4",
          meta: "PiP corner",
          tone: "peach" as const,
        },
        {
          lane: "V1",
          file: "demo-window.mp4",
          meta: "60 fps · app audio",
          tone: "blue" as const,
        },
        {
          lane: "A1",
          file: "microphone.flac",
          meta: "24-bit lossless",
          tone: "mint" as const,
        },
      ],
    },
    media: {
      tools: [
        {
          name: "Image Design",
          url: "https://github.com/DavidKoleczek/image-design-smart-tool",
          summary:
            "Generate and edit images or vector graphics directly inside your video workspace.",
          highlights: [
            "Supports image models from OpenAI and ElevenLabs",
            "Code-drawn SVG diagrams and cards",
          ],
        },
        {
          name: "Audio Production",
          url: "https://github.com/DavidKoleczek/audio-production-smart-tool",
          summary:
            "Create sound effects, directed voice-overs, and transcripts without leaving the project.",
          highlights: [
            "ElevenLabs and Codex sound effect providers",
            "Voice-overs and speech-to-text",
          ],
        },
      ],
      footerLabel: "Shared project workspace",
      footerDetail:
        "Assets stay organized beside your video.",
      workspaceTreeAriaLabel: "Example video project directory",
      workspaceTree: {
        root: ".video-production/my-video/",
        entries: [
          { name: "video.json", tone: "lilac" as const },
          {
            name: "assets/",
            children: [
              { name: "diagram.svg", tone: "rose" as const },
              { name: "voiceover.mp3", tone: "peach" as const },
              { name: "demo-window.mp4", tone: "blue" as const },
            ],
          },
          { name: "components/" },
          { name: "exports/" },
        ],
      },
    },
  },
} as const;
