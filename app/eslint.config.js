import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";

import js from "@eslint/js";
import eslintConfigPrettier from "eslint-config-prettier/flat";
import betterTailwindcss from "eslint-plugin-better-tailwindcss";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";
import { defineConfig, globalIgnores } from "eslint/config";

// The class checks also read the styles and the installed Tailwind, which ESLint's cache does not watch. It does watch
// the settings, so with this in them every file is checked again when one of those changes.
const classSources = createHash("sha256");
for (const file of [
  "pnpm-lock.yaml",
  ...readdirSync(new URL("src/styles/", import.meta.url)).map(
    (name) => `src/styles/${name}`,
  ),
])
  classSources.update(
    // Git and Prettier can each leave their own line endings on Windows.
    readFileSync(new URL(file, import.meta.url), "utf8").replaceAll(
      "\r\n",
      "\n",
    ),
  );

export default defineConfig([
  globalIgnores(["dist"]),
  {
    files: ["**/*.{ts,tsx}"],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    // The class checks Tailwind IntelliSense runs in the editor, here so the precommit hook enforces them too.
    // Prettier owns class order and wrapping.
    files: ["src/**/*.{ts,tsx}"],
    plugins: { "better-tailwindcss": betterTailwindcss },
    settings: {
      "better-tailwindcss": {
        entryPoint: "src/styles/index.css",
        rootFontSize: 16,
      },
      classSources: classSources.digest("hex"),
    },
    rules: {
      "better-tailwindcss/enforce-canonical-classes": "warn",
      "better-tailwindcss/no-conflicting-classes": "error",
    },
  },
  {
    // Primitives export variant helpers alongside the component
    files: ["src/components/ui/**/*.tsx"],
    rules: {
      "react-refresh/only-export-components": "off",
    },
  },
  eslintConfigPrettier,
]);
