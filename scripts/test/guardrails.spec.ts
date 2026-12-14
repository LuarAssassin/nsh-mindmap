import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { inspectSource } from "../checks/source.ts";

const ROOT = resolve(import.meta.dirname, "../..");

describe("nsh-mindmap guardrails", () => {
  it("rejects comments in TypeScript and CSS", () => {
    const slash = "/" + "/";
    const open = "/" + "*";
    const close = "*" + "/";
    expect(
      inspectSource("src/a.ts", `${slash} c\nexport const x = 1;\n`),
    ).toHaveLength(1);
    expect(
      inspectSource("src/a.ts", `${open} c ${close}\nexport const x = 1;\n`),
    ).toHaveLength(1);
    expect(
      inspectSource("src/a.css", `${open} c ${close}\nbody {}\n`),
    ).toHaveLength(1);
  });

  it("rejects any, double assertions, skipped tests, and files over 400 lines", () => {
    expect(
      inspectSource("src/a.ts", "export const x: " + "any = 1;\n"),
    ).toHaveLength(1);
    expect(
      inspectSource(
        "src/a.ts",
        "export const x = (1 as " + "unknown as string);\n",
      ),
    ).toHaveLength(1);
    expect(
      inspectSource("test/a.test.ts", "it." + "skip('x', () => {});\n"),
    ).toHaveLength(1);
    const longFile = Array.from(
      { length: 401 },
      (_, i) => `const v${i} = ${i};`,
    ).join("\n");
    expect(inspectSource("src/long.ts", `${longFile}\n`)).toHaveLength(1);
  });

  it("enforces zero external or UI imports inside src/core/", () => {
    expect(
      inspectSource(
        "src/core/x.ts",
        'import { signal } from "nsh";\nexport const v = signal(1);\n',
      ),
    ).toHaveLength(1);
    expect(
      inspectSource(
        "src/core/x.ts",
        'import { MindMapCanvas } from "../ui/MindMapCanvas";\nexport { MindMapCanvas };\n',
      ),
    ).toHaveLength(1);
    expect(
      inspectSource(
        "src/core/x.ts",
        'import { MindMapCanvas } from "./../ui/MindMapCanvas";\nexport { MindMapCanvas };\n',
      ),
    ).toHaveLength(1);
    expect(
      inspectSource(
        "src/core/x.ts",
        'export const load = () => import("../ui/MindMapCanvas");\n',
      ),
    ).toHaveLength(1);
    expect(
      inspectSource(
        "src/core/x.ts",
        'import type { MindNode } from "./types";\nexport type X = MindNode;\n',
      ),
    ).toEqual([]);
  });

  it("enforces headless L2 boundaries inside src/controller/", () => {
    for (const forbidden of [
      'import { MindMapCanvas } from "../ui/MindMapCanvas";\nexport { MindMapCanvas };\n',
      'import { MindMapCanvas } from "./../ui/MindMapCanvas";\nexport { MindMapCanvas };\n',
      'import { MindMapCanvas } from "../core/../ui/MindMapCanvas";\nexport { MindMapCanvas };\n',
      'import { View } from "nsh";\nexport { View };\n',
      'import * as nsh from "nsh";\nexport const V = nsh.View;\n',
      'import nsh from "nsh";\nexport { nsh };\n',
      'import "nsh";\nexport const x = 1;\n',
      'export { View } from "nsh";\n',
      'export * from "nsh";\n',
      'export const load = () => import("../ui/MindMapCanvas");\n',
      'export const load = () => import("nsh");\n',
      'export type P = import("../ui/MindMapCanvas").MindMapCanvasProps;\n',
      'export type V = import("nsh").ViewProps;\n',
      'import { Input } from "nsh/base";\nexport { Input };\n',
    ]) {
      expect(inspectSource("src/controller/x.ts", forbidden)).toHaveLength(1);
    }
    expect(
      inspectSource("src/controller/x.tsx", "export const x = 1;\n"),
    ).toHaveLength(1);
    expect(
      inspectSource(
        "src/controller/x.ts",
        'import { computed, signal } from "nsh";\nimport { createMindMap } from "../core";\nexport const s = () => computed(() => signal(createMindMap("a", "b"))());\n',
      ),
    ).toEqual([]);
  });

  it("keeps package.json check gate and CI workflow strictly aligned", () => {
    const pkg = JSON.parse(
      readFileSync(join(ROOT, "package.json"), "utf8"),
    ) as { scripts?: Record<string, string> };
    const checkCmd = pkg.scripts?.check ?? "";
    for (const step of [
      "dprint check",
      "bun run structure",
      "bun run typecheck",
      "bun run lint",
      "bun run test",
      "bun run knip",
    ]) {
      expect(checkCmd).toContain(step);
    }
    const ciPath = join(ROOT, ".github", "workflows", "ci.yml");
    expect(existsSync(ciPath)).toBe(true);
    expect(readFileSync(ciPath, "utf8")).toContain("bun run check");
  });
});
