import type { Accessor, JSX, Modifiers, Point } from "nsh";
import type { MindMapDocument, MindNode, PositionedNode } from "../core";
import type { NodeDragOrigin } from "./canvas-gestures";
import type { MindMapNodeSlotContext, MindMapTheme } from "./types";
import { cleanup, computed, Text, View } from "nsh";

export interface MindMapNodeCardProps<TMeta = Record<string, unknown>> {
  item: Accessor<PositionedNode<TMeta>>;
  document: Accessor<MindMapDocument<TMeta>>;
  palette: Accessor<MindMapTheme>;
  canDragNode: (nodeId: string) => boolean;
  isSelected: (nodeId: string) => boolean;
  isDragging: (nodeId: string) => boolean;
  isAgentHighlighted: (nodeId: string) => boolean;
  isEditing: (nodeId: string) => boolean;
  captureDragOrigin?: (
    touchId: number,
    pagePosition: Point,
    cardPos: PositionedNode<TMeta>,
    fallbackLocal?: Point,
  ) => NodeDragOrigin;
  onActivateNode: (
    nodeId: string,
    clickCount: number,
    modifiers: Modifiers,
  ) => void;
  onContextMenuNode?: (nodeId: string, pagePosition: Point) => void;
  onDragStartNode?: (
    nodeId: string,
    origin: NodeDragOrigin,
    pagePosition: Point,
  ) => boolean;
  onDragMoveNode?: (nodeId: string, pagePosition: Point) => void;
  onDragEndNode?: (nodeId: string) => void;
  onDragCancelNode?: (nodeId: string) => void;
  onToggleCollapse: (nodeId: string) => void;
  onMeasureSize: (nodeId: string, width: number, height: number) => void;
  renderNodeAccessory?: (context: MindMapNodeSlotContext<TMeta>) => JSX.Element;
  renderNodeFooter?: (context: MindMapNodeSlotContext<TMeta>) => JSX.Element;
}

const indicatorDotBase = {
  width: 8,
  height: 8,
  borderRadius: 4,
  pointerEvents: "none",
} as const;

function lookupDocNode<TMeta>(
  doc: MindMapDocument<TMeta>,
  id: string,
): MindNode<TMeta> | undefined {
  return Object.hasOwn(doc.nodes, id) ? doc.nodes[id] : undefined;
}

export function MindMapNodeCard<TMeta = Record<string, unknown>>(
  props: MindMapNodeCardProps<TMeta>,
) {
  const nodeId = () => props.item().id;
  const currentId = nodeId();
  const selected = computed(() => props.isSelected(nodeId()));
  const dragging = computed(() => props.isDragging(nodeId()));
  const agentNew = computed(() => props.isAgentHighlighted(nodeId()));
  const editing = computed(() => props.isEditing(nodeId()));
  const liveNode = computed(
    () => lookupDocNode(props.document(), nodeId()) ?? props.item().node,
  );

  let activeTouchId: number | null = null;
  let blockedExpandTouchId: number | null = null;
  let pendingOrigin: NodeDragOrigin | null = null;

  const cancelActiveCardDrag = (): void => {
    pendingOrigin = null;
    if (activeTouchId !== null) {
      activeTouchId = null;
      props.onDragCancelNode?.(currentId);
    }
  };

  cleanup(() => {
    blockedExpandTouchId = null;
    cancelActiveCardDrag();
  });

  const slotContext: MindMapNodeSlotContext<TMeta> = {
    nodeId: currentId,
    node: liveNode,
    layoutNode: props.item,
    selected,
    editing,
    dragging,
    agentHighlighted: agentNew,
  };

  return (
    <View
      testID={`mind-node-${currentId}`}
      role="button"
      focusable={false}
      accessibilityLabel={liveNode().title}
      accessibilityState={{ selected: selected() }}
      onTouchStart={(event) => {
        if (event.touches.length !== 1) {
          cancelActiveCardDrag();
          return;
        }
        if (blockedExpandTouchId === event.identifier) {
          pendingOrigin = null;
          return;
        }
        if (props.captureDragOrigin) {
          pendingOrigin = props.captureDragOrigin(
            event.identifier,
            { x: event.pageX, y: event.pageY },
            props.item(),
            { x: event.locationX, y: event.locationY },
          );
        }
      }}
      onTouchEnd={() => {
        blockedExpandTouchId = null;
        if (activeTouchId === null) {
          pendingOrigin = null;
        }
      }}
      onTouchCancel={() => {
        blockedExpandTouchId = null;
        cancelActiveCardDrag();
      }}
      onPress={(event) => {
        pendingOrigin = null;
        props.onActivateNode(nodeId(), event.clickCount, event.modifiers);
      }}
      onContextMenu={
        props.onContextMenuNode
          ? (event) => {
              pendingOrigin = null;
              props.onContextMenuNode?.(nodeId(), event.pagePosition);
            }
          : undefined
      }
      onMoveShouldSetResponder={(event, gesture) =>
        event.touches.length === 1 &&
        gesture.numberActiveTouches === 1 &&
        blockedExpandTouchId !== event.identifier &&
        props.canDragNode(nodeId()) &&
        Math.hypot(gesture.dx, gesture.dy) > 4
      }
      onResponderGrant={(event) => {
        if (
          event.touches.length !== 1 ||
          blockedExpandTouchId === event.identifier ||
          !props.onDragStartNode
        ) {
          pendingOrigin = null;
          activeTouchId = null;
          return false;
        }
        const origin =
          pendingOrigin && pendingOrigin.touchId === event.identifier
            ? pendingOrigin
            : props.captureDragOrigin
              ? props.captureDragOrigin(
                  event.identifier,
                  { x: event.pageX, y: event.pageY },
                  props.item(),
                )
              : null;
        pendingOrigin = null;
        if (!origin) {
          activeTouchId = null;
          return false;
        }
        const started = props.onDragStartNode(nodeId(), origin, {
          x: event.pageX,
          y: event.pageY,
        });
        if (!started) {
          activeTouchId = null;
          return false;
        }
        activeTouchId = event.identifier;
        return true;
      }}
      onResponderStart={(event) => {
        if (event.touches.length > 1) {
          cancelActiveCardDrag();
        }
      }}
      onResponderMove={(event) => {
        if (
          activeTouchId === null ||
          event.touches.length !== 1 ||
          event.identifier !== activeTouchId
        ) {
          cancelActiveCardDrag();
          return;
        }
        props.onDragMoveNode?.(nodeId(), {
          x: event.pageX,
          y: event.pageY,
        });
      }}
      onResponderEnd={(event) => {
        if (activeTouchId !== null && event.touches.length > 0) {
          cancelActiveCardDrag();
        }
      }}
      onResponderRelease={(event) => {
        pendingOrigin = null;
        if (activeTouchId === null) return;
        if (event.identifier !== activeTouchId) {
          cancelActiveCardDrag();
          return;
        }
        activeTouchId = null;
        props.onDragMoveNode?.(nodeId(), {
          x: event.pageX,
          y: event.pageY,
        });
        props.onDragEndNode?.(nodeId());
      }}
      onResponderTerminate={() => {
        cancelActiveCardDrag();
      }}
      onResponderTerminationRequest={(event) => event.touches.length > 1}
      onLayout={(event) =>
        props.onMeasureSize(
          nodeId(),
          event.bounds.size.width,
          event.bounds.size.height,
        )
      }
      style={{
        position: "absolute",
        left: props.item().x,
        top: props.item().y,
        minWidth: 140,
        maxWidth: 260,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 8,
        borderWidth: selected() ? 2 : 1,
        borderStyle: dragging() ? "dashed" : "solid",
        borderColor: selected()
          ? props.palette().selectedBorder
          : liveNode().locked
            ? props.palette().lockedBorder
            : agentNew()
              ? props.palette().agentHighlightBorder
              : props.palette().nodeBorder,
        backgroundColor: agentNew()
          ? props.palette().agentHighlightBg
          : props.palette().nodeBg,
        boxShadow: agentNew()
          ? [
              {
                x: 0,
                y: 0,
                blur: 14,
                spread: 1,
                color: props.palette().agentHighlightGlow,
              },
            ]
          : undefined,
        animationName:
          agentNew() && !editing() && !dragging() ? "pulse" : "none",
        animationDuration: 650,
        animationIterationCount: 2,
        opacity: editing() ? 0 : dragging() ? 0.45 : 1,
        pointerEvents: editing() ? "none" : "auto",
        gap: 4,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          pointerEvents: "box-none",
        }}
      >
        <Text
          style={{
            flexShrink: 1,
            fontSize: 14,
            fontWeight: props.item().depth === 0 ? "600" : "500",
            color: props.palette().ink,
            pointerEvents: "none",
          }}
        >
          {liveNode().title}
        </Text>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            pointerEvents: "box-none",
          }}
        >
          <If when={agentNew()}>
            <View
              testID={`mind-ai-marker-${currentId}`}
              accessibilityLabel="AI updated"
              style={{
                ...indicatorDotBase,
                backgroundColor: props.palette().agentHighlightBorder,
              }}
            />
          </If>
          <If when={liveNode().locked}>
            <View
              testID={`mind-lock-marker-${currentId}`}
              accessibilityLabel="Locked"
              style={{
                ...indicatorDotBase,
                backgroundColor: props.palette().lockedBorder,
              }}
            />
          </If>
          {props.renderNodeAccessory?.(slotContext) ?? null}
          <If when={props.item().hiddenChildCount > 0}>
            <View
              testID={`mind-expand-${currentId}`}
              role="button"
              focusable={false}
              onTouchStart={(event) => {
                blockedExpandTouchId = event.identifier;
              }}
              onTouchEnd={() => {
                blockedExpandTouchId = null;
              }}
              onTouchCancel={() => {
                blockedExpandTouchId = null;
              }}
              onPress={() => props.onToggleCollapse(nodeId())}
              style={{
                paddingHorizontal: 6,
                paddingVertical: 2,
                borderRadius: 10,
                backgroundColor: props.palette().badgeBg,
              }}
            >
              <Text
                style={{
                  fontSize: 11,
                  color: props.palette().mutedInk,
                  pointerEvents: "none",
                }}
              >
                {`+${String(props.item().hiddenChildCount)}`}
              </Text>
            </View>
          </If>
        </View>
      </View>
      <If when={liveNode().badges.length > 0}>
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            gap: 4,
            pointerEvents: "none",
          }}
        >
          <Each of={liveNode().badges} key="index">
            {(badge) => (
              <View
                style={{
                  paddingHorizontal: 6,
                  paddingVertical: 2,
                  borderRadius: 4,
                  backgroundColor: props.palette().badgeBg,
                }}
              >
                <Text style={{ fontSize: 11, color: props.palette().mutedInk }}>
                  {badge().label}
                </Text>
              </View>
            )}
          </Each>
        </View>
      </If>
      {props.renderNodeFooter?.(slotContext) ?? null}
    </View>
  );
}
