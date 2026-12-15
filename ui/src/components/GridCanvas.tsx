import React, { useEffect, useRef, useState } from "react";
import { Application, Container, Graphics, Text, TextStyle } from "pixi.js";
import {
  GridCell,
  OrderMode,
  PatchHead,
  PlacementMode,
  SegmentDef,
  SegmentDirection,
  SegmentPresetKind,
  SubgroupDef,
  cellKey,
} from "../types";
import { getModelColorNumber } from "../utils/fixtureColors";
import {
  computeGeometricOrder,
  computeGroupedGeometricOrders,
  computeSelectionGeometry,
  computeVisualFlowArrows,
  FlowArrow,
  GroupBucketInput,
  isSymmetricalOrderMode,
  isWaveBadgeMode,
  OrderedStep,
  SelectionBounds,
} from "../utils/geometryOrder";
import {
  computeCompositeSegmentOrder,
  getSegmentDirectionLabel,
  SEGMENT_COLORS,
} from "../utils/segmentOrder";
import { SHAPE_OPTIONS, ShapeKind } from "../utils/shapeLayouts";
import { computeMatricksSlices } from "../utils/matricks";
import { NumberStepper } from "./UiControls";
import {
  IconBoxes,
  IconChevronLeft,
  IconChevronRight,
  IconClose,
  IconEdit,
  IconFlip,
  IconHand,
  IconLayers,
  IconLink,
  IconMinus,
  IconPlus,
  IconRecord,
  IconRefresh,
  IconRoute,
  IconSkip,
  IconSliders,
  IconTarget,
  IconZap,
} from "./Icons";

export interface MatchingGroupBadge {
  id: number;
  name: string;
  count: number;
  exact: boolean;
}

interface GridCanvasProps {
  width: number;
  height: number;
  cells: GridCell[];
  selectedKeys: string[];
  activeSubgroup: SubgroupDef | null;
  placementMode: PlacementMode | null;
  onSelectKeys: (keys: string[]) => void;
  onMoveSelected: (dx: number, dy: number) => void;
  onDropPlacementAt: (x: number, y: number) => void;
  onTogglePlacementOrientation: () => void;
  onTogglePlacementReverse: () => void;
  onCancelPlacement: () => void;
  onClearSelected: () => void;
  onAlignSelected: (axis: "x" | "y") => void;
  onReverseSelected: () => void;
  onRotateSelected: () => void;
  onSpreadSelected: () => void;
  onSelectInMagicQ: () => void;
  onSelectWholeGridInMagicQ: () => void;
  onRecordSelectionInMagicQ: () => void;
  onConsoleAction: (action: "locate" | "highlight" | "clear") => void;
  liveEnabled: boolean;
  onToggleLive: (next: boolean) => void;
  liveSource: string;
  autoSelectEnabled: boolean;
  onToggleAutoSelect: (next: boolean) => void;
  selectionMode: "heads" | "groups";
  onChangeSelectionMode: (mode: "heads" | "groups") => void;
  selectionOrderMode: OrderMode;
  onChangeSelectionOrderMode: (mode: OrderMode) => void;
  onFlipOrderMode: () => void;
  orderPanelTab: "waves" | "segments";
  onChangeOrderPanelTab: (tab: "waves" | "segments") => void;
  segments: SegmentDef[];
  activeSegmentId: string | null;
  onSelectSegment: (seg: SegmentDef, additive?: boolean) => void;
  onAddSegmentFromSelection: () => void;
  onApplySegmentPreset: (preset: SegmentPresetKind) => void;
  onRebuildSegments: () => void;
  onUpdateSegmentDirection: (id: string, dir: SegmentDirection) => void;
  onFlipSegment: (id: string) => void;
  onFlipAllSegments: () => void;
  onToggleCenterSegments: (id?: string) => void;
  onMoveSegment: (id: string, delta: -1 | 1) => void;
  onDeleteSegment: (id: string) => void;
  onClearSegments: () => void;
  onSelectSegmentInMagicQ: (seg: SegmentDef) => void;
  onRecordSegmentInMagicQ: (seg: SegmentDef) => void;
  onSaveSingleSegmentAsSubgroup: (seg: SegmentDef) => void;
  onSaveAllSegmentsAsSubgroups: () => void;
  onStartRecordAllSegments: () => void;
  onSkipSegmentRecQueue: () => void;
  onSelectSegmentsWithinGroups: () => void;
  orderSeed: number;
  onRerollOrderSeed: () => void;
  onArrangeShape: (shape: ShapeKind) => void;
  onSaveOrderedSubgroup: () => void;
  groupBuckets: GroupBucketInput[];
  matchingGroups: MatchingGroupBadge[];
  onPickMatchingGroup: (groupId: number, name: string) => void;
  onDropExternalHeads: (
    heads: PatchHead[],
    x: number,
    y: number,
    orientation: "horizontal" | "vertical"
  ) => void;
  dragPayloadRef: React.MutableRefObject<PatchHead[] | null>;
  liveIntensities: Record<number, number>;
  oscRunning: boolean;
  touchMode: boolean;
  layoutKey?: string;
  gridCursor: { x: number; y: number };
  cursorMode: "none" | "append_x" | "newline_y";
  onChangeCursorMode: (mode: "none" | "append_x" | "newline_y") => void;
  onCursorChange: (x: number, y: number) => void;
  onTransposeSelected: () => void;
  onMirrorSelected: (axis: "x" | "y") => void;
  onRemoveGapsSelected: () => void;
  onLinearizeSelected: (mode: "xy" | "yx" | "head") => void;
  multiGroupMode: boolean;
  onToggleMultiGroupMode: () => void;
  selectedGroupIds: number[];
  awaitingGroupBind: {
    label: string;
    headCount: number;
    queueIndex?: number;
    queueTotal?: number;
  } | null;
  onCaptureRecordedGroup: () => void;
  onCancelCaptureRecordedGroup: () => void;
  gridGroupNo: number;
  onChangeGridWidth: (val: number) => void;
  onChangeGridHeight: (val: number) => void;
  onChangeGridGroupNo: (val: number) => void;
}

const CELL_SIZE = 54;
const CELL_GAP = 6;
const STEP = CELL_SIZE + CELL_GAP;

const AXIS_STYLE = new TextStyle({
  fill: 0x525661,
  fontSize: 11,
  fontFamily: "Inter, Segoe UI, sans-serif",
  fontWeight: "600",
});
const HEAD_SEL_STYLE = new TextStyle({
  fill: 0xffffff,
  fontSize: 15,
  fontFamily: "Inter, Segoe UI, sans-serif",
  fontWeight: "800",
});
const HEAD_IDLE_STYLE = new TextStyle({
  fill: 0xf0f2f5,
  fontSize: 15,
  fontFamily: "Inter, Segoe UI, sans-serif",
  fontWeight: "800",
});
const DMX_STYLE = new TextStyle({
  fill: 0x848a97,
  fontSize: 10,
  fontFamily: "Consolas, monospace",
});
const BADGE_STYLE = new TextStyle({
  fill: 0x0c0d0f,
  fontSize: 10,
  fontFamily: "Inter, Segoe UI, sans-serif",
  fontWeight: "800",
});
const GHOST_NUM_STYLE = new TextStyle({
  fill: 0xffffff,
  fontSize: 14,
  fontFamily: "Inter, Segoe UI, sans-serif",
  fontWeight: "800",
});
const GHOST_IDX_STYLE = new TextStyle({
  fill: 0xf0962a,
  fontSize: 10,
  fontFamily: "Inter, Segoe UI, sans-serif",
  fontWeight: "700",
});

function clearContainerFull(container: Container) {
  const old = container.removeChildren();
  for (const child of old) {
    child.destroy({ children: true, texture: true, textureSource: true, context: true });
  }
}

export const GridCanvas: React.FC<GridCanvasProps> = ({
  width,
  height,
  cells,
  selectedKeys,
  activeSubgroup,
  placementMode,
  onSelectKeys,
  onMoveSelected,
  onDropPlacementAt,
  onTogglePlacementOrientation,
  onTogglePlacementReverse,
  onCancelPlacement,
  onClearSelected,
  onAlignSelected,
  onReverseSelected,
  onRotateSelected,
  onSpreadSelected,
  onSelectInMagicQ,
  onSelectWholeGridInMagicQ,
  onRecordSelectionInMagicQ,
  onConsoleAction,
  liveEnabled,
  onToggleLive,
  liveSource,
  autoSelectEnabled,
  onToggleAutoSelect,
  selectionMode,
  onChangeSelectionMode,
  selectionOrderMode,
  onChangeSelectionOrderMode,
  onFlipOrderMode,
  orderPanelTab,
  onChangeOrderPanelTab,
  segments,
  activeSegmentId,
  onSelectSegment,
  onAddSegmentFromSelection,
  onApplySegmentPreset,
  onRebuildSegments,
  onUpdateSegmentDirection,
  onFlipSegment,
  onFlipAllSegments,
  onToggleCenterSegments,
  onMoveSegment,
  onDeleteSegment,
  onClearSegments,
  onSelectSegmentInMagicQ,
  onRecordSegmentInMagicQ,
  onSaveSingleSegmentAsSubgroup,
  onSaveAllSegmentsAsSubgroups,
  onStartRecordAllSegments,
  onSkipSegmentRecQueue,
  onSelectSegmentsWithinGroups,
  orderSeed,
  onRerollOrderSeed,
  onArrangeShape,
  onSaveOrderedSubgroup,
  groupBuckets,
  matchingGroups,
  onPickMatchingGroup,
  onDropExternalHeads,
  dragPayloadRef,
  liveIntensities,
  oscRunning,
  touchMode,
  layoutKey,
  gridCursor,
  cursorMode,
  onChangeCursorMode,
  onCursorChange,
  onTransposeSelected,
  onMirrorSelected,
  onRemoveGapsSelected,
  onLinearizeSelected,
  multiGroupMode,
  onToggleMultiGroupMode,
  selectedGroupIds,
  awaitingGroupBind,
  onCaptureRecordedGroup,
  onCancelCaptureRecordedGroup,
  gridGroupNo,
  onChangeGridWidth,
  onChangeGridHeight,
  onChangeGridGroupNo,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const appRef = useRef<Application | null>(null);
  const worldRef = useRef<Container | null>(null);
  const axisLayerRef = useRef<Container | null>(null);
  const gridLayerRef = useRef<Container | null>(null);
  const liveLayerRef = useRef<Graphics | null>(null);
  const overlayLayerRef = useRef<Graphics | null>(null);
  const ghostLayerRef = useRef<Container | null>(null);
  const targetIntensitiesRef = useRef<Record<number, number>>({});
  const displayedIntensitiesRef = useRef<Record<number, number>>({});
  const liveDirtyRef = useRef(true);

  const [zoom, setZoom] = useState(1);
  const [panTool, setPanTool] = useState(false);
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [editToolsOpen, setEditToolsOpen] = useState(false);
  const [matricksOpen, setMatricksOpen] = useState(false);
  const [orderBarOpen, setOrderBarOpen] = useState(false);
  const [centerAxis, setCenterAxis] = useState<"portal" | "x" | "y" | "2d">("portal");
  const [mBlocks, setMBlocks] = useState(1);
  const [mGroups, setMGroups] = useState(1);
  const [mWings, setMWings] = useState(1);
  const [mStep, setMStep] = useState(0);
  const [matricksBaseKeys, setMatricksBaseKeys] = useState<string[] | null>(null);
  const panToolRef = useRef(false);
  panToolRef.current = panTool;
  const multiSelectModeRef = useRef(false);
  multiSelectModeRef.current = multiSelectMode;
  const panRef = useRef({ x: 40, y: 40 });
  const zoomRef = useRef(1);
  const spaceHeldRef = useRef(false);
  const hoverCoordRef = useRef<{ x: number; y: number } | null>(null);
  const activePointersRef = useRef<Map<number, { sx: number; sy: number }>>(new Map());
  const pinchRef = useRef<{
    dist: number;
    midX: number;
    midY: number;
    startZoom: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);
  const wasPinchingRef = useRef(false);

  const stateRef = useRef({
    width,
    height,
    cells,
    selectedKeys,
    activeSubgroup,
    placementMode,
    liveEnabled,
    liveIntensities,
    touchMode,
    gridCursor,
    selectionMode,
    selectionOrderMode,
    orderPanelTab,
    segments,
    activeSegmentId,
    orderSeed,
    orderBarOpen,
    groupBuckets,
  });
  stateRef.current = {
    width,
    height,
    cells,
    selectedKeys,
    activeSubgroup,
    placementMode,
    liveEnabled,
    liveIntensities,
    touchMode,
    gridCursor,
    selectionMode,
    selectionOrderMode,
    orderPanelTab,
    segments,
    activeSegmentId,
    orderSeed,
    orderBarOpen,
    groupBuckets,
  };

  const callbacksRef = useRef({
    onSelectKeys,
    onMoveSelected,
    onDropPlacementAt,
    onTogglePlacementOrientation,
    onTogglePlacementReverse,
    onCancelPlacement,
    onClearSelected,
    onCursorChange,
  });
  callbacksRef.current = {
    onSelectKeys,
    onMoveSelected,
    onDropPlacementAt,
    onTogglePlacementOrientation,
    onTogglePlacementReverse,
    onCancelPlacement,
    onClearSelected,
    onCursorChange,
  };

  const dragRef = useRef<{
    mode: "none" | "pan" | "marquee" | "move";
    startScreenX: number;
    startScreenY: number;
    startPanX: number;
    startPanY: number;
    curScreenX: number;
    curScreenY: number;
    additive: boolean;
    subtract: boolean;
  }>({
    mode: "none",
    startScreenX: 0,
    startScreenY: 0,
    startPanX: 0,
    startPanY: 0,
    curScreenX: 0,
    curScreenY: 0,
    additive: false,
    subtract: false,
  });

  const fitToView = () => {
    const host = hostRef.current;
    const world = worldRef.current;
    if (!host || !world) return;
    const cw = host.clientWidth;
    const ch = host.clientHeight;
    if (cw < 20 || ch < 20) return;

    const axisPadL = 32;
    const axisPadT = 26;
    const gridW = Math.max(1, stateRef.current.width) * STEP;
    const gridH = Math.max(1, stateRef.current.height) * STEP;
    const nextZoom = Math.max(
      0.22,
      Math.min(1.5, Math.min((cw - axisPadL - 20) / gridW, (ch - axisPadT - 20) / gridH))
    );
    const nextPanX = Math.max(axisPadL, (cw - gridW * nextZoom) / 2);
    const nextPanY = Math.max(axisPadT, (ch - gridH * nextZoom) / 2);
    zoomRef.current = nextZoom;
    panRef.current = { x: nextPanX, y: nextPanY };
    world.scale.set(nextZoom);
    world.position.set(nextPanX, nextPanY);
    setZoom(nextZoom);
  };

  const drawGhostPreview = (overridePm?: PlacementMode | null) => {
    const layer = ghostLayerRef.current;
    if (!layer) return;
    clearContainerFull(layer);

    const pm = overridePm ?? stateRef.current.placementMode;
    const hover = hoverCoordRef.current;
    if (!pm || !hover || pm.heads.length === 0) return;

    const { width: w, height: h, cells: existingCells } = stateRef.current;
    const occupiedCoords = new Set(existingCells.map((c) => cellKey(c.x, c.y)));
    const ordered = pm.reverse ? [...pm.heads].reverse() : pm.heads;

    const g = new Graphics();

    ordered.forEach((hd, i) => {
      const gx = pm.orientation === "horizontal" ? hover.x + i : hover.x;
      const gy = pm.orientation === "vertical" ? hover.y + i : hover.y;
      const px = (gx - 1) * STEP;
      const py = (gy - 1) * STEP;
      const outOfBounds = gx < 1 || gx > w || gy < 1 || gy > h;
      const collision = !outOfBounds && occupiedCoords.has(cellKey(gx, gy));
      const strokeCol = outOfBounds ? 0xe53e3e : collision ? 0xf59e0b : 0x3dc7d6;

      g.roundRect(px, py, CELL_SIZE, CELL_SIZE, 8)
        .fill({ color: strokeCol, alpha: 0.22 })
        .stroke({ color: strokeCol, width: 2, alpha: 0.95 });

      const t = new Text({ text: `${hd.headNo}`, style: GHOST_NUM_STYLE });
      t.anchor.set(0.5, 0.5);
      t.position.set(px + CELL_SIZE / 2, py + CELL_SIZE / 2 - 4);
      layer.addChild(t);

      const st = new Text({ text: `#${i + 1}`, style: GHOST_IDX_STYLE });
      st.anchor.set(0.5, 1);
      st.position.set(px + CELL_SIZE / 2, py + CELL_SIZE - 5);
      layer.addChild(st);
    });

    layer.addChildAt(g, 0);
  };

  const drawAxisLabels = () => {
    const layer = axisLayerRef.current;
    if (!layer) return;
    clearContainerFull(layer);

    const { width: w, height: h } = stateRef.current;
    for (let x = 1; x <= w; x++) {
      const tx = new Text({ text: String(x), style: AXIS_STYLE });
      tx.anchor.set(0.5, 1);
      tx.position.set((x - 1) * STEP + CELL_SIZE / 2, -6);
      layer.addChild(tx);
    }
    for (let y = 1; y <= h; y++) {
      const ty = new Text({ text: String(y), style: AXIS_STYLE });
      ty.anchor.set(1, 0.5);
      ty.position.set(-8, (y - 1) * STEP + CELL_SIZE / 2);
      layer.addChild(ty);
    }
  };

  const drawOverlay = () => {
    const g = overlayLayerRef.current;
    if (!g) return;
    g.clear();
    const d = dragRef.current;
    if (d.mode === "marquee") {
      const x1 = Math.min(d.startScreenX, d.curScreenX);
      const y1 = Math.min(d.startScreenY, d.curScreenY);
      const w = Math.abs(d.curScreenX - d.startScreenX);
      const h = Math.abs(d.curScreenY - d.startScreenY);
      const boxCol = d.subtract ? 0xfb7185 : d.additive ? 0x34d399 : 0x3dc7d6;
      g.rect(x1, y1, w, h)
        .fill({ color: boxCol, alpha: 0.14 })
        .stroke({ color: boxCol, width: 1.5, alpha: 0.9 });
    } else if (d.mode === "move") {
      const z = zoomRef.current;
      const dxCells = Math.round((d.curScreenX - d.startScreenX) / (STEP * z));
      const dyCells = Math.round((d.curScreenY - d.startScreenY) / (STEP * z));
      if (dxCells !== 0 || dyCells !== 0) {
        const selectedSet = new Set(stateRef.current.selectedKeys);
        for (const c of stateRef.current.cells) {
          if (!selectedSet.has(cellKey(c.x, c.y))) continue;
          const nx = c.x + dxCells;
          const ny = c.y + dyCells;
          if (nx < 1 || nx > stateRef.current.width || ny < 1 || ny > stateRef.current.height) continue;
          const sx = panRef.current.x + (nx - 1) * STEP * z;
          const sy = panRef.current.y + (ny - 1) * STEP * z;
          g.roundRect(sx, sy, CELL_SIZE * z, CELL_SIZE * z, 8 * z)
            .fill({ color: 0xe7922e, alpha: 0.25 })
            .stroke({ color: 0xe7922e, width: 2, alpha: 0.95 });
        }
      }
    }
  };

  const redrawGrid = () => {
    const layer = gridLayerRef.current;
    if (!layer) return;
    clearContainerFull(layer);

    const {
      width: w,
      height: h,
      cells: list,
      selectedKeys: sel,
      activeSubgroup: sub,
    } = stateRef.current;
    const cellMap = new Map<string, GridCell>();
    for (const c of list) cellMap.set(cellKey(c.x, c.y), c);
    const selectedSet = new Set(sel);

    const subRank = new Map<number, number>();
    if (sub) {
      sub.headNos.forEach((hn, idx) => {
        if (!subRank.has(hn)) subRank.set(hn, idx + 1);
      });
    }

    const selCells = list.filter((c) => selectedSet.has(cellKey(c.x, c.y)));
    const modeNow = stateRef.current.selectionOrderMode;
    const isSegMode =
      stateRef.current.orderPanelTab === "segments" &&
      stateRef.current.segments.length > 0;
    const segComposite = isSegMode
      ? computeCompositeSegmentOrder(list, stateRef.current.segments)
      : null;

    const segCellInfo = new Map<
      string,
      { color: number; badgeText: string; isActiveSeg: boolean }
    >();
    if (segComposite) {
      for (const res of segComposite.resolved) {
        const useWave =
          res.segment.direction === "center_out" ||
          res.segment.direction === "center_in";
        const isAct = res.segment.id === stateRef.current.activeSegmentId;
        res.steps.forEach((st, idx) => {
          if (!segCellInfo.has(st.key)) {
            const globalSt = res.globalSteps[idx];
            const num = useWave
              ? st.waveRank
              : globalSt
                ? globalSt.stepIndex
                : st.stepIndex;
            segCellInfo.set(st.key, {
              color: res.color,
              badgeText: String(num),
              isActiveSeg: isAct,
            });
          }
        });
      }
    }

    const showOrderOverlay =
      !isSegMode &&
      (stateRef.current.orderBarOpen || modeNow !== "selection") &&
      selCells.length >= 2;
    const isSym = isSymmetricalOrderMode(modeNow);
    const useWaveBadge = isWaveBadgeMode(modeNow);

    let orderedSteps: OrderedStep[] = [];
    let flowArrows: FlowArrow[] = [];
    let overlayCenters: { bounds: SelectionBounds }[] = [];

    if (showOrderOverlay) {
      if (stateRef.current.selectionMode === "groups" && stateRef.current.groupBuckets.length > 0) {
        const grouped = computeGroupedGeometricOrders(
          selCells,
          modeNow,
          stateRef.current.groupBuckets,
          sel,
          stateRef.current.orderSeed
        );
        orderedSteps = grouped.combined;
        flowArrows = grouped.buckets.flatMap((b) => b.arrows);
        overlayCenters = grouped.buckets.map((b) => ({ bounds: b.bounds }));
      } else {
        const geom = computeSelectionGeometry(selCells);
        orderedSteps = computeGeometricOrder(selCells, modeNow, sel, stateRef.current.orderSeed);
        flowArrows = computeVisualFlowArrows(orderedSteps, modeNow, geom.bounds);
        overlayCenters = [{ bounds: geom.bounds }];
      }
    }

    const stepByCoord = new Map<string, OrderedStep>();
    for (const s of orderedSteps) stepByCoord.set(s.key, s);

    const bg = new Graphics();

    for (let y = 1; y <= h; y++) {
      for (let x = 1; x <= w; x++) {
        const px = (x - 1) * STEP;
        const py = (y - 1) * STEP;
        const key = cellKey(x, y);
        const cell = cellMap.get(key);
        const isSel = selectedSet.has(key);

        if (!cell) {
          bg.roundRect(px, py, CELL_SIZE, CELL_SIZE, 6)
            .fill({ color: isSel ? 0x1c1e24 : 0x121316 })
            .stroke({ color: isSel ? 0xf0962a : 0x1e2027, width: isSel ? 1.8 : 1 });
          continue;
        }

        const modelKey = cell.modelName || cell.label.replace(/^\d+\s+/, "");
        const accent = getModelColorNumber(modelKey);
        const segMeta = segCellInfo.get(key);
        const fillCol = cell.missing ? 0x2c1417 : isSel ? 0x2a1e0e : 0x181a1f;
        const borderCol = segMeta
          ? segMeta.color
          : isSel
            ? 0xf0962a
            : cell.missing
              ? 0xef4444
              : 0x2a2d36;

        if (segMeta?.isActiveSeg) {
          bg.roundRect(px - 2, py - 2, CELL_SIZE + 4, CELL_SIZE + 4, 8)
            .stroke({ color: segMeta.color, width: 1.5, alpha: 0.45 });
        }

        bg.roundRect(px, py, CELL_SIZE, CELL_SIZE, 6)
          .fill({ color: fillCol })
          .stroke({ color: borderCol, width: segMeta ? (segMeta.isActiveSeg ? 2.2 : 1.7) : isSel ? 2 : 1 });

        bg.roundRect(px + 5, py + 4, CELL_SIZE - 10, 2.5, 1.5).fill({ color: accent, alpha: isSel ? 1 : 0.85 });

        if (isSel) {
          bg.circle(px + 9, py + 14, 3).fill({ color: 0xfbbf24 });
        }

        const title = new Text({
          text: cell.elementNo > 0 ? `${cell.headNo}.${cell.elementNo}` : `${cell.headNo}`,
          style: isSel ? HEAD_SEL_STYLE : HEAD_IDLE_STYLE,
        });
        title.anchor.set(0.5, 0.5);
        title.position.set(px + CELL_SIZE / 2, py + CELL_SIZE / 2 - 4);
        layer.addChild(title);

        if (cell.dmx || cell.label) {
          const subText = cell.dmx || cell.label.slice(0, 8);
          const dt = new Text({ text: subText, style: DMX_STYLE });
          dt.anchor.set(0.5, 1);
          dt.position.set(px + CELL_SIZE / 2, py + CELL_SIZE - 5);
          layer.addChild(dt);
        }

        if (cell.missing) {
          bg.circle(px + 10, py + 14, 6).fill({ color: 0xe53e3e });
          const warn = new Text({ text: "!", style: BADGE_STYLE });
          warn.anchor.set(0.5, 0.5);
          warn.position.set(px + 10, py + 14);
          layer.addChild(warn);
        }

        const stepInfo = stepByCoord.get(key);
        const segBadge = segCellInfo.get(key);
        const order = segBadge
          ? segBadge.badgeText
          : stepInfo
            ? useWaveBadge
              ? stepInfo.waveRank
              : stepInfo.stepIndex
            : subRank.get(cell.headNo);
        if (order !== undefined) {
          const pillCol = segBadge ? segBadge.color : stepInfo ? 0x38bdf8 : 0xe7922e;
          const badgeW = String(order).length >= 2 ? 22 : 19;
          bg.roundRect(px + CELL_SIZE - badgeW - 4, py + 7, badgeW, 15, 4).fill({ color: pillCol });
          const ot = new Text({ text: String(order), style: BADGE_STYLE });
          ot.anchor.set(0.5, 0.5);
          ot.position.set(px + CELL_SIZE - badgeW / 2 - 4, py + 14.5);
          layer.addChild(ot);
        }
      }
    }

    const cur = stateRef.current.gridCursor;
    if (!stateRef.current.touchMode && cur.x >= 1 && cur.x <= w && cur.y >= 1 && cur.y <= h) {
      const cpx = (cur.x - 1) * STEP;
      const cpy = (cur.y - 1) * STEP;
      bg.roundRect(cpx - 2, cpy - 2, CELL_SIZE + 4, CELL_SIZE + 4, 10)
        .stroke({ color: 0x38bdf8, width: 2, alpha: 0.88 });
      bg.circle(cpx + 6, cpy + 6, 3).fill({ color: 0x38bdf8, alpha: 0.95 });
    }

    layer.addChildAt(bg, 0);

    if (showOrderOverlay && orderedSteps.length >= 2) {
      const pathG = new Graphics();
      const isPortalAnchor =
        modeNow === "center_out_portal" ||
        modeNow === "center_in_portal" ||
        modeNow === "center_out" ||
        modeNow === "edges_in" ||
        modeNow === "v_wave_down";
      const isBottomAnchor = modeNow === "v_wave_up";
      const showCenterCrosshair =
        isSym ||
        modeNow === "clock_cw" ||
        modeNow === "clock_ccw" ||
        modeNow === "spiral_in" ||
        modeNow === "spiral_out" ||
        modeNow === "cross_x";

      if (showCenterCrosshair) {
        for (const item of overlayCenters) {
          const gcx = (item.bounds.cx - 1) * STEP + CELL_SIZE / 2;
          const anchorY = isPortalAnchor
            ? item.bounds.minY
            : isBottomAnchor
              ? item.bounds.maxY
              : item.bounds.cy;
          const gcy = (anchorY - 1) * STEP + CELL_SIZE / 2;
          pathG.circle(gcx, gcy, 6).fill({ color: 0xffc145, alpha: 0.25 }).stroke({ color: 0xffc145, width: 1.8 });
          pathG.moveTo(gcx - 10, gcy).lineTo(gcx + 10, gcy).stroke({ color: 0xffc145, width: 1.5, alpha: 0.9 });
          pathG.moveTo(gcx, gcy - 10).lineTo(gcx, gcy + 10).stroke({ color: 0xffc145, width: 1.5, alpha: 0.9 });
        }
      }

      const arrowColor = isSym ? 0xff5e66 : 0x38bdf8;
      for (const arr of flowArrows) {
        const ax = (arr.from.x - 1) * STEP + CELL_SIZE / 2;
        const ay = (arr.from.y - 1) * STEP + CELL_SIZE / 2;
        const bx = (arr.to.x - 1) * STEP + CELL_SIZE / 2;
        const by = (arr.to.y - 1) * STEP + CELL_SIZE / 2;
        pathG.moveTo(ax, ay).lineTo(bx, by).stroke({ color: arrowColor, width: 2.2, alpha: 0.72 });

        const len = Math.hypot(bx - ax, by - ay);
        if (len > 14) {
          const ux = (bx - ax) / len;
          const uy = (by - ay) / len;
          const mx = (ax + bx) / 2;
          const my = (ay + by) / 2;
          const sz = 5;
          pathG
            .moveTo(mx + ux * sz, my + uy * sz)
            .lineTo(mx - ux * sz - uy * (sz * 0.7), my - uy * sz + ux * (sz * 0.7))
            .lineTo(mx - ux * sz + uy * (sz * 0.7), my - uy * sz - ux * (sz * 0.7))
            .closePath()
            .fill({ color: arrowColor, alpha: 0.95 });
        }
      }

      layer.addChild(pathG);
    }

    if (!isSegMode && !showOrderOverlay && sub && sub.headNos.length >= 2) {
      const byDmx = new Map<string, GridCell>();
      const byHead = new Map<number, GridCell>();
      for (const c of list) {
        if (c.dmx && !byDmx.has(c.dmx)) byDmx.set(c.dmx, c);
        if (!byHead.has(c.headNo)) byHead.set(c.headNo, c);
      }
      const subOrderedCells: GridCell[] = [];
      const seenSubKeys = new Set<string>();
      sub.headNos.forEach((hn, idx) => {
        const dmx = sub.dmxKeys?.[idx];
        const hit = (dmx ? byDmx.get(dmx) : undefined) ?? byHead.get(hn);
        if (!hit) return;
        const k = cellKey(hit.x, hit.y);
        if (!seenSubKeys.has(k)) {
          seenSubKeys.add(k);
          subOrderedCells.push(hit);
        }
      });

      if (subOrderedCells.length >= 2) {
        const subG = new Graphics();
        for (let i = 0; i < subOrderedCells.length - 1; i++) {
          const from = subOrderedCells[i];
          const to = subOrderedCells[i + 1];
          if (Math.hypot(to.x - from.x, to.y - from.y) > 4.5) continue;
          const ax = (from.x - 1) * STEP + CELL_SIZE / 2;
          const ay = (from.y - 1) * STEP + CELL_SIZE / 2;
          const bx = (to.x - 1) * STEP + CELL_SIZE / 2;
          const by = (to.y - 1) * STEP + CELL_SIZE / 2;
          subG.moveTo(ax, ay).lineTo(bx, by).stroke({ color: 0xe7922e, width: 2.2, alpha: 0.78 });

          const len = Math.hypot(bx - ax, by - ay);
          if (len > 14) {
            const ux = (bx - ax) / len;
            const uy = (by - ay) / len;
            const mx = (ax + bx) / 2;
            const my = (ay + by) / 2;
            const sz = 5;
            subG
              .moveTo(mx + ux * sz, my + uy * sz)
              .lineTo(mx - ux * sz - uy * (sz * 0.7), my - uy * sz + ux * (sz * 0.7))
              .lineTo(mx - ux * sz + uy * (sz * 0.7), my - uy * sz - ux * (sz * 0.7))
              .closePath()
              .fill({ color: 0xffc145, alpha: 0.96 });
          }
        }
        layer.addChild(subG);
      }
    }

    if (isSegMode && segComposite && segComposite.resolved.length > 0) {
      const segG = new Graphics();

      for (const tr of segComposite.transitionArrows) {
        const ax = (tr.from.x - 1) * STEP + CELL_SIZE / 2;
        const ay = (tr.from.y - 1) * STEP + CELL_SIZE / 2;
        const bx = (tr.to.x - 1) * STEP + CELL_SIZE / 2;
        const by = (tr.to.y - 1) * STEP + CELL_SIZE / 2;
        segG.moveTo(ax, ay).lineTo(bx, by).stroke({ color: 0x94a3b8, width: 1.6, alpha: 0.65 });
        const len = Math.hypot(bx - ax, by - ay);
        if (len > 14) {
          const ux = (bx - ax) / len;
          const uy = (by - ay) / len;
          const mx = (ax + bx) / 2;
          const my = (ay + by) / 2;
          const sz = 4.5;
          segG
            .moveTo(mx + ux * sz, my + uy * sz)
            .lineTo(mx - ux * sz - uy * (sz * 0.7), my - uy * sz + ux * (sz * 0.7))
            .lineTo(mx - ux * sz + uy * (sz * 0.7), my - uy * sz - ux * (sz * 0.7))
            .closePath()
            .fill({ color: 0xcbd5e1, alpha: 0.85 });
        }
      }

      for (const res of segComposite.resolved) {
        if (
          res.segment.direction === "center_out" ||
          res.segment.direction === "center_in"
        ) {
          const scx = (res.bounds.cx - 1) * STEP + CELL_SIZE / 2;
          const scy = (res.bounds.cy - 1) * STEP + CELL_SIZE / 2;
          segG
            .circle(scx, scy, 5)
            .fill({ color: res.color, alpha: 0.25 })
            .stroke({ color: res.color, width: 1.6 });
        }

        for (const arr of res.arrows) {
          const ax = (arr.from.x - 1) * STEP + CELL_SIZE / 2;
          const ay = (arr.from.y - 1) * STEP + CELL_SIZE / 2;
          const bx = (arr.to.x - 1) * STEP + CELL_SIZE / 2;
          const by = (arr.to.y - 1) * STEP + CELL_SIZE / 2;
          segG.moveTo(ax, ay).lineTo(bx, by).stroke({ color: res.color, width: 2.4, alpha: 0.85 });
          const len = Math.hypot(bx - ax, by - ay);
          if (len > 14) {
            const ux = (bx - ax) / len;
            const uy = (by - ay) / len;
            const mx = (ax + bx) / 2;
            const my = (ay + by) / 2;
            const sz = 5;
            segG
              .moveTo(mx + ux * sz, my + uy * sz)
              .lineTo(mx - ux * sz - uy * (sz * 0.7), my - uy * sz + ux * (sz * 0.7))
              .lineTo(mx - ux * sz + uy * (sz * 0.7), my - uy * sz - ux * (sz * 0.7))
              .closePath()
              .fill({ color: res.color, alpha: 0.98 });
          }
        }
      }

      layer.addChild(segG);
    }
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let ro: ResizeObserver | null = null;

    const app = new Application();
    appRef.current = app;

    (async () => {
      await app.init({
        background: 0x0c0d0f,
        resizeTo: host,
        antialias: true,
        resolution: window.devicePixelRatio || 1,
        autoDensity: true,
      });
      if (disposed) {
        app.destroy(true);
        return;
      }

      app.canvas.style.width = "100%";
      app.canvas.style.height = "100%";
      app.canvas.style.display = "block";
      host.innerHTML = "";
      host.appendChild(app.canvas);

      const syncRendererSize = () => {
        if (disposed || !appRef.current || !hostRef.current) return;
        const cw = Math.max(1, Math.floor(hostRef.current.clientWidth));
        const ch = Math.max(1, Math.floor(hostRef.current.clientHeight));
        appRef.current.renderer.resize(cw, ch);
      };

      ro = new ResizeObserver(() => {
        syncRendererSize();
      });
      ro.observe(host);

      const world = new Container();
      const axisLayer = new Container();
      const gridLayer = new Container();
      const liveLayer = new Graphics();
      const ghostLayer = new Container();
      const overlay = new Graphics();
      world.addChild(axisLayer);
      world.addChild(gridLayer);
      world.addChild(liveLayer);
      world.addChild(ghostLayer);
      app.stage.addChild(world);
      app.stage.addChild(overlay);

      worldRef.current = world;
      axisLayerRef.current = axisLayer;
      gridLayerRef.current = gridLayer;
      liveLayerRef.current = liveLayer;
      ghostLayerRef.current = ghostLayer;
      overlayLayerRef.current = overlay;

      syncRendererSize();
      fitToView();
      drawAxisLabels();
      redrawGrid();
      drawGhostPreview();
      requestAnimationFrame(() => {
        if (disposed) return;
        syncRendererSize();
        fitToView();
      });

      app.ticker.add((ticker) => {
        const g = liveLayerRef.current;
        if (!g) return;
        if (!stateRef.current.liveEnabled) {
          if (Object.keys(displayedIntensitiesRef.current).length > 0 || liveDirtyRef.current) {
            displayedIntensitiesRef.current = {};
            liveDirtyRef.current = false;
            g.clear();
          }
          return;
        }

        const targets = targetIntensitiesRef.current;
        const displayed = displayedIntensitiesRef.current;
        const alphaLerp = Math.min(1, ticker.deltaTime * 0.28);

        let moved = false;
        for (const cell of stateRef.current.cells) {
          const tgt = Math.max(0, Math.min(100, targets[cell.headNo] ?? 0));
          const cur = displayed[cell.headNo] ?? 0;
          if (Math.abs(tgt - cur) >= 0.05) {
            const next = Math.abs(tgt - cur) < 0.4 ? tgt : cur + (tgt - cur) * alphaLerp;
            displayed[cell.headNo] = next;
            moved = true;
          }
        }

        if (!moved && !liveDirtyRef.current) return;
        liveDirtyRef.current = false;

        g.clear();
        for (const cell of stateRef.current.cells) {
          const next = displayed[cell.headNo] ?? 0;
          if (next <= 0.5) continue;
          const norm = next / 100;
          const px = (cell.x - 1) * STEP;
          const py = (cell.y - 1) * STEP;
          const modelKey = cell.modelName || cell.label.replace(/^\d+\s+/, "");
          const accent = getModelColorNumber(modelKey);

          g.roundRect(px + 2, py + 7, CELL_SIZE - 4, CELL_SIZE - 9, 6)
            .fill({ color: accent, alpha: 0.14 + norm * 0.52 })
            .stroke({ color: 0xfef08a, width: 1.5, alpha: 0.25 + norm * 0.65 });
          g.roundRect(
            px + 4,
            py + CELL_SIZE - 7,
            Math.max(5, (CELL_SIZE - 8) * norm),
            4,
            2
          ).fill({ color: 0xffffff, alpha: 0.55 + norm * 0.45 });
        }
      });
    })();

    const onKeyDown = (e: KeyboardEvent) => {
      if (document.activeElement?.tagName === "INPUT") return;
      if (e.code === "Space") {
        spaceHeldRef.current = true;
      } else if (e.key === "Delete") {
        callbacksRef.current.onClearSelected();
      } else if (stateRef.current.placementMode) {
        if (e.key === "Escape") {
          callbacksRef.current.onCancelPlacement();
        } else if (e.key === "r" || e.key === "R" || e.key === "к" || e.key === "К") {
          callbacksRef.current.onTogglePlacementOrientation();
        } else if (e.key === "f" || e.key === "F" || e.key === "а" || e.key === "А") {
          callbacksRef.current.onTogglePlacementReverse();
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") spaceHeldRef.current = false;
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);

    return () => {
      disposed = true;
      ro?.disconnect();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      app.destroy(true);
      appRef.current = null;
      worldRef.current = null;
      axisLayerRef.current = null;
      gridLayerRef.current = null;
      liveLayerRef.current = null;
      ghostLayerRef.current = null;
      overlayLayerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const app = appRef.current;
      const host = hostRef.current;
      if (!app || !host) return;
      const cw = Math.max(1, Math.floor(host.clientWidth));
      const ch = Math.max(1, Math.floor(host.clientHeight));
      app.renderer.resize(cw, ch);
      fitToView();
    });
    return () => cancelAnimationFrame(id);
  }, [width, height, touchMode, layoutKey]);

  useEffect(() => {
    targetIntensitiesRef.current = liveIntensities;
    liveDirtyRef.current = true;
  }, [liveIntensities, liveEnabled, cells]);

  useEffect(() => {
    drawAxisLabels();
  }, [width, height]);

  useEffect(() => {
    redrawGrid();
  }, [width, height, cells, selectedKeys, activeSubgroup, touchMode, gridCursor, selectionMode, selectionOrderMode, orderPanelTab, segments, activeSegmentId, orderSeed, orderBarOpen, groupBuckets]);

  useEffect(() => {
    setMatricksBaseKeys(null);
    setMStep(0);
  }, [width, height, cells.length]);

  useEffect(() => {
    drawGhostPreview();
  }, [placementMode, width, height, cells]);

  const screenToGrid = (clientX: number, clientY: number) => {
    const host = hostRef.current;
    if (!host) return { sx: 0, sy: 0, gx: 0, gy: 0 };
    const rect = host.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const z = zoomRef.current;
    const wx = (sx - panRef.current.x) / z;
    const wy = (sy - panRef.current.y) / z;
    const gx = Math.floor(wx / STEP) + 1;
    const gy = Math.floor(wy / STEP) + 1;
    return { sx, sy, gx, gy };
  };

  const zoomBy = (factor: number) => {
    const host = hostRef.current;
    const world = worldRef.current;
    if (!host || !world) return;
    const rect = host.getBoundingClientRect();
    const mx = rect.width / 2;
    const my = rect.height / 2;

    const oldZoom = zoomRef.current;
    const nextZoom = Math.max(0.25, Math.min(2.5, oldZoom * factor));
    const wx = (mx - panRef.current.x) / oldZoom;
    const wy = (my - panRef.current.y) / oldZoom;
    const nextPanX = mx - wx * nextZoom;
    const nextPanY = my - wy * nextZoom;

    zoomRef.current = nextZoom;
    panRef.current = { x: nextPanX, y: nextPanY };
    world.scale.set(nextZoom);
    world.position.set(nextPanX, nextPanY);
    setZoom(nextZoom);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const { sx, sy, gx, gy } = screenToGrid(e.clientX, e.clientY);
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointersRef.current.set(e.pointerId, { sx, sy });

    if (activePointersRef.current.size === 2) {
      const pts = [...activePointersRef.current.values()];
      const dist = Math.hypot(pts[1].sx - pts[0].sx, pts[1].sy - pts[0].sy);
      const midX = (pts[0].sx + pts[1].sx) / 2;
      const midY = (pts[0].sy + pts[1].sy) / 2;
      dragRef.current.mode = "none";
      overlayLayerRef.current?.clear();
      wasPinchingRef.current = true;
      pinchRef.current = {
        dist: Math.max(10, dist),
        midX,
        midY,
        startZoom: zoomRef.current,
        startPanX: panRef.current.x,
        startPanY: panRef.current.y,
      };
      return;
    }

    if (activePointersRef.current.size > 2 || wasPinchingRef.current) {
      return;
    }

    if (e.button === 1 || e.button === 2 || spaceHeldRef.current || panToolRef.current) {
      dragRef.current = {
        mode: "pan",
        startScreenX: sx,
        startScreenY: sy,
        startPanX: panRef.current.x,
        startPanY: panRef.current.y,
        curScreenX: sx,
        curScreenY: sy,
        additive: false,
        subtract: false,
      };
      return;
    }

    if (stateRef.current.placementMode) {
      if (gx >= 1 && gx <= width && gy >= 1 && gy <= height) {
        callbacksRef.current.onDropPlacementAt(gx, gy);
      }
      return;
    }

    const key = cellKey(gx, gy);
    const hasCell = stateRef.current.cells.some((c) => c.x === gx && c.y === gy);
    const isAlreadySelected = stateRef.current.selectedKeys.includes(key);
    const isAdditive = e.shiftKey || e.ctrlKey || multiSelectModeRef.current;
    const isSubtract = e.altKey;

    if (hasCell && !isAdditive && !isSubtract && !stateRef.current.touchMode) {
      callbacksRef.current.onCursorChange(gx, gy);
      if (!isAlreadySelected) {
        stateRef.current.selectedKeys = [key];
        callbacksRef.current.onSelectKeys([key]);
      }
      dragRef.current = {
        mode: "move",
        startScreenX: sx,
        startScreenY: sy,
        startPanX: panRef.current.x,
        startPanY: panRef.current.y,
        curScreenX: sx,
        curScreenY: sy,
        additive: false,
        subtract: false,
      };
      return;
    }

    dragRef.current = {
      mode: "marquee",
      startScreenX: sx,
      startScreenY: sy,
      startPanX: panRef.current.x,
      startPanY: panRef.current.y,
      curScreenX: sx,
      curScreenY: sy,
      additive: isAdditive,
      subtract: isSubtract,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const { sx, sy, gx, gy } = screenToGrid(e.clientX, e.clientY);
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { sx, sy });
    }

    if (activePointersRef.current.size >= 2 && pinchRef.current && worldRef.current) {
      const pts = [...activePointersRef.current.values()];
      const dist = Math.max(10, Math.hypot(pts[1].sx - pts[0].sx, pts[1].sy - pts[0].sy));
      const midX = (pts[0].sx + pts[1].sx) / 2;
      const midY = (pts[0].sy + pts[1].sy) / 2;
      const p = pinchRef.current;

      const nextZoom = Math.max(0.25, Math.min(2.5, p.startZoom * (dist / p.dist)));
      const wx = (p.midX - p.startPanX) / p.startZoom;
      const wy = (p.midY - p.startPanY) / p.startZoom;
      const nextPanX = midX - wx * nextZoom;
      const nextPanY = midY - wy * nextZoom;

      zoomRef.current = nextZoom;
      panRef.current = { x: nextPanX, y: nextPanY };
      worldRef.current.scale.set(nextZoom);
      worldRef.current.position.set(nextPanX, nextPanY);
      setZoom(nextZoom);
      return;
    }

    hoverCoordRef.current = gx >= 1 && gx <= width && gy >= 1 && gy <= height ? { x: gx, y: gy } : null;
    if (stateRef.current.placementMode) {
      drawGhostPreview();
    }

    const d = dragRef.current;
    if (d.mode === "none") return;
    d.curScreenX = sx;
    d.curScreenY = sy;

    if (d.mode === "pan") {
      const nx = d.startPanX + (d.curScreenX - d.startScreenX);
      const ny = d.startPanY + (d.curScreenY - d.startScreenY);
      panRef.current = { x: nx, y: ny };
      worldRef.current?.position.set(nx, ny);
      return;
    }

    drawOverlay();
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch { }

    if (pinchRef.current || wasPinchingRef.current) {
      if (activePointersRef.current.size < 2) {
        pinchRef.current = null;
      }
      if (activePointersRef.current.size === 0) {
        wasPinchingRef.current = false;
      }
      dragRef.current.mode = "none";
      overlayLayerRef.current?.clear();
      return;
    }

    const d = dragRef.current;
    if (d.mode === "none") return;

    const { sx, sy, gx, gy } = screenToGrid(e.clientX, e.clientY);
    const dist = Math.hypot(sx - d.startScreenX, sy - d.startScreenY);

    if (d.mode === "marquee") {
      if (dist < 6) {
        if (gx >= 1 && gx <= width && gy >= 1 && gy <= height) {
          if (!stateRef.current.touchMode) {
            callbacksRef.current.onCursorChange(gx, gy);
          }
          const key = cellKey(gx, gy);
          if (d.subtract) {
            callbacksRef.current.onSelectKeys(
              stateRef.current.selectedKeys.filter((k) => k !== key)
            );
          } else if (d.additive) {
            const exists = stateRef.current.selectedKeys.includes(key);
            const hasOccupied = stateRef.current.cells.some((c) => c.x === gx && c.y === gy);
            if (exists || hasOccupied) {
              const next = exists
                ? stateRef.current.selectedKeys.filter((k) => k !== key)
                : [...stateRef.current.selectedKeys, key];
              callbacksRef.current.onSelectKeys(next);
            }
          } else {
            callbacksRef.current.onSelectKeys([key]);
          }
        } else if (!d.additive && !d.subtract) {
          callbacksRef.current.onSelectKeys([]);
        }
      } else {
        const z = zoomRef.current;
        const x1 = (Math.min(d.startScreenX, sx) - panRef.current.x) / z;
        const y1 = (Math.min(d.startScreenY, sy) - panRef.current.y) / z;
        const x2 = (Math.max(d.startScreenX, sx) - panRef.current.x) / z;
        const y2 = (Math.max(d.startScreenY, sy) - panRef.current.y) / z;

        const hits: string[] = [];
        for (const c of stateRef.current.cells) {
          const cx1 = (c.x - 1) * STEP;
          const cy1 = (c.y - 1) * STEP;
          const cx2 = cx1 + CELL_SIZE;
          const cy2 = cy1 + CELL_SIZE;
          if (cx2 >= x1 && cx1 <= x2 && cy2 >= y1 && cy1 <= y2) {
            hits.push(cellKey(c.x, c.y));
          }
        }
        if (d.subtract) {
          const dropSet = new Set(hits);
          callbacksRef.current.onSelectKeys(
            stateRef.current.selectedKeys.filter((k) => !dropSet.has(k))
          );
        } else if (d.additive) {
          const merged = [...stateRef.current.selectedKeys];
          for (const k of hits) if (!merged.includes(k)) merged.push(k);
          callbacksRef.current.onSelectKeys(merged);
        } else {
          callbacksRef.current.onSelectKeys(hits);
        }
      }
    } else if (d.mode === "move") {
      const z = zoomRef.current;
      const dx = Math.round((sx - d.startScreenX) / (STEP * z));
      const dy = Math.round((sy - d.startScreenY) / (STEP * z));
      if (dx !== 0 || dy !== 0) {
        callbacksRef.current.onMoveSelected(dx, dy);
      }
    }

    dragRef.current.mode = "none";
    overlayLayerRef.current?.clear();
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const host = hostRef.current;
    const world = worldRef.current;
    if (!host || !world) return;
    const rect = host.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    const oldZoom = zoomRef.current;
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    const nextZoom = Math.max(0.25, Math.min(2.5, oldZoom * factor));

    const wx = (mx - panRef.current.x) / oldZoom;
    const wy = (my - panRef.current.y) / oldZoom;
    const nextPanX = mx - wx * nextZoom;
    const nextPanY = my - wy * nextZoom;

    zoomRef.current = nextZoom;
    panRef.current = { x: nextPanX, y: nextPanY };
    world.scale.set(nextZoom);
    world.position.set(nextPanX, nextPanY);
    setZoom(nextZoom);
  };

  const selectedCellCount = cells.filter((c) => selectedKeys.includes(cellKey(c.x, c.y))).length;

  const applyMatricksStep = (
    nextBlocks: number,
    nextGroups: number,
    nextWings: number,
    targetStep: number
  ) => {
    const basePoolKeys =
      matricksBaseKeys && matricksBaseKeys.length > 0
        ? matricksBaseKeys
        : selectedKeys.length >= 2
          ? selectedKeys
          : cells.map((c) => cellKey(c.x, c.y));
    if (basePoolKeys.length === 0) return;
    if (!matricksBaseKeys) setMatricksBaseKeys(basePoolKeys);

    const byKey = new Map(cells.map((c) => [cellKey(c.x, c.y), c]));
    const baseCells = basePoolKeys.map((k) => byKey.get(k)).filter((c): c is GridCell => Boolean(c));
    const slices = computeMatricksSlices(baseCells, nextBlocks, nextGroups, nextWings);
    if (slices.length === 0) return;

    const clamped = ((targetStep % slices.length) + slices.length) % slices.length;
    setMStep(clamped);
    onSelectKeys(slices[clamped].map((c) => cellKey(c.x, c.y)));
  };

  const baseCountForMatricks =
    matricksBaseKeys && matricksBaseKeys.length > 0
      ? matricksBaseKeys.length
      : selectedKeys.length >= 2
        ? selectedKeys.length
        : cells.length;
  const currentMatricksSlices = (() => {
    const basePoolKeys =
      matricksBaseKeys && matricksBaseKeys.length > 0
        ? matricksBaseKeys
        : selectedKeys.length >= 2
          ? selectedKeys
          : cells.map((c) => cellKey(c.x, c.y));
    const byKey = new Map(cells.map((c) => [cellKey(c.x, c.y), c]));
    const baseCells = basePoolKeys.map((k) => byKey.get(k)).filter((c): c is GridCell => Boolean(c));
    return computeMatricksSlices(baseCells, mBlocks, mGroups, mWings);
  })();

  return (
    <div className="canvas-wrap">
      <div className="canvas-toolbar">
        {!touchMode && placementMode ? (
          <>
            <span className="pill pill-accent">
              Вставка <b>{placementMode.heads.length}</b> приб. (
              {placementMode.orientation === "horizontal" ? "горизонтально" : "вертикально"}
              {placementMode.reverse ? ", обратно" : ""})
            </span>
            <button className="btn btn-sm" onClick={onTogglePlacementOrientation}>
              Повернуть (R)
            </button>
            <button className="btn btn-sm" onClick={onTogglePlacementReverse}>
              Реверс (F)
            </button>
            <button className="btn btn-sm btn-danger" onClick={onCancelPlacement}>
              Отмена (Esc)
            </button>
            <div className="spacer" />
          </>
        ) : (
          <>
            {selectedCellCount > 0 && (
              <>
                <span className="pill">
                  <b>{selectedCellCount}</b> приб.
                </span>
                <button
                  className="btn btn-sm"
                  onClick={() => onSelectKeys([])}
                  title="Снять выделение со всех рамок"
                >
                  ✕ Снять
                </button>
              </>
            )}
            <button
              type="button"
              className={`btn btn-sm ${multiSelectMode ? "btn-auto active" : ""}`}
              onClick={() => setMultiSelectMode((v) => !v)}
              title="Режим добавления рамок: рисуйте 2, 3 и больше независимых квадратов выделения (Alt — вычесть)"
            >
              <IconBoxes /> Рамки
            </button>
            <div className="mode-switch" title="Режим выделения: Heads (головы 01,H) или Groups (авто-группы 04,G,H)">
              <button
                type="button"
                className={`mode-btn ${selectionMode === "heads" ? "active" : ""}`}
                onClick={() => onChangeSelectionMode("heads")}
              >
                Heads
              </button>
              <button
                type="button"
                className={`mode-btn ${selectionMode === "groups" ? "active" : ""}`}
                onClick={() => onChangeSelectionMode("groups")}
              >
                Groups
              </button>
            </div>
            <button
              type="button"
              className={`btn btn-sm ${multiGroupMode ? "btn-auto active" : ""}`}
              onClick={onToggleMultiGroupMode}
              title="Набирать несколько групп для FX Within Groups (без Clear между группами)"
            >
              Within{selectedGroupIds.length > 1 ? ` (${selectedGroupIds.length})` : ""}
            </button>
            {!touchMode && (
              <>
                <button
                  type="button"
                  className={`btn btn-sm btn-live ${liveEnabled ? "active" : ""}`}
                  onClick={() => onToggleLive(!liveEnabled)}
                  title="Живые уровни (Art-Net 6454 / HTTP)"
                >
                  <span className={`status-dot ${liveEnabled ? "active" : ""}`} aria-hidden="true" />
                  Live{liveEnabled && liveSource ? ` (${liveSource === "artnet" ? "Art-Net" : "HTTP"})` : ""}
                </button>
                <button
                  type="button"
                  className={`btn btn-sm btn-auto ${autoSelectEnabled ? "active" : ""}`}
                  onClick={() => onToggleAutoSelect(!autoSelectEnabled)}
                  title="MA Layout: клик по сетке сразу выделяет приборы в MagicQ"
                >
                  <IconLink /> Auto
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-rec"
                  onClick={onRecordSelectionInMagicQ}
                  disabled={(selectedCellCount === 0 && cells.length === 0) || oscRunning}
                  title="Выделить в MagicQ + GROUP + REC"
                >
                  <IconRecord /> REC
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${editToolsOpen ? "btn-accent-outline" : ""}`}
                  onClick={() => setEditToolsOpen((v) => !v)}
                  title="Размер сетки W×H, выравнивание, поворот, MA3 Grid, курсор"
                >
                  <IconEdit /> Править
                </button>
              </>
            )}
            <button
              type="button"
              className={`btn btn-sm ${matricksOpen ? "btn-accent-outline" : ""}`}
              onClick={() => setMatricksOpen((v) => !v)}
              title="MAtricks: Blocks / Groups / Wings и Prev / Next"
            >
              <IconSliders /> MAtricks
            </button>
            <button
              type="button"
              className={`btn btn-sm ${orderBarOpen || selectionOrderMode !== "selection" ? "btn-auto active" : ""}`}
              onClick={() => setOrderBarOpen((v) => !v)}
              title="2D геометрический порядок выделения и офсет-волн (Center Out/In, Snake, L→R, Odd/Even)"
            >
              <IconRoute /> Порядок
            </button>
            <div className="spacer" />
            <button type="button" className="btn btn-sm" onClick={() => onConsoleAction("locate")} title="MagicQ Locate (/LOC)">
              Locate
            </button>
            {!touchMode && (
              <button type="button" className="btn btn-sm" onClick={() => onConsoleAction("highlight")} title="MagicQ Highlight (/HGH)">
                High
              </button>
            )}
            <button type="button" className="btn btn-sm" onClick={() => onConsoleAction("clear")} title="MagicQ Clear (03H + /CLR)">
              Clear
            </button>
          </>
        )}

        <button
          type="button"
          className={`btn btn-sm btn-pan ${panTool ? "active" : ""}`}
          onClick={() => setPanTool((v) => !v)}
          title="Двигать сетку пальцем или мышью (2 пальца тоже работают)"
          aria-label="Перемещение холста"
        >
          <IconHand />
        </button>
        <button type="button" className="btn btn-sm" onClick={() => zoomBy(0.82)} title="Отдалить" aria-label="Отдалить">
          <IconMinus />
        </button>
        <button type="button" className="btn btn-sm" onClick={fitToView} title="Вписать сетку в экран">
          {Math.round(zoom * 100)}%
        </button>
        <button type="button" className="btn btn-sm" onClick={() => zoomBy(1.22)} title="Приблизить" aria-label="Приблизить">
          <IconPlus />
        </button>
      </div>

      {!touchMode && !placementMode && editToolsOpen && (
        <div className="edit-drawer-bar">
          <div className="top-group">
            <span className="inline-lbl">Сетка</span>
            <NumberStepper value={width} min={1} max={128} width={28} onChange={onChangeGridWidth} />
            <span className="muted">×</span>
            <NumberStepper value={height} min={1} max={128} width={28} onChange={onChangeGridHeight} />
            <span className="inline-lbl" title="Привязанная группа G# для вкладки">G#</span>
            <NumberStepper value={gridGroupNo} min={0} max={5000} width={32} onChange={onChangeGridGroupNo} />
          </div>
          <button
            className="btn btn-primary btn-sm"
            onClick={selectedCellCount > 0 ? onSelectInMagicQ : onSelectWholeGridInMagicQ}
            disabled={(selectedCellCount === 0 && cells.length === 0) || oscRunning}
          >
            {selectedCellCount > 0 ? `⚡ Выделить (${selectedCellCount})` : `⚡ Весь грид`}
          </button>
          <button className="btn btn-sm" onClick={() => onAlignSelected("y")} disabled={selectedCellCount < 2}>
            Строка Y
          </button>
          <button className="btn btn-sm" onClick={() => onAlignSelected("x")} disabled={selectedCellCount < 2}>
            Столбец X
          </button>
          <button className="btn btn-sm" onClick={onReverseSelected} disabled={selectedCellCount < 2}>
            ⇄ Реверс
          </button>
          <button className="btn btn-sm" onClick={onRotateSelected} disabled={selectedCellCount < 2}>
            ↻ 90°
          </button>
          <button className="btn btn-sm" onClick={onSpreadSelected} disabled={selectedCellCount < 2}>
            ⇔ Разнести
          </button>
          <button className="btn btn-sm" onClick={onTransposeSelected} disabled={cells.length < 2}>
            Transpose
          </button>
          <button className="btn btn-sm" onClick={() => onMirrorSelected("x")} disabled={cells.length < 2}>
            Mirror X
          </button>
          <button className="btn btn-sm" onClick={() => onMirrorSelected("y")} disabled={cells.length < 2}>
            Mirror Y
          </button>
          <button className="btn btn-sm" onClick={onRemoveGapsSelected} disabled={cells.length < 2}>
            No Gaps
          </button>
          <button className="btn btn-sm" onClick={() => onLinearizeSelected("xy")} disabled={cells.length < 2}>
            Lin X→Y
          </button>
          <button className="btn btn-sm" onClick={() => onLinearizeSelected("yx")} disabled={cells.length < 2}>
            Lin Y→X
          </button>
          <button className="btn btn-sm" onClick={() => onLinearizeSelected("head")} disabled={cells.length < 2}>
            Lin H#
          </button>
          <button className="btn btn-sm btn-danger" onClick={onClearSelected} disabled={selectedCellCount === 0}>
            Убрать
          </button>
          <div className="spacer" />
          <span className="inline-lbl">Cursor ({gridCursor.x},{gridCursor.y}):</span>
          <div className="mode-switch">
            <button className={`mode-btn ${cursorMode === "none" ? "active" : ""}`} onClick={() => onChangeCursorMode("none")}>
              Off
            </button>
            <button className={`mode-btn ${cursorMode === "append_x" ? "active" : ""}`} onClick={() => onChangeCursorMode("append_x")}>
              →X
            </button>
            <button className={`mode-btn ${cursorMode === "newline_y" ? "active" : ""}`} onClick={() => onChangeCursorMode("newline_y")}>
              ↵Y
            </button>
          </div>
          <div className="drawer-row-break" />
          <span className="inline-lbl">Фигуры 2D:</span>
          {SHAPE_OPTIONS.map((sh) => (
            <button
              key={sh.value}
              className="btn btn-sm"
              disabled={cells.length < 2}
              onClick={() => onArrangeShape(sh.value)}
              title={sh.title}
            >
              {sh.label}
            </button>
          ))}
        </div>
      )}

      {orderBarOpen && (() => {
        const byK = new Map(cells.map((c) => [cellKey(c.x, c.y), c]));
        const selList = selectedKeys.map((k) => byK.get(k)).filter((c): c is GridCell => Boolean(c));
        const geom = selList.length > 0 ? computeSelectionGeometry(selList) : null;
        const resolveCenterOut = (ax: "portal" | "x" | "y" | "2d"): OrderMode =>
          ax === "portal" ? "center_out_portal" : ax === "x" ? "center_out_x" : ax === "y" ? "center_out_y" : "center_out";
        const resolveCenterIn = (ax: "portal" | "x" | "y" | "2d"): OrderMode =>
          ax === "portal" ? "center_in_portal" : ax === "x" ? "center_in_x" : ax === "y" ? "center_in_y" : "edges_in";
        const centerOutMode = resolveCenterOut(centerAxis);
        const centerInMode = resolveCenterIn(centerAxis);
        const isCenterOut =
          selectionOrderMode === "center_out_portal" ||
          selectionOrderMode === "center_out" ||
          selectionOrderMode === "center_out_x" ||
          selectionOrderMode === "center_out_y";
        const isCenterIn =
          selectionOrderMode === "center_in_portal" ||
          selectionOrderMode === "edges_in" ||
          selectionOrderMode === "center_in_x" ||
          selectionOrderMode === "center_in_y";

        const pickAxis = (nextAxis: "portal" | "x" | "y" | "2d") => {
          setCenterAxis(nextAxis);
          if (isCenterOut) {
            onChangeSelectionOrderMode(resolveCenterOut(nextAxis));
          } else if (isCenterIn) {
            onChangeSelectionOrderMode(resolveCenterIn(nextAxis));
          }
        };

        const waveOrderButtons: { mode: OrderMode; label: string; title: string }[] = [
          { mode: "radial_out", label: "Круг→", title: "Круговая волна от геометрического центра (cx, cy) наружу" },
          { mode: "radial_in", label: "→Круг", title: "Круговая волна от краёв к геометрическому центру (cx, cy)" },
          { mode: "clock_cw", label: "↻ По часовой", title: "По часовой стрелке от 12 часов" },
          { mode: "clock_ccw", label: "↺ Против", title: "Против часовой стрелки от 12 часов" },
          { mode: "spiral_in", label: "Спираль→", title: "Спираль по рамке снаружи внутрь" },
          { mode: "spiral_out", label: "←Спираль", title: "Спираль от центра наружу" },
          { mode: "diag_tl_br", label: "Диаг ↘", title: "Диагональная волна сверху-слева вниз-направо" },
          { mode: "diag_tr_bl", label: "Диаг ↙", title: "Диагональная волна сверху-справа вниз-налево" },
          { mode: "diag_bl_tr", label: "Диаг ↗", title: "Диагональная волна снизу-слева вверх-направо" },
          { mode: "diag_br_tl", label: "Диаг ↖", title: "Диагональная волна снизу-справа вверх-налево" },
          { mode: "box_out", label: "Рамка→", title: "Квадратные кольца от центра к краям" },
          { mode: "box_in", label: "→Рамка", title: "Квадратные кольца от краёв к центру" },
          { mode: "diamond_out", label: "Ромб→", title: "Ромбовидная волна от центра" },
          { mode: "diamond_in", label: "→Ромб", title: "Ромбовидная волна к центру" },
          { mode: "v_wave_down", label: "V-вниз", title: "V-клин от верхней середины вниз" },
          { mode: "v_wave_up", label: "V-вверх", title: "V-клин от нижней середины вверх" },
          { mode: "checkerboard", label: "Шахматы", title: "Шахматная чётность (x+y)%2" },
          { mode: "cross_x", label: "X-крест", title: "X-волна от диагоналей" },
        ];

        const hexColor = (c?: number) => `#${(c ?? SEGMENT_COLORS[0]).toString(16).padStart(6, "0")}`;
        const segDirs: SegmentDirection[] = ["lr", "rl", "tb", "bt", "center_out", "center_in"];

        if (orderPanelTab === "segments") {
          const boundSegmentCount = segments.filter((s) => s.groupId && s.groupId > 0).length;
          const unboundSegmentCount = segments.length - boundSegmentCount;
          return (
            <div className="order-bar">
              <div className="mode-switch" title="Режим порядка: глобальные волны или конструктор сегментов">
                <button
                  className="mode-btn"
                  onClick={() => onChangeOrderPanelTab("waves")}
                >
                  Волны
                </button>
                <button
                  className="mode-btn active"
                  onClick={() => onChangeOrderPanelTab("segments")}
                >
                  Сегменты{segments.length > 0 ? ` (${segments.length})` : ""}
                </button>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={onAddSegmentFromSelection}
                disabled={selectedCellCount === 0}
                title="Создать новый сегмент из текущего выделения"
              >
                <IconPlus /> Сегмент
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onApplySegmentPreset("from_groups")}
                disabled={cells.length === 0}
                title="Создать сегменты из групп MagicQ / выборок"
              >
                <IconLayers /> Из групп
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={onRebuildSegments}
                disabled={cells.length < 2}
                title="Пересобрать сегменты заново с учётом изменений сетки или групп"
              >
                <IconRefresh /> Пересобрать
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onApplySegmentPreset("contour_lr")}
                disabled={cells.length < 2}
                title="Авто-контур по фермам/стойкам слева направо"
              >
                Контур L→R
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onApplySegmentPreset("contour_rl")}
                disabled={cells.length < 2}
                title="Авто-контур по фермам/стойкам справа налево"
              >
                Контур R→L
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onApplySegmentPreset("portal_center_out")}
                disabled={cells.length < 2}
                title="Пресет порталов: верх от центра к краям, стойки вниз"
              >
                Портал Out
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onApplySegmentPreset("portal_center_in")}
                disabled={cells.length < 2}
                title="Пресет порталов: края к центру, стойки снизу вверх"
              >
                Портал In
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onApplySegmentPreset("legs_alt")}
                disabled={cells.length < 2}
                title="Чередование стоек (вниз / вверх) + горизонтали"
              >
                Стойки ±
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={onFlipAllSegments}
                disabled={segments.length === 0}
                title="Развернуть направление всех сегментов (Flip)"
              >
                <IconFlip /> Flip
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onToggleCenterSegments()}
                disabled={segments.length === 0}
                title="Переключить Center Out / Center In для всех сегментов"
              >
                C-Out/In
              </button>
              {segments.length > 0 && (
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  onClick={onClearSegments}
                  title="Очистить список сегментов"
                >
                  Очистить
                </button>
              )}
              <div className="spacer" />
              <button
                type="button"
                className="btn btn-sm"
                onClick={onSaveOrderedSubgroup}
                disabled={segments.length === 0}
                title="Сохранить весь составной маршрут сегментов как 1 общую выборку"
              >
                <IconPlus /> В выборку
              </button>
              <button
                type="button"
                className="btn btn-sm btn-accent-outline"
                onClick={onSaveAllSegmentsAsSubgroups}
                disabled={segments.length === 0}
                title="Создать отдельную выборку справа для каждого сегмента с его направлением"
              >
                <IconPlus /> Все в выборки ({segments.length})
              </button>
              {!touchMode && (
                <>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={selectedCellCount > 0 ? onSelectInMagicQ : onSelectWholeGridInMagicQ}
                    disabled={segments.length === 0 || oscRunning}
                    title="Отправить составной маршрут сегментов в MagicQ по OSC"
                  >
                    <IconZap /> Маршрут
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-rec"
                    onClick={onRecordSelectionInMagicQ}
                    disabled={segments.length === 0 || oscRunning}
                    title="Записать весь маршрут в 1 общую группу MagicQ"
                  >
                    <IconRecord /> REC маршрут
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-rec"
                    onClick={onStartRecordAllSegments}
                    disabled={segments.length === 0 || oscRunning}
                    title="Пошагово записать каждый сегмент в отдельную группу MagicQ (1..N)"
                  >
                    <IconRecord />
                    {unboundSegmentCount > 0 && unboundSegmentCount < segments.length
                      ? ` REC все (${unboundSegmentCount})`
                      : " REC все"}
                  </button>
                  {boundSegmentCount >= 2 && (
                    <button
                      type="button"
                      className="btn btn-sm btn-accent-outline"
                      onClick={onSelectSegmentsWithinGroups}
                      disabled={oscRunning}
                      title="Выделить все привязанные G#-группы сегментов вместе для FX Within Groups"
                    >
                      Within ({boundSegmentCount} G)
                    </button>
                  )}
                </>
              )}
              {segments.length > 0 && (
                <>
                  <div className="drawer-row-break" />
                  <div className="segments-strip">
                    {segments.map((seg, idx) => {
                      const isAct = seg.id === activeSegmentId;
                      return (
                        <div
                          key={seg.id}
                          className={`segment-card ${isAct ? "active" : ""}`}
                        >
                          <button
                            type="button"
                            className="seg-select-btn"
                            onClick={(e) => onSelectSegment(seg, multiSelectMode || e.shiftKey || e.ctrlKey)}
                            title={`${seg.name} (${seg.cellKeys.length} приб.)`}
                          >
                            <span className="seg-dot" style={{ background: hexColor(seg.color) }} />
                            {seg.groupId && seg.groupId > 0 ? (
                              <span className="seg-gid-pill" title={`Привязана группа MagicQ G${seg.groupId}`}>
                                G{seg.groupId}
                              </span>
                            ) : null}
                            <span className="seg-title">
                              {idx + 1}. {seg.name} ({seg.cellKeys.length})
                            </span>
                          </button>
                          <div className="seg-dir-group">
                            {segDirs.map((dir) => (
                              <button
                                key={dir}
                                type="button"
                                className={`seg-dir-btn ${seg.direction === dir ? "active" : ""}`}
                                onClick={() => onUpdateSegmentDirection(seg.id, dir)}
                                title={getSegmentDirectionLabel(dir)}
                              >
                                {getSegmentDirectionLabel(dir)}
                              </button>
                            ))}
                          </div>
                          <div className="seg-actions">
                            <button
                              type="button"
                              className="seg-act-btn accent"
                              onClick={() => onSelectSegmentInMagicQ(seg)}
                              disabled={oscRunning}
                              title="Выделить этот сегмент в MagicQ по его направлению"
                              aria-label="Выделить сегмент в MagicQ"
                            >
                              <IconZap size={12} />
                            </button>
                            {!touchMode && (
                              <button
                                type="button"
                                className="seg-act-btn rec"
                                onClick={() => onRecordSegmentInMagicQ(seg)}
                                disabled={oscRunning}
                                title="Записать этот сегмент как группу в MagicQ (REC + запомнить G#)"
                                aria-label="Записать сегмент в MagicQ"
                              >
                                <IconRecord size={11} />
                              </button>
                            )}
                            <button
                              type="button"
                              className="seg-act-btn"
                              onClick={() => onSaveSingleSegmentAsSubgroup(seg)}
                              title="Сохранить этот сегмент в выборки справа"
                              aria-label="Сохранить сегмент в выборки"
                            >
                              <IconPlus size={12} />
                            </button>
                            <button
                              type="button"
                              className="seg-act-btn"
                              onClick={() => onFlipSegment(seg.id)}
                              title="Flip направления сегмента"
                              aria-label="Flip направления"
                            >
                              <IconFlip size={12} />
                            </button>
                            <button
                              type="button"
                              className="seg-act-btn"
                              onClick={() => onMoveSegment(seg.id, -1)}
                              disabled={idx === 0}
                              title="Выше по маршруту"
                              aria-label="Сдвинуть левее"
                            >
                              <IconChevronLeft size={11} />
                            </button>
                            <button
                              type="button"
                              className="seg-act-btn"
                              onClick={() => onMoveSegment(seg.id, 1)}
                              disabled={idx === segments.length - 1}
                              title="Ниже по маршруту"
                              aria-label="Сдвинуть правее"
                            >
                              <IconChevronRight size={11} />
                            </button>
                            <button
                              type="button"
                              className="seg-act-btn danger"
                              onClick={() => onDeleteSegment(seg.id)}
                              title="Удалить сегмент"
                              aria-label="Удалить сегмент"
                            >
                              <IconClose size={11} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          );
        }

        return (
          <div className="order-bar">
            <div className="mode-switch" title="Режим порядка: глобальные волны или конструктор сегментов">
              <button
                className="mode-btn active"
                onClick={() => onChangeOrderPanelTab("waves")}
              >
                Волны
              </button>
              <button
                className="mode-btn"
                onClick={() => onChangeOrderPanelTab("segments")}
              >
                Сегменты{segments.length > 0 ? ` (${segments.length})` : ""}
              </button>
            </div>
            <button
              className={`btn btn-sm ${selectionOrderMode === "selection" ? "btn-accent-outline" : ""}`}
              onClick={() => onChangeSelectionOrderMode("selection")}
            >
              Ручной
            </button>
            <button
              className={`btn btn-sm ${selectionOrderMode === "x_asc" ? "btn-accent-outline" : ""}`}
              onClick={() => onChangeSelectionOrderMode("x_asc")}
            >
              L→R
            </button>
            <button
              className={`btn btn-sm ${selectionOrderMode === "x_desc" ? "btn-accent-outline" : ""}`}
              onClick={() => onChangeSelectionOrderMode("x_desc")}
            >
              R→L
            </button>
            <button
              className={`btn btn-sm ${selectionOrderMode === "y_asc" ? "btn-accent-outline" : ""}`}
              onClick={() => onChangeSelectionOrderMode("y_asc")}
            >
              T→B
            </button>
            <button
              className={`btn btn-sm ${selectionOrderMode === "y_desc" ? "btn-accent-outline" : ""}`}
              onClick={() => onChangeSelectionOrderMode("y_desc")}
            >
              B→T
            </button>
            <div className="mode-switch" title="Ось расчёта для Center Out / Center In (От верха = портал от верхней середины)">
              <button className={`mode-btn ${centerAxis === "portal" ? "active" : ""}`} onClick={() => pickAxis("portal")}>
                От верха
              </button>
              <button className={`mode-btn ${centerAxis === "x" ? "active" : ""}`} onClick={() => pickAxis("x")}>
                X
              </button>
              <button className={`mode-btn ${centerAxis === "y" ? "active" : ""}`} onClick={() => pickAxis("y")}>
                Y
              </button>
              <button className={`mode-btn ${centerAxis === "2d" ? "active" : ""}`} onClick={() => pickAxis("2d")}>
                2D
              </button>
            </div>
            <button
              className={`btn btn-sm ${isCenterOut ? "btn-accent-outline" : ""}`}
              onClick={() => onChangeSelectionOrderMode(centerOutMode)}
            >
              Центр→Края
            </button>
            <button
              className={`btn btn-sm ${isCenterIn ? "btn-accent-outline" : ""}`}
              onClick={() => onChangeSelectionOrderMode(centerInMode)}
            >
              Края→Центр
            </button>
            <button
              className="btn btn-sm"
              onClick={onFlipOrderMode}
              title="Развернуть текущий порядок (Flip: Out↔In, L→R↔R→L и т.д.)"
            >
              ⇄ Flip
            </button>
            <button
              className={`btn btn-sm ${selectionOrderMode === "odd_even" ? "btn-accent-outline" : ""}`}
              onClick={() => onChangeSelectionOrderMode("odd_even")}
            >
              Чёт/Нечёт
            </button>
            <button
              className={`btn btn-sm ${selectionOrderMode === "snake_x" ? "btn-accent-outline" : ""}`}
              onClick={() => onChangeSelectionOrderMode("snake_x")}
            >
              Змейка X
            </button>
            <button
              className={`btn btn-sm ${selectionOrderMode === "snake_y" ? "btn-accent-outline" : ""}`}
              onClick={() => onChangeSelectionOrderMode("snake_y")}
            >
              Змейка Y
            </button>
            <div className="spacer" />
            {geom && (
              <span className="pill" title="Bounding box и геометрический центр выделения по реальным (x,y)">
                Центр ({geom.bounds.cx}, {geom.bounds.cy}) · {geom.bounds.width}×{geom.bounds.height}
              </span>
            )}
            <button
              type="button"
              className="btn btn-sm"
              onClick={onSaveOrderedSubgroup}
              disabled={cells.length === 0}
              title="Сохранить этот порядок как выборку/подгруппу"
            >
              <IconPlus /> В выборку
            </button>
            {!touchMode && (
              <>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={selectedCellCount > 0 ? onSelectInMagicQ : onSelectWholeGridInMagicQ}
                  disabled={(selectedCellCount === 0 && cells.length === 0) || oscRunning}
                >
                  <IconZap /> В MagicQ
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-rec"
                  onClick={onRecordSelectionInMagicQ}
                  disabled={(selectedCellCount === 0 && cells.length === 0) || oscRunning}
                >
                  <IconRecord /> REC
                </button>
              </>
            )}
            <div className="drawer-row-break" />
            <span className="inline-lbl">Фигурные волны:</span>
            {waveOrderButtons.map((wb) => (
              <button
                type="button"
                key={wb.mode}
                className={`btn btn-sm ${selectionOrderMode === wb.mode ? "btn-accent-outline" : ""}`}
                onClick={() => onChangeSelectionOrderMode(wb.mode)}
                title={wb.title}
              >
                {wb.label}
              </button>
            ))}
            <button
              type="button"
              className={`btn btn-sm ${selectionOrderMode === "random_geo" ? "btn-accent-outline" : ""}`}
              onClick={() => {
                if (selectionOrderMode === "random_geo") onRerollOrderSeed();
                else onChangeSelectionOrderMode("random_geo");
              }}
              title={
                selectionOrderMode === "random_geo"
                  ? `Перемешать порядок (Seed #${orderSeed})`
                  : "Случайный порядок (нажми ещё раз для нового seed)"
              }
            >
              Случайный{selectionOrderMode === "random_geo" ? ` #${orderSeed}` : ""}
            </button>
          </div>
        );
      })()}

      {matricksOpen && (
        <div className="matricks-bar">
          <span className="inline-lbl">MAtricks ({baseCountForMatricks} приб.):</span>
          <span className="inline-lbl">Blocks</span>
          <NumberStepper
            value={mBlocks}
            min={1}
            max={16}
            width={24}
            onChange={(v) => {
              setMBlocks(v);
              applyMatricksStep(v, mGroups, mWings, 0);
            }}
          />
          <span className="inline-lbl">Groups</span>
          <NumberStepper
            value={mGroups}
            min={1}
            max={16}
            width={24}
            onChange={(v) => {
              setMGroups(v);
              applyMatricksStep(mBlocks, v, mWings, 0);
            }}
          />
          <span className="inline-lbl">Wings</span>
          <NumberStepper
            value={mWings}
            min={1}
            max={4}
            width={24}
            onChange={(v) => {
              setMWings(v);
              applyMatricksStep(mBlocks, mGroups, v, 0);
            }}
          />
          <button
            className="btn btn-sm"
            disabled={currentMatricksSlices.length === 0}
            onClick={() => applyMatricksStep(mBlocks, mGroups, mWings, mStep - 1)}
          >
            ◀ Prev
          </button>
          <span className="pill">
            {currentMatricksSlices.length > 0 ? `${mStep + 1} / ${currentMatricksSlices.length}` : "0 / 0"}
          </span>
          <button
            className="btn btn-sm"
            disabled={currentMatricksSlices.length === 0}
            onClick={() => applyMatricksStep(mBlocks, mGroups, mWings, mStep + 1)}
          >
            Next ▶
          </button>
          <button
            className="btn btn-sm"
            onClick={() => {
              const resetKeys = matricksBaseKeys ?? [];
              setMBlocks(1);
              setMGroups(1);
              setMWings(1);
              setMStep(0);
              setMatricksBaseKeys(null);
              if (resetKeys.length > 0) onSelectKeys(resetKeys);
            }}
          >
            Сброс
          </button>
        </div>
      )}

      {!touchMode && awaitingGroupBind && (
        <div className="capture-banner">
          {awaitingGroupBind.queueIndex && awaitingGroupBind.queueTotal ? (
            <span className="capture-step-pill">
              {awaitingGroupBind.queueIndex}/{awaitingGroupBind.queueTotal}
            </span>
          ) : null}
          <span>
            REC активен для <b>{awaitingGroupBind.label}</b> ({awaitingGroupBind.headCount} гол.): выберите слот в окне <b>GROUP</b> MagicQ
          </span>
          <button type="button" className="btn btn-primary btn-sm" onClick={onCaptureRecordedGroup} disabled={oscRunning}>
            <IconTarget /> Поймать G#
          </button>
          {awaitingGroupBind.queueIndex && awaitingGroupBind.queueTotal ? (
            <button type="button" className="btn btn-sm" onClick={onSkipSegmentRecQueue} disabled={oscRunning}>
              <IconSkip /> Пропустить
            </button>
          ) : null}
          <button type="button" className="btn btn-sm" onClick={onCancelCaptureRecordedGroup} aria-label="Отменить захват">
            <IconClose size={11} />
            {awaitingGroupBind.queueIndex && awaitingGroupBind.queueTotal ? " Стоп" : ""}
          </button>
        </div>
      )}

      {matchingGroups.length > 0 && (
        <div className="matching-groups-bar">
          <span className="inline-lbl">{multiGroupMode ? "Within Groups:" : "Группы:"}</span>
          {matchingGroups.map((g) => {
            const isMultiPicked = selectedGroupIds.includes(g.id);
            return (
              <button
                key={g.id}
                className={`match-pill ${g.exact ? "exact" : ""} ${isMultiPicked ? "multi-picked" : ""}`}
                onClick={() => onPickMatchingGroup(g.id, g.name)}
                title={
                  multiGroupMode
                    ? `Добавить/убрать G${g.id} в набор Within Groups`
                    : g.exact
                      ? `Точное совпадение! Клик — выделить группу G${g.id} в MagicQ`
                      : `Содержит выбранные приборы. Клик — выделить G${g.id} в MagicQ`
                }
              >
                G{g.id} {g.name} ({g.count})
              </button>
            );
          })}
        </div>
      )}
      <div
        ref={hostRef}
        className={`pixi-host ${placementMode ? "placing" : ""} ${panTool ? "pan-tool" : ""}`}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => {
          hoverCoordRef.current = null;
          drawGhostPreview();
        }}
        onDragOver={(e) => {
          const dragHeads = dragPayloadRef.current;
          if (!dragHeads || dragHeads.length === 0) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
          const { gx, gy } = screenToGrid(e.clientX, e.clientY);
          hoverCoordRef.current = gx >= 1 && gy >= 1 ? { x: gx, y: gy } : null;
          drawGhostPreview({
            heads: dragHeads,
            orientation: e.shiftKey ? "vertical" : "horizontal",
            reverse: false,
          });
        }}
        onDragLeave={() => {
          hoverCoordRef.current = null;
          drawGhostPreview();
        }}
        onDrop={(e) => {
          const dragHeads = dragPayloadRef.current;
          if (!dragHeads || dragHeads.length === 0) return;
          e.preventDefault();
          const { gx, gy } = screenToGrid(e.clientX, e.clientY);
          hoverCoordRef.current = null;
          drawGhostPreview();
          dragPayloadRef.current = null;
          if (gx >= 1 && gy >= 1) {
            onDropExternalHeads(dragHeads, gx, gy, e.shiftKey ? "vertical" : "horizontal");
          }
        }}
        onWheel={handleWheel}
      />
    </div>
  );
};
