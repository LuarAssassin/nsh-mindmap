export interface MindNodeBadge {
  label: string;
  tone?: "neutral" | "accent" | "warn" | "conflict";
}

export interface MindNode<TMeta = Record<string, unknown>> {
  id: string;
  parentId: string | null;
  title: string;
  summary?: string;
  badges: MindNodeBadge[];
  meta?: TMeta;
  childIds: string[];
  collapsed: boolean;
  humanEdited: boolean;
  locked: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MindMapDocument<TMeta = Record<string, unknown>> {
  id: string;
  title: string;
  rootId: string;
  nodes: Record<string, MindNode<TMeta>>;
  createdAt: string;
  updatedAt: string;
}

export type MindPatchActor = "human" | "agent";

export type MindPatchOperation<TMeta = Record<string, unknown>> =
  | {
      type: "create_node";
      node: Omit<MindNode<TMeta>, "childIds" | "createdAt" | "updatedAt">;
      index?: number;
    }
  | {
      type: "update_node";
      id: string;
      title?: string;
      summary?: string | null;
      badges?: MindNodeBadge[];
      meta?: TMeta | null;
      humanEdited?: boolean;
    }
  | {
      type: "move_node";
      id: string;
      newParentId: string;
      index?: number;
      humanEdited?: boolean;
    }
  | {
      type: "delete_node";
      id: string;
    }
  | {
      type: "set_collapsed";
      id: string;
      collapsed: boolean;
    }
  | {
      type: "lock_node";
      id: string;
      locked: boolean;
    };

export interface MindPatchBatch<TMeta = Record<string, unknown>> {
  batchId: string;
  mapId: string;
  actor: MindPatchActor;
  reason: string;
  sourceIds?: string[];
  operations: MindPatchOperation<TMeta>[];
  createdAt: string;
}

export interface MindPatchRejection {
  operationIndex: number;
  nodeId: string;
  reason: "locked-by-human" | "missing-node" | "root-protected" | "cycle";
}

export interface MindPatchResult<TMeta = Record<string, unknown>> {
  document: MindMapDocument<TMeta>;
  appliedCount: number;
  rejections: MindPatchRejection[];
  inverseBatch: MindPatchBatch<TMeta>;
}
