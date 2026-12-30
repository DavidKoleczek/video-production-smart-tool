import path from "node:path";

import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  // The stage page is served under a token made at each start, so it finds its files beside itself.
  base: "./",
  plugins: [
    react(),
    tailwindcss(),
    babel({ presets: [reactCompilerPreset()] }),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  build: {
    outDir: "../src/video_production/capabilities/app/static",
    emptyOutDir: true,
    // Three pages on two origins: the app, and beside each other the stage, which draws the video, and the one that
    // exports it. `--mode stage` builds the stage alone.
    rolldownOptions: {
      input:
        mode === "stage"
          ? ["stage.html"]
          : ["index.html", "stage.html", "export.html"],
    },
  },
}));
