import { existsSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import GithubSlugger from "github-slugger";
import { fromMarkdown } from "mdast-util-from-markdown";
import { readSource, root } from "./files.ts";
import { report } from "./report.ts";

interface MarkdownNode {
  type: string;
  value?: string;
  alt?: string | null;
  url?: string;
  identifier?: string;
  position?: { start?: { offset?: number } };
  children?: MarkdownNode[];
}

interface ParsedMarkdown {
  source: string;
  tree: MarkdownNode;
  headings: Set<string>;
  definitions: Map<string, string>;
}

function descendants(
  node: MarkdownNode,
  visit: (item: MarkdownNode) => void,
): void {
  visit(node);
  for (const child of node.children ?? []) descendants(child, visit);
}

const cache = new Map<string, ParsedMarkdown>();

function isMarkdownNode(value: unknown): value is MarkdownNode {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    typeof value.type === "string"
  );
}

function readMarkdown(path: string): ParsedMarkdown {
  const existing = cache.get(path);
  if (existing) return existing;
  const source = readSource(path);
  const raw: unknown = fromMarkdown(source);
  if (!isMarkdownNode(raw)) {
    throw new Error(`Invalid Markdown AST for ${path}`);
  }
  const tree = raw;
  const headings = new Set<string>();
  const slugger = new GithubSlugger();
  const definitions = new Map<string, string>();
  descendants(tree, (node) => {
    if (node.type === "definition" && node.identifier && node.url) {
      definitions.set(node.identifier, node.url);
    }
    if (node.type !== "heading") return;
    const parts: string[] = [];
    descendants(node, (child) => {
      if (
        (child.type === "text" || child.type === "inlineCode") &&
        child.value
      ) {
        parts.push(child.value);
      }
      if (child.type === "image" && child.alt) parts.push(child.alt);
    });
    headings.add(slugger.slug(parts.join("")));
  });
  const doc = { source, tree, headings, definitions };
  cache.set(path, doc);
  return doc;
}

function checkLink(
  path: string,
  source: string,
  offset: number,
  link: string,
): void {
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(link)) return;
  try {
    const [location = "", fragment] = link.split("#", 2);
    const pathname = decodeURIComponent(location.split("?", 1)[0] ?? "");
    let target = pathname
      ? resolve(root, dirname(path), pathname)
      : join(root, path);
    if (!existsSync(target)) throw new Error("target does not exist");
    if (fragment && statSync(target).isDirectory()) {
      target = join(target, "README.md");
    }
    if (
      fragment &&
      /\.md$/i.test(target) &&
      !readMarkdown(relative(root, target)).headings.has(
        decodeURIComponent(fragment),
      )
    ) {
      throw new Error("heading does not exist");
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    report(
      path,
      source,
      offset,
      `Fix relative Markdown link "${link}" (${detail}).`,
    );
  }
}

function checkMarkdownFile(path: string): void {
  if (!existsSync(join(root, path))) return;
  const { source, tree, definitions } = readMarkdown(path);
  descendants(tree, (node) => {
    const link =
      node.type === "link" || node.type === "image"
        ? node.url
        : node.identifier
          ? definitions.get(node.identifier)
          : undefined;
    if (link !== undefined) {
      checkLink(path, source, node.position?.start?.offset ?? 0, link);
    }
  });
}

export function checkDocs(): void {
  checkMarkdownFile("README.md");
}
