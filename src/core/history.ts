import type {
  MindMapDocument,
  MindPatchActor,
  MindPatchBatch,
  MindPatchResult,
} from "./types";
import { cloneValue } from "./clone";
import { applyMindPatchBatch } from "./patch";

export interface HistoryEntry<TMeta = Record<string, unknown>> {
  batchId: string;
  mapId: string;
  actor: MindPatchActor;
  reason: string;
  sourceIds?: string[];
  appliedCount: number;
  inverseBatch: MindPatchBatch<TMeta>;
  redoBatch?: MindPatchBatch<TMeta>;
  createdAt: string;
}

export interface HistoryStackOptions {
  maxDepth?: number;
}

export interface HistoryStepResult<TMeta = Record<string, unknown>> {
  document: MindMapDocument<TMeta>;
  entry: HistoryEntry<TMeta> | null;
  patchResult: MindPatchResult<TMeta> | null;
}

function mergeSourceIds(
  left?: string[],
  right?: string[],
): string[] | undefined {
  if (!left && !right) return undefined;
  return Array.from(new Set([...(left ?? []), ...(right ?? [])]));
}

export class HistoryStack<TMeta = Record<string, unknown>> {
  private readonly maxDepth: number;
  private undoStack: HistoryEntry<TMeta>[] = [];
  private redoStack: HistoryEntry<TMeta>[] = [];

  constructor(options: HistoryStackOptions = {}) {
    const rawDepth = options.maxDepth ?? 100;
    this.maxDepth = Number.isFinite(rawDepth)
      ? Math.max(0, Math.floor(rawDepth))
      : 100;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get undoCount(): number {
    return this.undoStack.length;
  }

  get redoCount(): number {
    return this.redoStack.length;
  }

  get undoEntries(): readonly HistoryEntry<TMeta>[] {
    return cloneValue(this.undoStack);
  }

  get redoEntries(): readonly HistoryEntry<TMeta>[] {
    return cloneValue(this.redoStack);
  }

  peekUndo(): HistoryEntry<TMeta> | undefined {
    const top = this.undoStack[this.undoStack.length - 1];
    return top ? cloneValue(top) : undefined;
  }

  peekRedo(): HistoryEntry<TMeta> | undefined {
    const top = this.redoStack[this.redoStack.length - 1];
    return top ? cloneValue(top) : undefined;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }

  record(batch: MindPatchBatch<TMeta>, result: MindPatchResult<TMeta>): void {
    if (
      result.appliedCount === 0 ||
      result.inverseBatch.operations.length === 0 ||
      batch.mapId !== result.document.id ||
      batch.mapId !== result.inverseBatch.mapId
    ) {
      return;
    }

    this.redoStack = [];
    if (this.maxDepth === 0) return;

    const clonedInverse = cloneValue(result.inverseBatch);
    const top = this.undoStack[this.undoStack.length - 1];
    if (
      top &&
      top.batchId === batch.batchId &&
      top.mapId === batch.mapId &&
      top.actor === batch.actor
    ) {
      const mergedSources = mergeSourceIds(top.sourceIds, batch.sourceIds);
      const mergedInverse: MindPatchBatch<TMeta> = {
        ...clonedInverse,
        batchId: `${batch.batchId}:inverse`,
        reason: `undo:${top.reason}`,
        ...(mergedSources !== undefined ? { sourceIds: mergedSources } : {}),
        operations: [
          ...clonedInverse.operations,
          ...top.inverseBatch.operations,
        ],
      };
      this.undoStack[this.undoStack.length - 1] = {
        batchId: top.batchId,
        mapId: top.mapId,
        actor: top.actor,
        reason: top.reason,
        ...(mergedSources !== undefined ? { sourceIds: mergedSources } : {}),
        appliedCount: top.appliedCount + result.appliedCount,
        inverseBatch: mergedInverse,
        createdAt: top.createdAt,
      };
      return;
    }

    const entry: HistoryEntry<TMeta> = {
      batchId: batch.batchId,
      mapId: batch.mapId,
      actor: batch.actor,
      reason: batch.reason,
      ...(batch.sourceIds !== undefined
        ? { sourceIds: [...batch.sourceIds] }
        : {}),
      appliedCount: result.appliedCount,
      inverseBatch: clonedInverse,
      createdAt: batch.createdAt,
    };
    this.undoStack.push(entry);
    while (this.undoStack.length > this.maxDepth) {
      this.undoStack.shift();
    }
  }

  apply(
    doc: MindMapDocument<TMeta>,
    batch: MindPatchBatch<TMeta>,
  ): MindPatchResult<TMeta> {
    const result = applyMindPatchBatch(doc, batch);
    this.record(batch, result);
    return result;
  }

  undo(doc: MindMapDocument<TMeta>, now?: string): HistoryStepResult<TMeta> {
    const top = this.undoStack[this.undoStack.length - 1];
    if (!top || top.mapId !== doc.id) {
      return { document: doc, entry: null, patchResult: null };
    }
    const entry = this.undoStack.pop();
    if (!entry) {
      return { document: doc, entry: null, patchResult: null };
    }
    const batchToRun: MindPatchBatch<TMeta> =
      now === undefined
        ? entry.inverseBatch
        : { ...entry.inverseBatch, createdAt: now };
    const patchResult = applyMindPatchBatch(doc, batchToRun);
    if (
      patchResult.appliedCount === 0 ||
      patchResult.inverseBatch.operations.length === 0
    ) {
      return {
        document: patchResult.document,
        entry: cloneValue(entry),
        patchResult,
      };
    }
    const redoBatch: MindPatchBatch<TMeta> = {
      ...cloneValue(patchResult.inverseBatch),
      batchId: `${entry.batchId}:redo`,
      reason: `redo:${entry.reason}`,
    };
    const nextEntry: HistoryEntry<TMeta> = {
      ...entry,
      appliedCount: patchResult.appliedCount,
      redoBatch,
    };
    this.redoStack.push(nextEntry);
    return {
      document: patchResult.document,
      entry: cloneValue(nextEntry),
      patchResult,
    };
  }

  redo(doc: MindMapDocument<TMeta>, now?: string): HistoryStepResult<TMeta> {
    const top = this.redoStack[this.redoStack.length - 1];
    if (!top || !top.redoBatch || top.mapId !== doc.id) {
      return { document: doc, entry: null, patchResult: null };
    }
    const entry = this.redoStack.pop();
    if (!entry || !entry.redoBatch) {
      return { document: doc, entry: null, patchResult: null };
    }
    const batchToRun: MindPatchBatch<TMeta> =
      now === undefined
        ? entry.redoBatch
        : { ...entry.redoBatch, createdAt: now };
    const patchResult = applyMindPatchBatch(doc, batchToRun);
    if (
      patchResult.appliedCount === 0 ||
      patchResult.inverseBatch.operations.length === 0
    ) {
      return {
        document: patchResult.document,
        entry: cloneValue(entry),
        patchResult,
      };
    }
    const inverseBatch: MindPatchBatch<TMeta> = {
      ...cloneValue(patchResult.inverseBatch),
      batchId: `${entry.batchId}:inverse`,
      reason: `undo:${entry.reason}`,
    };
    const nextEntry: HistoryEntry<TMeta> = {
      batchId: entry.batchId,
      mapId: entry.mapId,
      actor: entry.actor,
      reason: entry.reason,
      ...(entry.sourceIds !== undefined
        ? { sourceIds: [...entry.sourceIds] }
        : {}),
      appliedCount: patchResult.appliedCount,
      inverseBatch,
      createdAt: entry.createdAt,
    };
    this.undoStack.push(nextEntry);
    while (this.undoStack.length > this.maxDepth) {
      this.undoStack.shift();
    }
    return {
      document: patchResult.document,
      entry: cloneValue(nextEntry),
      patchResult,
    };
  }
}
