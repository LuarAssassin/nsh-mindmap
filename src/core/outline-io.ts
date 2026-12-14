import type {
  MindMapDocument,
  MindNodeBadge,
  MindPatchActor,
  MindPatchBatch,
  MindPatchOperation,
  MindPatchResult,
} from "./types";
import { cloneValue, getOwnValue, hasOwnKey } from "./clone";
import { applyMindPatchBatch, createMindMap } from "./patch";

const MAX_HEADING_LEVEL = 6;
const MAX_ID_FACTORY_ATTEMPTS = 10_000;
let pasteBatchSequence = 0;

export interface MindSubtree<TMeta = Record<string, unknown>> {
  title: string;
  summary?: string;
  badges?: MindNodeBadge[];
  meta?: TMeta;
  collapsed?: boolean;
  locked?: boolean;
  children: MindSubtree<TMeta>[];
}

export interface SubtreePasteOptions {
  parentId?: string;
  index?: number;
  actor?: MindPatchActor;
  batchId?: string;
  reason?: string;
  now?: string;
  preserveLocks?: boolean;
  idFactory?: (sequence: number) => string;
}

export interface MarkdownExportOptions {
  indent?: string;
  bullet?: "-" | "*" | "+";
  rootId?: string;
  includeCollapsedChildren?: boolean;
}

export interface MarkdownParseOptions {
  tabSize?: number;
}

export interface MarkdownImportOptions extends MarkdownParseOptions {
  id?: string;
  rootTitle?: string;
  now?: string;
  actor?: MindPatchActor;
}

export function extractSubtree<TMeta = Record<string, unknown>>(
  doc: MindMapDocument<TMeta>,
  nodeId = doc.rootId,
): MindSubtree<TMeta> | null {
  const visited = new Set<string>();

  function build(currentId: string): MindSubtree<TMeta> | null {
    if (visited.has(currentId)) return null;
    const node = getOwnValue(doc.nodes, currentId);
    if (!node) return null;
    visited.add(currentId);

    const children: MindSubtree<TMeta>[] = [];
    for (const childId of node.childIds) {
      const child = build(childId);
      if (child) children.push(child);
    }

    const subtree: MindSubtree<TMeta> = {
      title: node.title,
      children,
    };
    if (node.summary !== undefined) subtree.summary = node.summary;
    if (node.badges.length > 0) {
      subtree.badges = node.badges.map((badge) => ({ ...badge }));
    }
    if (node.meta !== undefined) subtree.meta = cloneValue(node.meta);
    if (node.collapsed) subtree.collapsed = true;
    if (node.locked) subtree.locked = true;
    return subtree;
  }

  return build(nodeId);
}

function isSubtreeArray<TMeta>(
  value: MindSubtree<TMeta> | readonly MindSubtree<TMeta>[],
): value is readonly MindSubtree<TMeta>[] {
  return Array.isArray(value);
}

export function createPasteSubtreeBatch<TMeta = Record<string, unknown>>(
  doc: MindMapDocument<TMeta>,
  subtrees: MindSubtree<TMeta> | readonly MindSubtree<TMeta>[],
  options: SubtreePasteOptions = {},
): MindPatchBatch<TMeta> {
  const items: readonly MindSubtree<TMeta>[] = isSubtreeArray(subtrees)
    ? subtrees
    : [subtrees];
  const targetParentId = options.parentId ?? doc.rootId;
  const targetParent = getOwnValue(doc.nodes, targetParentId);
  const actor = options.actor ?? "human";
  const preserveLocks = options.preserveLocks ?? true;
  const now = options.now ?? new Date().toISOString();
  const allocated = new Set<string>();
  let sequence = 1;

  function allocateId(): string {
    const tried = new Set<string>();
    for (let attempt = 0; attempt < MAX_ID_FACTORY_ATTEMPTS; attempt += 1) {
      const candidate = options.idFactory
        ? options.idFactory(sequence)
        : `${doc.id}-n-${String(sequence)}`;
      sequence += 1;
      if (typeof candidate !== "string" || candidate.trim().length === 0) {
        throw new Error("idFactory must return a non-empty string id");
      }
      if (options.idFactory && tried.has(candidate)) {
        throw new Error(
          `idFactory produced duplicate conflicting id "${candidate}"`,
        );
      }
      tried.add(candidate);
      if (!hasOwnKey(doc.nodes, candidate) && !allocated.has(candidate)) {
        allocated.add(candidate);
        return candidate;
      }
    }
    throw new Error("Failed to allocate a unique node id within retry limit");
  }

  const operations: MindPatchOperation<TMeta>[] = [];

  function emitCreate(
    item: MindSubtree<TMeta>,
    parentId: string,
    insertIndex: number | undefined,
  ): void {
    const id = allocateId();
    const nodePayload: Omit<
      MindMapDocument<TMeta>["nodes"][string],
      "childIds" | "createdAt" | "updatedAt"
    > = {
      id,
      parentId,
      title: item.title,
      badges: item.badges ? item.badges.map((badge) => ({ ...badge })) : [],
      collapsed: Boolean(item.collapsed),
      humanEdited: actor === "human",
      locked: Boolean(preserveLocks && item.locked),
    };
    if (item.summary !== undefined) nodePayload.summary = item.summary;
    if (item.meta !== undefined) nodePayload.meta = cloneValue(item.meta);

    operations.push({
      type: "create_node",
      node: nodePayload,
      ...(insertIndex !== undefined ? { index: insertIndex } : {}),
    });

    item.children.forEach((child, childIndex) => {
      emitCreate(child, id, childIndex);
    });
  }

  const baseIndex =
    options.index === undefined || !Number.isFinite(options.index)
      ? undefined
      : Math.max(
          0,
          Math.min(
            Math.trunc(options.index),
            targetParent ? targetParent.childIds.length : 0,
          ),
        );

  items.forEach((item, offset) => {
    const rootInsertIndex =
      baseIndex === undefined ? undefined : baseIndex + offset;
    emitCreate(item, targetParentId, rootInsertIndex);
  });

  pasteBatchSequence += 1;
  const firstOp = operations[0];
  const firstToken =
    firstOp?.type === "create_node" ? firstOp.node.id : "empty";

  return {
    batchId:
      options.batchId ??
      `${doc.id}-paste-${firstToken}-${String(pasteBatchSequence)}`,
    mapId: doc.id,
    actor,
    reason: options.reason ?? "paste-subtree",
    operations,
    createdAt: now,
  };
}

export function pasteSubtree<TMeta = Record<string, unknown>>(
  doc: MindMapDocument<TMeta>,
  subtrees: MindSubtree<TMeta> | readonly MindSubtree<TMeta>[],
  options: SubtreePasteOptions = {},
): MindPatchResult<TMeta> {
  const batch = createPasteSubtreeBatch(doc, subtrees, options);
  return applyMindPatchBatch(doc, batch);
}

export function serializeSubtreeToMarkdown<TMeta = Record<string, unknown>>(
  subtrees: MindSubtree<TMeta> | readonly MindSubtree<TMeta>[],
  options: MarkdownExportOptions = {},
): string {
  const items: readonly MindSubtree<TMeta>[] = isSubtreeArray(subtrees)
    ? subtrees
    : [subtrees];
  const indent = options.indent ?? "  ";
  const bullet = options.bullet ?? "-";
  const includeCollapsed = options.includeCollapsedChildren ?? true;
  const lines: string[] = [];

  function visit(item: MindSubtree<TMeta>, depth: number): void {
    const cleanTitle = item.title.replace(/\r?\n/g, " ").trim();
    const prefix = `${indent.repeat(depth)}${bullet}`;
    lines.push(cleanTitle.length > 0 ? `${prefix} ${cleanTitle}` : prefix);
    if (!includeCollapsed && item.collapsed) return;
    for (const child of item.children) {
      visit(child, depth + 1);
    }
  }

  for (const item of items) {
    visit(item, 0);
  }

  return lines.join("\n");
}

export function exportMarkdownOutline<TMeta = Record<string, unknown>>(
  doc: MindMapDocument<TMeta>,
  options: MarkdownExportOptions = {},
): string {
  const subtree = extractSubtree(doc, options.rootId ?? doc.rootId);
  if (!subtree) return "";
  return serializeSubtreeToMarkdown(subtree, options);
}

function measureLeadingColumns(line: string, tabSize: number): number {
  let columns = 0;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === " ") {
      columns += 1;
    } else if (ch === "\t") {
      columns += tabSize;
    } else {
      break;
    }
  }
  return columns;
}

export function parseMarkdownOutline<TMeta = Record<string, unknown>>(
  markdown: string,
  options: MarkdownParseOptions = {},
): MindSubtree<TMeta>[] {
  const tabSize = Math.max(1, options.tabSize ?? 2);
  const roots: MindSubtree<TMeta>[] = [];
  const stack: Array<{ level: number; node: MindSubtree<TMeta> }> = [];

  function pushNode(level: number, title: string): void {
    while (stack.length > 0 && (stack[stack.length - 1]?.level ?? 0) >= level) {
      stack.pop();
    }
    const node: MindSubtree<TMeta> = { title, children: [] };
    const parent = stack[stack.length - 1];
    if (parent) {
      parent.node.children.push(node);
    } else {
      roots.push(node);
    }
    stack.push({ level, node });
  }

  for (const rawLine of markdown.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (trimmed.length === 0) continue;

    const indentCols = measureLeadingColumns(rawLine, tabSize);
    const listMatch = /^(?:[-*+]|\d+[.)])(?:\s+(.*)|$)/.exec(trimmed);
    if (listMatch) {
      const title = (listMatch[1] ?? "").trim();
      pushNode(MAX_HEADING_LEVEL + 1 + indentCols, title);
      continue;
    }

    const headingMatch = /^(#{1,6})(?:\s+(.*)|$)/.exec(trimmed);
    if (headingMatch && indentCols < 4) {
      const headingLevel = headingMatch[1]?.length ?? 1;
      const title = (headingMatch[2] ?? "").trim();
      pushNode(headingLevel, title);
      continue;
    }

    pushNode(MAX_HEADING_LEVEL + 1 + indentCols, trimmed);
  }

  return roots;
}

export function createImportMarkdownBatch<TMeta = Record<string, unknown>>(
  doc: MindMapDocument<TMeta>,
  markdown: string,
  options: SubtreePasteOptions & MarkdownParseOptions = {},
): MindPatchBatch<TMeta> {
  const parsed = parseMarkdownOutline<TMeta>(markdown, options);
  return createPasteSubtreeBatch(doc, parsed, {
    reason: "import-markdown",
    ...options,
  });
}

export function importMarkdownOutline<TMeta = Record<string, unknown>>(
  markdown: string,
  options: MarkdownImportOptions = {},
): MindMapDocument<TMeta> {
  const parsed = parseMarkdownOutline<TMeta>(markdown, options);
  const mapId = options.id ?? "mindmap";
  const now = options.now ?? new Date().toISOString();
  const actor = options.actor ?? "human";

  if (parsed.length === 0) {
    return createMindMap<TMeta>(mapId, options.rootTitle ?? "Untitled", now);
  }

  const singleRoot = parsed.length === 1 ? parsed[0] : undefined;
  if (singleRoot && options.rootTitle === undefined) {
    const base = createMindMap<TMeta>(mapId, singleRoot.title, now);
    const rootNode = getOwnValue(base.nodes, base.rootId);
    if (rootNode) {
      rootNode.humanEdited = actor === "human";
    }
    if (singleRoot.children.length === 0) return base;
    return pasteSubtree(base, singleRoot.children, {
      parentId: base.rootId,
      actor,
      batchId: `${mapId}-import`,
      reason: "import-markdown",
      now,
    }).document;
  }

  const base = createMindMap<TMeta>(
    mapId,
    options.rootTitle ?? "Mind Map",
    now,
  );
  const rootNode = getOwnValue(base.nodes, base.rootId);
  if (rootNode) {
    rootNode.humanEdited = actor === "human";
  }
  return pasteSubtree(base, parsed, {
    parentId: base.rootId,
    actor,
    batchId: `${mapId}-import`,
    reason: "import-markdown",
    now,
  }).document;
}
