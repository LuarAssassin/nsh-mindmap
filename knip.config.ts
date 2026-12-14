import type { KnipConfig } from "knip";

export default {
  entry: [
    "App.tsx",
    "test/**/*.test.{ts,tsx}",
    "test/fixtures/**/*.tsx",
    "scripts/*.ts",
    "scripts/test/*.spec.ts",
  ],
  ignoreExportsUsedInFile: true,
} satisfies KnipConfig;
