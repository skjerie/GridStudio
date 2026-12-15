import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  clearOscLogs,
  ConsoleTestResult,
  exportGridCsv,
  exportSubgroupCsvs,
  fetchLanInfo,
  fetchLiveActiveOutputs,
  fetchLiveGroups,
  fetchLivePalettes,
  fetchLivePlan,
  fetchOccupiedGroups,
  fetchOscLogs,
  fetchPatchCsv,
  fetchPatchHttp,
  importGridCsv,
  includePaletteOsc,
  LanInfoResponse,
  loadProjectJson,
  loadSession,
  openFileDialog,
  pickFolderDialog,
  saveProjectJson,
  saveSession,
  selectHeadsOsc,
  selectMagicQGroupOsc,
  selectMagicQGroupsOsc,
  sendConsoleActionOsc,
  sendOscBatch,
  setDimmerOsc,
  stopOscBatch,
  syncProjectPatch,
  testConsoleConnection,
} from "./api";
import { GridCanvas, MatchingGroupBadge } from "./components/GridCanvas";
import { PatchPanel, headIdentity } from "./components/PatchPanel";
import { SubgroupsPanel } from "./components/SubgroupsPanel";
import { CustomSelect, NumberStepper, ToggleSwitch } from "./components/UiControls";
import {
  IconClose,
  IconDesktop,
  IconDownload,
  IconMaximize,
  IconPanelLeft,
  IconPanelRight,
  IconRefresh,
  IconSettings,
  IconTablet,
} from "./components/Icons";
import {
  GridCell,
  GridProject,
  GridTab,
  OccupiedGroup,
  OrderMode,
  OscLogEntry,
  PaletteEntry,
  PaletteKind,
  PatchHead,
  PlacementMode,
  SegmentDef,
  SegmentDirection,
  SegmentPresetKind,
  SubgroupDef,
  cellKey,
} from "./types";
import { getModelKey } from "./utils/fixtureColors";
import {
  computeGeometricOrder,
  computeGroupedGeometricOrders,
  flipOrderMode,
  getOrderModeLabel,
  GroupBucketInput,
} from "./utils/geometryOrder";
import { arrangeCellsInShape, SHAPE_OPTIONS, ShapeKind } from "./utils/shapeLayouts";
import {
  buildSegmentPreset,
  buildSubgroupFromSegment,
  computeCompositeSegmentOrder,
  defaultDirectionForCells,
  flipSegmentDirection,
  getSegmentOrderedCells,
  remapSegmentsForCells,
  SEGMENT_COLORS,
  toggleSegmentCenterMode,
  upsertSubgroupsFromSegments,
} from "./utils/segmentOrder";
import { orderCells } from "./utils/subgroupOrder";

function makeGridId(): string {
  return "grid-" + Math.random().toString(36).slice(2, 9);
}

function stripCsvExt(name: string): string {
  return name.replace(/\.csv$/i, "").trim() || "Grid";
}

function ensureCsvExt(name: string): string {
  const clean = name.trim() || "grid1";
  return /\.csv$/i.test(clean) ? clean : `${clean}.csv`;
}

function normalizeProject(raw: GridProject): GridProject {
  let grids = Array.isArray(raw.grids) && raw.grids.length > 0 ? raw.grids : null;
  if (!grids) {
    const csvName = ensureCsvExt(raw.csvFileName || "grid1.csv");
    grids = [
      {
        id: raw.activeGridId || "grid-1",
        name: stripCsvExt(csvName),
        width: Math.max(1, raw.width || 12),
        height: Math.max(1, raw.height || 10),
        csvFileName: csvName,
        cells: dedupeAndMergeCells(
          [],
          raw.cells || [],
          Math.max(1, raw.width || 12),
          Math.max(1, raw.height || 10)
        ),
        subgroups: raw.subgroups || [],
      },
    ];
  } else {
    grids = grids.map((g, idx) => {
      const w = Math.max(1, g.width || 12);
      const h = Math.max(1, g.height || 10);
      const csvName = ensureCsvExt(g.csvFileName || g.name || `grid${idx + 1}.csv`);
      return {
        id: g.id || makeGridId(),
        name: g.name?.trim() || stripCsvExt(csvName),
        width: w,
        height: h,
        csvFileName: csvName,
        cells: dedupeAndMergeCells([], g.cells || [], w, h),
        subgroups: g.subgroups || [],
        groupNo: g.groupNo,
        segments: Array.isArray(g.segments) ? g.segments : [],
      };
    });
  }

  const active = grids.find((g) => g.id === raw.activeGridId) ?? grids[0];
  const cleanPatch = (raw.patch || []).filter(
    (h) => (h.name || "").trim().toLowerCase() !== "vdim"
  );
  return {
    ...raw,
    patch: cleanPatch,
    grids,
    activeGridId: active.id,
    width: active.width,
    height: active.height,
    csvFileName: active.csvFileName,
    cells: active.cells,
    subgroups: active.subgroups,
  };
}

const DEFAULT_GRID: GridTab = {
  id: "grid-1",
  name: "Grid 1",
  width: 12,
  height: 10,
  csvFileName: "grid1.csv",
  cells: [],
  subgroups: [],
  segments: [],
};

const DEFAULT_PROJECT: GridProject = {
  version: 1,
  width: DEFAULT_GRID.width,
  height: DEFAULT_GRID.height,
  magicQUrl: "http://127.0.0.1:8080",
  showDir: "",
  csvFileName: DEFAULT_GRID.csvFileName,
  showFilePath: "",
  patch: [],
  cells: [],
  subgroups: [],
  grids: [DEFAULT_GRID],
  activeGridId: DEFAULT_GRID.id,
  osc: {
    host: "auto",
    oscPort: 8000,
    crepPort: 6553,
    transport: "osc_rpc",
    clearCommand: "03H",
    selectHeadTemplate: "01,{head}H",
    recordGroupTemplate: "",
    cmdDelayMs: 20,
    groupDelayMs: 220,
    protectedMin: 1,
    protectedMax: 100,
    allowOverwriteOccupied: false,
  },
};

function dedupeAndMergeCells(
  existingCells: GridCell[],
  incomingCells: GridCell[],
  width: number,
  height: number
): GridCell[] {
  const incomingIds = new Set<string>();
  const incomingCoords = new Set<string>();
  for (const inc of incomingCells) {
    if (inc.dmx) incomingIds.add(`dmx:${inc.dmx}`);
    incomingIds.add(`hd:${inc.headNo}`);
    incomingCoords.add(cellKey(inc.x, inc.y));
  }

  const kept = existingCells.filter((c) => {
    if (c.dmx && incomingIds.has(`dmx:${c.dmx}`)) return false;
    if (incomingIds.has(`hd:${c.headNo}`)) return false;
    if (incomingCoords.has(cellKey(c.x, c.y))) return false;
    return true;
  });

  const seenIds = new Set<string>();
  const seenCoords = new Set<string>();
  const validIncoming: GridCell[] = [];
  for (const inc of incomingCells) {
    if (inc.x < 1 || inc.x > width || inc.y < 1 || inc.y > height) continue;
    const idKey = inc.dmx ? `dmx:${inc.dmx}` : `hd:${inc.headNo}`;
    const coord = cellKey(inc.x, inc.y);
    if (seenIds.has(idKey) || seenIds.has(`hd:${inc.headNo}`) || seenCoords.has(coord)) continue;
    seenIds.add(idKey);
    seenIds.add(`hd:${inc.headNo}`);
    seenCoords.add(coord);
    validIncoming.push(inc);
  }

  return [...kept, ...validIncoming];
}

export const App: React.FC = () => {
  const [project, setProject] = useState<GridProject>(DEFAULT_PROJECT);
  const [projectPath, setProjectPath] = useState("");
  const [patchCsvPath, setPatchCsvPath] = useState("");
  const [gridCsvPath, setGridCsvPath] = useState("");
  const [createBackup, setCreateBackup] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [selectedHeadKeys, setSelectedHeadKeys] = useState<string[]>([]);
  const [placementMode, setPlacementMode] = useState<PlacementMode | null>(null);
  const [activeSubgroupId, setActiveSubgroupId] = useState<string | null>(null);
  const [occupiedGroups, setOccupiedGroups] = useState<OccupiedGroup[]>([]);
  const [liveGroups, setLiveGroups] = useState<OccupiedGroup[]>([]);
  const [liveEnabled, setLiveEnabled] = useState(false);
  const [liveSource, setLiveSource] = useState("");
  const [autoSelectEnabled, setAutoSelectEnabled] = useState(false);
  const [selectionMode, setSelectionMode] = useState<"heads" | "groups">("heads");
  const [selectionOrderMode, setSelectionOrderMode] = useState<OrderMode>("selection");
  const [orderSeed, setOrderSeed] = useState(1);
  const [orderPanelTab, setOrderPanelTab] = useState<"waves" | "segments">("waves");
  const [activeSegmentId, setActiveSegmentId] = useState<string | null>(null);
  const [lastSegmentPreset, setLastSegmentPreset] = useState<SegmentPresetKind>("contour_lr");
  const [liveIntensities, setLiveIntensities] = useState<Record<number, number>>({});
  const [paletteKind, setPaletteKind] = useState<PaletteKind>("colour");
  const [livePalettes, setLivePalettes] = useState<PaletteEntry[]>([]);
  const [oscLogs, setOscLogs] = useState<OscLogEntry[]>([]);
  const lastAutoSentRef = useRef("");
  const dragPayloadRef = useRef<PatchHead[] | null>(null);
  const sessionReadyRef = useRef(false);
  const [oscRunning, setOscRunning] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [touchMode, setTouchMode] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    const qs = new URLSearchParams(window.location.search);
    if (qs.get("touch") === "1") return true;
    if (qs.get("touch") === "0") return false;
    const ua = navigator.userAgent || "";
    return (
      /iPad|iPhone|iPod|Android/i.test(ua) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
    );
  });
  const [showPatchPanel, setShowPatchPanel] = useState(true);
  const [showGroupsPanel, setShowGroupsPanel] = useState(true);
  const [qrOpen, setQrOpen] = useState(false);
  const [lanInfo, setLanInfo] = useState<LanInfoResponse | null>(null);
  const [lanError, setLanError] = useState("");
  const [qrCopied, setQrCopied] = useState(false);
  const [consoleModalOpen, setConsoleModalOpen] = useState(false);
  const [consoleIpInput, setConsoleIpInput] = useState("127.0.0.1");
  const [consoleHttpPort, setConsoleHttpPort] = useState(8080);
  const [consoleStatus, setConsoleStatus] = useState<"unknown" | "online" | "offline">("unknown");
  const [consoleTestResult, setConsoleTestResult] = useState<ConsoleTestResult | null>(null);
  const [recentConsoleIps, setRecentConsoleIps] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem("mq_recent_console_ips");
      const parsed = raw ? (JSON.parse(raw) as string[]) : [];
      const clean = parsed.filter((s) => typeof s === "string" && s.trim().length > 0);
      return clean.length > 0 ? clean : ["127.0.0.1"];
    } catch {
      return ["127.0.0.1"];
    }
  });
  const [multiGroupMode, setMultiGroupMode] = useState(false);
  const [selectedGroupIds, setSelectedGroupIds] = useState<number[]>([]);
  const [gridCursor, setGridCursor] = useState<{ x: number; y: number }>({ x: 1, y: 1 });
  const [cursorMode, setCursorMode] = useState<"none" | "append_x" | "newline_y">("append_x");
  const [awaitingGroupBind, setAwaitingGroupBind] = useState<{
    label: string;
    headCount: number;
    queueIndex?: number;
    queueTotal?: number;
  } | null>(null);
  const pendingRecRef = useRef<{
    subgroupId?: string;
    segmentId?: string;
    headNos: number[];
    dmxKeys: string[];
    label: string;
    before: Map<number, string>;
  } | null>(null);
  const segmentRecQueueRef = useRef<{ items: SegmentDef[]; index: number } | null>(null);
  const captureTimersRef = useRef<number[]>([]);
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [editingTabName, setEditingTabName] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Готов. Нажми «Загрузить из MagicQ» или открой «Импорт / Настройки».");

  const grids = project.grids && project.grids.length > 0 ? project.grids : [
    {
      id: project.activeGridId || "grid-1",
      name: stripCsvExt(project.csvFileName || "Grid 1"),
      width: project.width,
      height: project.height,
      csvFileName: project.csvFileName || "grid1.csv",
      cells: project.cells,
      subgroups: project.subgroups,
    },
  ];
  const activeGrid = grids.find((g) => g.id === project.activeGridId) ?? grids[0];
  const activeSegments = activeGrid.segments || [];

  const updateActiveGrid = (updater: (tab: GridTab, proj: GridProject) => GridTab) => {
    setProject((p) => {
      const norm = normalizeProject(p);
      const curGrids = norm.grids!;
      const curId = norm.activeGridId!;
      let nextActive: GridTab | null = null;
      const nextGrids = curGrids.map((g) => {
        if (g.id !== curId) return g;
        nextActive = updater(g, norm);
        return nextActive;
      });
      const resolved = nextActive ?? nextGrids[0];
      return {
        ...norm,
        grids: nextGrids,
        activeGridId: resolved.id,
        width: resolved.width,
        height: resolved.height,
        csvFileName: resolved.csvFileName,
        cells: resolved.cells,
        subgroups: resolved.subgroups,
      };
    });
  };

  useEffect(() => {
    let active = true;
    (async () => {
      let resolvedUrl = DEFAULT_PROJECT.magicQUrl;
      let resolvedShowDir = DEFAULT_PROJECT.showDir;
      let resolvedShowFile = DEFAULT_PROJECT.showFilePath;

      try {
        const saved = await loadSession();
        if (active && saved) {
          const norm = normalizeProject(saved);
          resolvedUrl = norm.magicQUrl || resolvedUrl;
          resolvedShowDir = norm.showDir || resolvedShowDir;
          resolvedShowFile = norm.showFilePath || resolvedShowFile;
          setProject(norm);
          setActiveSubgroupId(norm.subgroups[0]?.id ?? null);
          setStatus(`Сеанс восстановлен (${norm.grids!.length} сет., «${norm.grids![0].name}»).`);
        }
      } catch { }
      finally {
        sessionReadyRef.current = true;
      }

      try {
        const r = await fetch("/api/health");
        const data = r.ok ? await r.json() : null;
        const dir = typeof data?.defaultShowDir === "string" ? data.defaultShowDir : "";
        if (dir && active) {
          if (!resolvedShowDir) resolvedShowDir = dir;
          const joinP = (name: string) => (dir.endsWith("\\") || dir.endsWith("/") ? `${dir}${name}` : `${dir}\\${name}`);
          setProject((prev) => (prev.showDir ? prev : { ...prev, showDir: dir }));
          setProjectPath((prev) => prev || joinP("grid_studio_project.json"));
          setPatchCsvPath((prev) => prev || joinP("patch.csv"));
          setGridCsvPath((prev) => prev || joinP("grid1.csv"));
        }
      } catch { }

      try {
        const groups = await fetchLiveGroups(resolvedUrl, resolvedShowDir, resolvedShowFile);
        if (active && groups.length > 0) {
          setLiveGroups(groups);
          setOccupiedGroups(groups);
        }
      } catch { }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!sessionReadyRef.current) return;
    const t = setTimeout(() => {
      saveSession(project).catch(() => {});
    }, 650);
    return () => clearTimeout(t);
  }, [project]);

  useEffect(() => {
    const id = setInterval(async () => {
      try {
        const res = await fetchOscLogs(0);
        setOscRunning(res.running);
        if (res.logs) setOscLogs(res.logs);
      } catch { }
    }, 900);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!liveEnabled) {
      setLiveSource("");
      return;
    }
    let cancelled = false;
    let fails = 0;
    let timerId: number | undefined;

    const poll = async () => {
      if (cancelled) return;
      let nextDelay = 220;
      try {
        const res = await fetchLiveActiveOutputs(project.magicQUrl, project.showDir, project.showFilePath);
        if (cancelled) return;
        fails = 0;
        setLiveSource(res.source);
        nextDelay = res.source === "artnet" ? 45 : 220;
        const map: Record<number, number> = {};
        for (const [k, v] of Object.entries(res.intensities || {})) {
          map[Number(k)] = v;
        }
        setLiveIntensities(map);
      } catch {
        fails++;
        if (fails >= 3 && !cancelled) {
          setLiveEnabled(false);
          setStatus("Live FX остановлен: нет ответа от MagicQ Web UI (/outputs.html).");
          return;
        }
      }
      if (!cancelled) {
        timerId = window.setTimeout(poll, nextDelay);
      }
    };

    poll();
    return () => {
      cancelled = true;
      if (timerId !== undefined) clearTimeout(timerId);
    };
  }, [liveEnabled, project.magicQUrl, project.showDir, project.showFilePath]);

  const matchingGroups = useMemo<MatchingGroupBadge[]>(() => {
    const byKey = new Map(project.cells.map((c) => [cellKey(c.x, c.y), c]));
    const chosen = selectedKeys.map((k) => byKey.get(k)).filter((c): c is GridCell => Boolean(c));
    if (chosen.length === 0) return [];

    const selHeads = new Set(chosen.map((c) => c.headNo));
    const selDmx = new Set(chosen.map((c) => c.dmx).filter(Boolean));
    const dmxToHead = new Map<string, number>();
    for (const h of project.patch) {
      if (h.dmx) dmxToHead.set(h.dmx, h.headNo);
    }

    const candidates: MatchingGroupBadge[] = [];
    const seenIds = new Set<number>();

    // Local subgroups bound to G# first
    for (const sg of project.subgroups) {
      if (!sg.groupNo || sg.groupNo <= 0 || sg.headNos.length === 0) continue;
      const gSet = new Set(sg.headNos);
      const overlap = [...selHeads].filter((h) => gSet.has(h)).length;
      if (overlap === 0) continue;
      const exact = overlap === selHeads.size && gSet.size === selHeads.size;
      seenIds.add(sg.groupNo);
      candidates.push({ id: sg.groupNo, name: sg.name, count: sg.headNos.length, exact });
    }

    // Live MagicQ groups from group.html + show
    for (const lg of liveGroups) {
      if (seenIds.has(lg.id) || !lg.dmxList || lg.dmxList.length === 0) continue;
      const gHeads = new Set<number>();
      let overlap = 0;
      for (const dmx of lg.dmxList) {
        const hn = dmxToHead.get(dmx);
        if (hn !== undefined) {
          gHeads.add(hn);
          if (selHeads.has(hn)) overlap++;
        } else if (selDmx.has(dmx)) {
          overlap++;
        }
      }
      if (overlap === 0) continue;
      const total = gHeads.size > 0 ? gHeads.size : lg.dmxList.length;
      const exact =
        (gHeads.size > 0 && overlap === selHeads.size && gHeads.size === selHeads.size) ||
        (selDmx.size > 0 && overlap === selDmx.size && lg.dmxList.length === selDmx.size);
      candidates.push({ id: lg.id, name: lg.name, count: total, exact });
    }

    candidates.sort((a, b) => {
      if (a.exact !== b.exact) return a.exact ? -1 : 1;
      return a.count - b.count || a.id - b.id;
    });
    return candidates.slice(0, 8);
  }, [selectedKeys, project.cells, project.subgroups, project.patch, liveGroups]);

  const groupBucketsForOrder = useMemo<GroupBucketInput[]>(() => {
    const out: GroupBucketInput[] = [];
    const seenIds = new Set<number>();
    for (const sg of project.subgroups) {
      if (!sg.groupNo || sg.groupNo <= 0 || sg.headNos.length === 0) continue;
      seenIds.add(sg.groupNo);
      out.push({ id: sg.groupNo, name: sg.name, headNos: sg.headNos, dmxKeys: sg.dmxKeys });
    }
    for (const lg of liveGroups) {
      if (seenIds.has(lg.id) || !lg.dmxList || lg.dmxList.length === 0) continue;
      seenIds.add(lg.id);
      out.push({ id: lg.id, name: lg.name, headNos: [], dmxKeys: lg.dmxList });
    }
    return out;
  }, [project.subgroups, liveGroups]);

  const getOrderedHeadsForSelection = (chosen: GridCell[]): number[] => {
    if (selectionMode === "groups" && groupBucketsForOrder.length > 0) {
      return computeGroupedGeometricOrders(
        chosen,
        selectionOrderMode,
        groupBucketsForOrder,
        selectedKeys,
        orderSeed
      ).combined.map((s) => s.cell.headNo);
    }
    return computeGeometricOrder(chosen, selectionOrderMode, selectedKeys, orderSeed).map(
      (s) => s.cell.headNo
    );
  };

  useEffect(() => {
    if (touchMode) {
      setLiveEnabled(true);
      setAutoSelectEnabled(true);
    }
  }, [touchMode]);

  useEffect(() => {
    return () => {
      captureTimersRef.current.forEach((id) => clearTimeout(id));
    };
  }, []);

  useEffect(() => {
    if (!autoSelectEnabled || placementMode || pendingRecRef.current || segmentRecQueueRef.current) return;

    if (orderPanelTab === "segments" && activeSegments.length > 0) {
      const comp = computeCompositeSegmentOrder(project.cells, activeSegments);
      const segHeads = comp.combined.map((s) => s.cell.headNo);
      if (segHeads.length === 0) return;
      const segSig = `${activeGrid.id}:segments:${activeSegments
        .map((s) => `${s.id}:${s.direction}:${s.cellKeys.length}`)
        .join("|")}:${segHeads.join(",")}`;
      if (segSig === lastAutoSentRef.current) return;

      const timer = setTimeout(async () => {
        lastAutoSentRef.current = segSig;
        try {
          setSelectedGroupIds([]);
          const res = await selectHeadsOsc(
            project.osc,
            segHeads,
            `auto маршрут (${activeSegments.length} сегм.)`
          );
          setOscLogs(res.logs);
          setStatus(res.message);
        } catch (e: unknown) {
          setStatus(`Auto-Select ошибка: ${e instanceof Error ? e.message : String(e)}`);
        }
      }, 110);

      return () => clearTimeout(timer);
    }

    if (selectedKeys.length === 0) return;
    const byKey = new Map(project.cells.map((c) => [cellKey(c.x, c.y), c]));
    const chosen = selectedKeys.map((k) => byKey.get(k)).filter((c): c is GridCell => Boolean(c));
    if (chosen.length === 0) return;

    const headNos = getOrderedHeadsForSelection(chosen);
    const sig = `${activeGrid.id}:${selectionMode}:${selectionOrderMode}:${orderSeed}:${headNos.join(",")}`;
    if (sig === lastAutoSentRef.current) return;

    const timer = setTimeout(async () => {
      lastAutoSentRef.current = sig;
      try {
        if (selectionMode === "groups" && selectionOrderMode === "selection") {
          const exact = matchingGroups.find((m) => m.exact);
          if (exact) {
            setSelectedGroupIds([exact.id]);
            const res = await selectMagicQGroupOsc(project.osc, exact.id, exact.name);
            setOscLogs(res.logs);
            setStatus(res.message);
            return;
          }
          const cover = resolveCoverGroupsForSelection(new Set(headNos), headNos);
          if (cover.length >= 2) {
            const ids = cover.map((g) => g.id);
            setSelectedGroupIds(ids);
            const res = await selectMagicQGroupsOsc(
              project.osc,
              ids,
              cover.map((g) => g.name).join(" + ")
            );
            setOscLogs(res.logs);
            setStatus(res.message);
            return;
          }
          if (chosen.length === project.cells.length && activeGrid.groupNo && activeGrid.groupNo > 0) {
            setSelectedGroupIds([activeGrid.groupNo]);
            const res = await selectMagicQGroupOsc(project.osc, activeGrid.groupNo, activeGrid.name);
            setOscLogs(res.logs);
            setStatus(res.message);
            return;
          }
        }
        setSelectedGroupIds([]);
        const res = await selectHeadsOsc(project.osc, headNos, `auto (${headNos.length})`);
        setOscLogs(res.logs);
        setStatus(res.message);
      } catch (e: unknown) {
        setStatus(`Auto-Select ошибка: ${e instanceof Error ? e.message : String(e)}`);
      }
    }, 110);

    return () => clearTimeout(timer);
  }, [
    autoSelectEnabled,
    placementMode,
    selectedKeys,
    project.cells,
    project.osc,
    project.subgroups,
    project.patch,
    liveGroups,
    activeGrid.id,
    activeGrid.groupNo,
    activeGrid.name,
    selectionMode,
    selectionOrderMode,
    orderPanelTab,
    activeSegments,
    orderSeed,
    matchingGroups,
  ]);

  const joinPath = (dir: string, file: string) => {
    const cleanDir = dir.replace(/[\\/]+$/, "");
    const cleanFile = file.replace(/^[\\/]+/, "");
    return cleanDir ? `${cleanDir}\\${cleanFile}` : cleanFile;
  };

  const focusedGridCoord = useMemo(() => {
    if (selectedKeys.length === 1) {
      const [xs, ys] = selectedKeys[0].split(",");
      const x = Number(xs);
      const y = Number(ys);
      if (Number.isFinite(x) && Number.isFinite(y)) return { x, y };
    }
    return gridCursor;
  }, [selectedKeys, gridCursor]);

  const resolveCoverGroupsForSelection = (
    selHeads: Set<number>,
    selOrderHeads: number[]
  ): { id: number; name: string }[] => {
    if (selHeads.size < 2) return [];
    const orderIdx = new Map<number, number>();
    selOrderHeads.forEach((hn, idx) => {
      if (!orderIdx.has(hn)) orderIdx.set(hn, idx);
    });
    const dmxToHead = new Map<string, number>();
    for (const h of project.patch) {
      if (h.dmx) dmxToHead.set(h.dmx, h.headNo);
    }

    type Cand = { id: number; name: string; heads: number[]; firstPos: number };
    const candidates: Cand[] = [];
    const seenIds = new Set<number>();

    for (const sg of project.subgroups) {
      if (!sg.groupNo || sg.groupNo <= 0 || sg.headNos.length === 0) continue;
      if (sg.headNos.every((h) => selHeads.has(h)) && sg.headNos.length < selHeads.size) {
        seenIds.add(sg.groupNo);
        const firstPos = Math.min(...sg.headNos.map((h) => orderIdx.get(h) ?? 99999));
        candidates.push({ id: sg.groupNo, name: sg.name, heads: sg.headNos, firstPos });
      }
    }

    for (const lg of liveGroups) {
      if (seenIds.has(lg.id) || !lg.dmxList || lg.dmxList.length === 0) continue;
      const gHeads = lg.dmxList.map((d) => dmxToHead.get(d)).filter((h): h is number => h !== undefined);
      if (gHeads.length === 0 || gHeads.length >= selHeads.size) continue;
      if (gHeads.every((h) => selHeads.has(h))) {
        seenIds.add(lg.id);
        const firstPos = Math.min(...gHeads.map((h) => orderIdx.get(h) ?? 99999));
        candidates.push({ id: lg.id, name: lg.name, heads: gHeads, firstPos });
      }
    }

    candidates.sort((a, b) => b.heads.length - a.heads.length || a.firstPos - b.firstPos || a.id - b.id);

    const chosen: Cand[] = [];
    const covered = new Set<number>();
    for (const c of candidates) {
      if (c.heads.some((h) => covered.has(h))) continue;
      chosen.push(c);
      c.heads.forEach((h) => covered.add(h));
    }

    if (chosen.length >= 2 && covered.size >= Math.ceil(selHeads.size * 0.8)) {
      chosen.sort((a, b) => a.firstPos - b.firstPos || a.id - b.id);
      return chosen.map((c) => ({ id: c.id, name: c.name }));
    }
    return [];
  };

  const handleFetchHttp = async (urlOverride?: string) => {
    const targetUrl = urlOverride ?? project.magicQUrl;
    setBusy(true);
    try {
      const { heads, source } = await fetchPatchHttp(targetUrl, project.showDir, project.showFilePath);
      setProject((p) => ({ ...p, patch: heads }));
      setSelectedHeadKeys([]);
      try {
        const groups = await fetchLiveGroups(targetUrl, project.showDir, project.showFilePath);
        setLiveGroups(groups);
        setOccupiedGroups(groups);
      } catch { }
      setConsoleStatus("online");
      setStatus(`Загружено ${heads.length} приборов из MagicQ (${source}).`);
    } catch (e: unknown) {
      setConsoleStatus("offline");
      setStatus(`Ошибка загрузки HTTP: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshLiveGroups = async (urlOverride?: string) => {
    const targetUrl = urlOverride ?? project.magicQUrl;
    try {
      const groups = await fetchLiveGroups(targetUrl, project.showDir, project.showFilePath);
      setLiveGroups(groups);
      setOccupiedGroups(groups);
      setStatus(`Загружено групп пульта: ${groups.length} (group.html + шоу).`);
    } catch (e: unknown) {
      setStatus(`Ошибка загрузки групп: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handlePullLivePlan = async () => {
    setBusy(true);
    try {
      const res = await fetchLivePlan(project.magicQUrl, project.patch);
      const byHead = new Map(project.patch.map((h) => [h.headNo, h]));
      const enriched = res.cells.map((c) => {
        const hd = byHead.get(c.headNo);
        return hd
          ? {
              ...c,
              dmx: hd.dmx || c.dmx,
              modelName: getModelKey(hd.name, hd.type),
              role: hd.role,
              label: `${hd.headNo} ${hd.name}`.trim(),
            }
          : c;
      });
      const nextW = Math.max(1, res.width);
      const nextH = Math.max(1, res.height);
      const deduped = dedupeAndMergeCells([], enriched, nextW, nextH);

      if (activeGrid.cells.length === 0) {
        updateActiveGrid((tab) => ({
          ...tab,
          name: "MagicQ Plan",
          width: nextW,
          height: nextH,
          csvFileName: "plan.csv",
          cells: deduped,
        }));
      } else {
        const newTab: GridTab = {
          id: makeGridId(),
          name: "MagicQ Plan",
          width: nextW,
          height: nextH,
          csvFileName: "plan.csv",
          cells: deduped,
          subgroups: [],
        };
        setProject((p) => {
          const norm = normalizeProject(p);
          return {
            ...norm,
            grids: [...norm.grids!, newTab],
            activeGridId: newTab.id,
            width: newTab.width,
            height: newTab.height,
            csvFileName: newTab.csvFileName,
            cells: newTab.cells,
            subgroups: newTab.subgroups,
          };
        });
        setActiveSubgroupId(null);
      }

      const map: Record<number, number> = {};
      for (const [k, v] of Object.entries(res.intensities || {})) {
        map[Number(k)] = v;
      }
      setLiveIntensities(map);
      setSelectedKeys([]);
      setPlacementMode(null);
      setStatus(`Забрана живая сетка из MagicQ Plan: ${nextW}×${nextH} (${deduped.length} приб.).`);
    } catch (e: unknown) {
      setStatus(`Ошибка чтения Outputs Plan: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleLoadPatchCsv = async (pathOverride?: string) => {
    const targetPath = pathOverride ?? patchCsvPath;
    if (pathOverride) setPatchCsvPath(pathOverride);
    setBusy(true);
    try {
      const heads = await fetchPatchCsv(targetPath);
      setProject((p) => ({ ...p, patch: heads }));
      setSelectedHeadKeys([]);
      setStatus(`Загружено ${heads.length} приборов из Patch CSV.`);
    } catch (e: unknown) {
      setStatus(`Ошибка Patch CSV: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleSelectGridTab = (id: string) => {
    const target = grids.find((g) => g.id === id);
    if (!target) return;
    setProject((p) => {
      const norm = normalizeProject(p);
      const next = norm.grids!.find((g) => g.id === id) ?? norm.grids![0];
      return {
        ...norm,
        activeGridId: next.id,
        width: next.width,
        height: next.height,
        csvFileName: next.csvFileName,
        cells: next.cells,
        subgroups: next.subgroups,
      };
    });
    setSelectedKeys([]);
    setPlacementMode(null);
    setActiveSubgroupId(target.subgroups[0]?.id ?? null);
    setStatus(`Сетка: ${target.name} (${target.width}×${target.height}, ${target.cells.length} приб.).`);
  };

  const handleAddGridTab = () => {
    const nextIdx = grids.length + 1;
    let baseName = `Grid ${nextIdx}`;
    const existingNames = new Set(grids.map((g) => g.name.toLowerCase()));
    let n = nextIdx;
    while (existingNames.has(baseName.toLowerCase())) {
      n++;
      baseName = `Grid ${n}`;
    }
    const newTab: GridTab = {
      id: makeGridId(),
      name: baseName,
      width: 12,
      height: 10,
      csvFileName: ensureCsvExt(`grid${n}`),
      cells: [],
      subgroups: [],
    };
    setProject((p) => {
      const norm = normalizeProject(p);
      return {
        ...norm,
        grids: [...norm.grids!, newTab],
        activeGridId: newTab.id,
        width: newTab.width,
        height: newTab.height,
        csvFileName: newTab.csvFileName,
        cells: newTab.cells,
        subgroups: newTab.subgroups,
      };
    });
    setSelectedKeys([]);
    setPlacementMode(null);
    setActiveSubgroupId(null);
    setStatus(`Создана новая сетка: ${newTab.name} (${newTab.csvFileName}).`);
  };

  const handleDuplicateGridTab = (id: string) => {
    const src = grids.find((g) => g.id === id);
    if (!src) return;
    const copyName = `${src.name} copy`;
    const cloned: GridTab = {
      id: makeGridId(),
      name: copyName,
      width: src.width,
      height: src.height,
      csvFileName: ensureCsvExt(copyName),
      cells: src.cells.map((c) => ({ ...c })),
      subgroups: src.subgroups.map((s) => ({
        ...s,
        id: "sg-" + Math.random().toString(36).slice(2, 9),
        headNos: [...s.headNos],
        dmxKeys: [...s.dmxKeys],
      })),
    };
    setProject((p) => {
      const norm = normalizeProject(p);
      return {
        ...norm,
        grids: [...norm.grids!, cloned],
        activeGridId: cloned.id,
        width: cloned.width,
        height: cloned.height,
        csvFileName: cloned.csvFileName,
        cells: cloned.cells,
        subgroups: cloned.subgroups,
      };
    });
    setSelectedKeys([]);
    setPlacementMode(null);
    setActiveSubgroupId(cloned.subgroups[0]?.id ?? null);
    setStatus(`Сдублирована сетка: ${cloned.name} (${cloned.cells.length} приб.).`);
  };

  const handleDeleteGridTab = (id: string) => {
    if (grids.length <= 1) return;
    const idx = grids.findIndex((g) => g.id === id);
    if (idx < 0) return;
    const remaining = grids.filter((g) => g.id !== id);
    const nextActive =
      project.activeGridId === id ? remaining[Math.max(0, idx - 1)] : activeGrid;
    setProject((p) => {
      const norm = normalizeProject(p);
      const nextGrids = norm.grids!.filter((g) => g.id !== id);
      const resolved =
        norm.activeGridId === id
          ? nextGrids[Math.max(0, idx - 1)] ?? nextGrids[0]
          : nextGrids.find((g) => g.id === norm.activeGridId) ?? nextGrids[0];
      return {
        ...norm,
        grids: nextGrids,
        activeGridId: resolved.id,
        width: resolved.width,
        height: resolved.height,
        csvFileName: resolved.csvFileName,
        cells: resolved.cells,
        subgroups: resolved.subgroups,
      };
    });
    if (project.activeGridId === id) {
      setSelectedKeys([]);
      setPlacementMode(null);
      setActiveSubgroupId(nextActive.subgroups[0]?.id ?? null);
    }
    setStatus(`Сетка удалена. Активна: ${nextActive.name}.`);
  };

  const handleRenameGridTab = (id: string, rawName: string) => {
    const clean = rawName.trim();
    if (!clean) return;
    const csvName = ensureCsvExt(clean);
    setProject((p) => {
      const norm = normalizeProject(p);
      const nextGrids = norm.grids!.map((g) =>
        g.id === id ? { ...g, name: clean, csvFileName: csvName } : g
      );
      const active = nextGrids.find((g) => g.id === norm.activeGridId) ?? nextGrids[0];
      return {
        ...norm,
        grids: nextGrids,
        csvFileName: active.csvFileName,
      };
    });
  };

  const commitTabRename = () => {
    if (editingTabId) {
      handleRenameGridTab(editingTabId, editingTabName);
    }
    setEditingTabId(null);
  };

  const handleImportGridCsv = async (pathOverride?: string) => {
    const targetPath = pathOverride ?? gridCsvPath;
    if (!targetPath.trim()) {
      setStatus("Укажи файл Grid CSV для импорта.");
      return;
    }
    setBusy(true);
    try {
      const res = await importGridCsv(targetPath, project.patch);
      const nextW = Math.max(1, res.width);
      const nextH = Math.max(1, res.height);
      const deduped = dedupeAndMergeCells([], res.cells, nextW, nextH);
      const fileName = res.path.split(/[\\/]/).pop() || "grid1.csv";
      const tabName = stripCsvExt(fileName);
      setGridCsvPath(res.path);

      if (activeGrid.cells.length === 0) {
        updateActiveGrid((tab) => ({
          ...tab,
          name: tabName,
          width: nextW,
          height: nextH,
          csvFileName: fileName,
          cells: deduped,
        }));
      } else {
        const importedTab: GridTab = {
          id: makeGridId(),
          name: tabName,
          width: nextW,
          height: nextH,
          csvFileName: fileName,
          cells: deduped,
          subgroups: [],
        };
        setProject((p) => {
          const norm = normalizeProject(p);
          return {
            ...norm,
            grids: [...norm.grids!, importedTab],
            activeGridId: importedTab.id,
            width: importedTab.width,
            height: importedTab.height,
            csvFileName: importedTab.csvFileName,
            cells: importedTab.cells,
            subgroups: importedTab.subgroups,
          };
        });
        setActiveSubgroupId(null);
      }

      setSelectedKeys([]);
      setPlacementMode(null);
      setStatus(`Импортирован Grid CSV: ${fileName} (${nextW}×${nextH}, ${deduped.length} приб.).`);
    } catch (e: unknown) {
      setStatus(`Ошибка Import Grid CSV: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleBrowseAndImportGridCsv = async () => {
    try {
      const picked = await openFileDialog({
        title: "Импорт Grid CSV из MagicQ",
        filter: "MagicQ Grid CSV (*.csv)|*.csv|Все файлы (*.*)|*.*",
        initialDir: project.showDir,
      });
      if (picked) {
        await handleImportGridCsv(picked);
      }
    } catch (e: unknown) {
      setStatus(`Ошибка выбора файла: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handleBrowsePatchCsv = async () => {
    try {
      const picked = await openFileDialog({
        title: "Выбор MagicQ Patch CSV",
        filter: "MagicQ Patch CSV (*.csv)|*.csv|Все файлы (*.*)|*.*",
        initialDir: project.showDir,
      });
      if (picked) {
        await handleLoadPatchCsv(picked);
      }
    } catch (e: unknown) {
      setStatus(`Ошибка выбора файла: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handleBrowseProjectJson = async () => {
    try {
      const picked = await openFileDialog({
        title: "Открыть проект Grid Studio (JSON)",
        filter: "Grid Studio JSON (*.json)|*.json|Все файлы (*.*)|*.*",
        initialDir: project.showDir,
      });
      if (picked) {
        await handleLoadProject(picked);
      }
    } catch (e: unknown) {
      setStatus(`Ошибка выбора файла: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handleExportGridCsv = async () => {
    setBusy(true);
    try {
      const target = joinPath(project.showDir, project.csvFileName || "grid1.csv");
      const res = await exportGridCsv(target, project.width, project.height, project.cells, createBackup);
      setStatus(
        `Экспортирован Grid CSV ${res.width}×${res.height} (${res.nonEmptyCells} приб.) → ${res.path}` +
          (res.backupPath ? " (создан .bak)" : "")
      );
    } catch (e: unknown) {
      setStatus(`Ошибка экспорта Grid CSV: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleExportSubgroupsCsv = async () => {
    setBusy(true);
    try {
      const results = await exportSubgroupCsvs(
        project.showDir,
        project.width,
        project.height,
        project.cells,
        project.subgroups,
        createBackup
      );
      setStatus(`Экспортировано Group Grid CSV: ${results.length} файлов (grid<100+G>.csv).`);
    } catch (e: unknown) {
      setStatus(`Ошибка экспорта подгрупп CSV: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleExportAllGridsCsv = async () => {
    const nonEmpty = grids.filter((g) => g.cells.length > 0);
    if (nonEmpty.length === 0) {
      setStatus("Нет непустых сеток для экспорта.");
      return;
    }
    setBusy(true);
    try {
      const names: string[] = [];
      for (const tab of nonEmpty) {
        const target = joinPath(project.showDir, ensureCsvExt(tab.csvFileName || tab.name));
        const res = await exportGridCsv(target, tab.width, tab.height, tab.cells, createBackup);
        names.push(res.path.split(/[\\/]/).pop() || tab.csvFileName);
      }
      setStatus(`Экспортировано сеток CSV: ${names.length} (${names.join(", ")}).`);
    } catch (e: unknown) {
      setStatus(`Ошибка экспорта всех сеток: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleSyncPatch = async () => {
    setBusy(true);
    try {
      const { heads: latest } = await fetchPatchHttp(project.magicQUrl, project.showDir);
      const sync = await syncProjectPatch(project, latest);
      setProject(normalizeProject(sync.project));
      setStatus(
        `Патч обновлён: новых ${sync.addedCount}, пропало ${sync.missingCount}` +
          (sync.missingHeadNos.length ? ` (H: ${sync.missingHeadNos.join(", ")})` : "") +
          "."
      );
    } catch (e: unknown) {
      setStatus(`Ошибка синхронизации: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleLoadOccupiedGroups = async () => {
    setBusy(true);
    try {
      const groups = await fetchOccupiedGroups(project.showFilePath);
      setOccupiedGroups(groups);
      setStatus(`Считано ${groups.length} занятых групп из шоу.`);
    } catch (e: unknown) {
      setStatus(`Ошибка чтения .sbk: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const buildCellsForBatch = (
    heads: PatchHead[],
    startX: number,
    startY: number,
    orientation: "horizontal" | "vertical",
    reverse: boolean
  ) => {
    const ordered = reverse ? [...heads].reverse() : heads;
    const neededW = orientation === "horizontal" ? startX + ordered.length - 1 : startX;
    const neededH = orientation === "vertical" ? startY + ordered.length - 1 : startY;
    const nextW = Math.max(project.width, neededW);
    const nextH = Math.max(project.height, neededH);

    const incoming: GridCell[] = ordered.map((hd, i) => ({
      x: orientation === "horizontal" ? startX + i : startX,
      y: orientation === "vertical" ? startY + i : startY,
      headNo: hd.headNo,
      elementNo: 0,
      dmx: hd.dmx,
      label: `${hd.headNo} ${hd.name}`.trim(),
      modelName: getModelKey(hd.name, hd.type),
      role: hd.role,
      duplicateHeadNo: hd.duplicateHeadNo,
      missing: false,
    }));

    updateActiveGrid((tab) => {
      const nextW = Math.max(tab.width, neededW);
      const nextH = Math.max(tab.height, neededH);
      return {
        ...tab,
        width: nextW,
        height: nextH,
        cells: dedupeAndMergeCells(tab.cells, incoming, nextW, nextH),
      };
    });
    setSelectedKeys(incoming.map((c) => cellKey(c.x, c.y)));
    setPlacementMode(null);
    if (cursorMode === "append_x") {
      const advX = orientation === "horizontal" ? startX + ordered.length : startX + 1;
      setGridCursor({ x: advX, y: startY });
    } else if (cursorMode === "newline_y") {
      const maxY = Math.max(...incoming.map((c) => c.y));
      setGridCursor({ x: 1, y: maxY + 1 });
    }
    setStatus(
      `Установлено ${incoming.length} приб. ${orientation === "horizontal" ? "горизонтально" : "вертикально"} от (${startX}, ${startY}).`
    );
  };

  const handleStartPlacement = (
    heads: PatchHead[],
    orientation: "horizontal" | "vertical",
    reverse: boolean
  ) => {
    if (heads.length === 0) return;
    setPlacementMode({ heads, orientation, reverse });
    setStatus(
      `Режим вставки (${heads.length} приб., ${orientation === "horizontal" ? "горизонтально" : "вертикально"}): кликни ячейку на сетке.`
    );
  };

  const handleDropPlacementAt = (x: number, y: number) => {
    if (!placementMode) return;
    buildCellsForBatch(
      placementMode.heads,
      x,
      y,
      placementMode.orientation,
      placementMode.reverse
    );
  };

  const handlePlaceImmediateAtCursor = (
    heads: PatchHead[],
    orientation: "horizontal" | "vertical",
    reverse: boolean
  ) => {
    if (!focusedGridCoord) return;
    buildCellsForBatch(heads, focusedGridCoord.x, focusedGridCoord.y, orientation, reverse);
  };

  const handleMoveSelected = (dx: number, dy: number) => {
    const selSet = new Set(selectedKeys);
    updateActiveGrid((tab) => {
      const moved: GridCell[] = [];
      const nextKeys: string[] = [];
      const targetOccupied = new Set(
        tab.cells.filter((c) => !selSet.has(cellKey(c.x, c.y))).map((c) => cellKey(c.x, c.y))
      );

      for (const c of tab.cells) {
        if (!selSet.has(cellKey(c.x, c.y))) {
          moved.push(c);
          continue;
        }
        const nx = Math.max(1, Math.min(tab.width, c.x + dx));
        const ny = Math.max(1, Math.min(tab.height, c.y + dy));
        const nk = cellKey(nx, ny);
        if (targetOccupied.has(nk)) {
          moved.push(c);
          nextKeys.push(cellKey(c.x, c.y));
        } else {
          targetOccupied.add(nk);
          moved.push({ ...c, x: nx, y: ny });
          nextKeys.push(nk);
        }
      }
      setSelectedKeys(nextKeys);
      return {
        ...tab,
        cells: moved,
        segments: remapSegmentsForCells(tab.segments || [], tab.cells, moved),
      };
    });
  };

  const handleAlignSelected = (axis: "x" | "y") => {
    const selSet = new Set(selectedKeys);
    updateActiveGrid((tab) => {
      const chosen = tab.cells.filter((c) => selSet.has(cellKey(c.x, c.y)));
      if (chosen.length < 2) return tab;
      const anchor = axis === "y" ? chosen[0].y : chosen[0].x;
      const occupied = new Set(
        tab.cells.filter((c) => !selSet.has(cellKey(c.x, c.y))).map((c) => cellKey(c.x, c.y))
      );
      const others = tab.cells.filter((c) => !selSet.has(cellKey(c.x, c.y)));
      const aligned = chosen.map((c) => {
        const nx = axis === "x" ? anchor : c.x;
        const ny = axis === "y" ? anchor : c.y;
        if (occupied.has(cellKey(nx, ny))) return c;
        occupied.add(cellKey(nx, ny));
        return { ...c, x: nx, y: ny };
      });
      const nextCells = [...others, ...aligned];
      setSelectedKeys(aligned.map((c) => cellKey(c.x, c.y)));
      return {
        ...tab,
        cells: nextCells,
        segments: remapSegmentsForCells(tab.segments || [], tab.cells, nextCells),
      };
    });
  };

  const handleClearSelected = () => {
    const selSet = new Set(selectedKeys);
    updateActiveGrid((tab) => {
      const nextCells = tab.cells.filter((c) => !selSet.has(cellKey(c.x, c.y)));
      return {
        ...tab,
        cells: nextCells,
        segments: remapSegmentsForCells(tab.segments || [], tab.cells, nextCells),
      };
    });
    setSelectedKeys([]);
  };

  const handleReverseSelected = () => {
    const selSet = new Set(selectedKeys);
    const chosen = project.cells.filter((c) => selSet.has(cellKey(c.x, c.y)));
    if (chosen.length < 2) return;

    const minX = Math.min(...chosen.map((c) => c.x));
    const maxX = Math.max(...chosen.map((c) => c.x));
    const minY = Math.min(...chosen.map((c) => c.y));
    const maxY = Math.max(...chosen.map((c) => c.y));
    const horizontalDominant = maxX - minX >= maxY - minY;

    const sorted = [...chosen].sort((a, b) =>
      horizontalDominant ? a.x - b.x || a.y - b.y : a.y - b.y || a.x - b.x
    );
    const coords = sorted.map((c) => ({ x: c.x, y: c.y }));
    const reversedPayloads = [...sorted].reverse();

    const updated = reversedPayloads.map((c, idx) => ({
      ...c,
      x: coords[idx].x,
      y: coords[idx].y,
    }));

    updateActiveGrid((tab) => ({
      ...tab,
      cells: [...tab.cells.filter((c) => !selSet.has(cellKey(c.x, c.y))), ...updated],
    }));
    setSelectedKeys(updated.map((c) => cellKey(c.x, c.y)));
    setStatus(
      `Перевёрнуты ${updated.length} приб.: H${updated[0].headNo} → … → H${updated[updated.length - 1].headNo}.`
    );
  };

  const handleRotateSelected = () => {
    const selSet = new Set(selectedKeys);
    const chosen = project.cells.filter((c) => selSet.has(cellKey(c.x, c.y)));
    if (chosen.length < 2) return;

    const minX = Math.min(...chosen.map((c) => c.x));
    const maxX = Math.max(...chosen.map((c) => c.x));
    const minY = Math.min(...chosen.map((c) => c.y));
    const maxY = Math.max(...chosen.map((c) => c.y));
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;

    let rotated = chosen.map((c) => ({
      ...c,
      x: Math.round(cx - (c.y - cy)),
      y: Math.round(cy + (c.x - cx)),
    }));
    const rMinX = Math.min(...rotated.map((c) => c.x));
    const rMinY = Math.min(...rotated.map((c) => c.y));
    const shiftX = rMinX < 1 ? 1 - rMinX : 0;
    const shiftY = rMinY < 1 ? 1 - rMinY : 0;
    if (shiftX !== 0 || shiftY !== 0) {
      rotated = rotated.map((c) => ({ ...c, x: c.x + shiftX, y: c.y + shiftY }));
    }

    const others = project.cells.filter((c) => !selSet.has(cellKey(c.x, c.y)));
    const occupied = new Set(others.map((c) => cellKey(c.x, c.y)));
    for (const r of rotated) {
      if (occupied.has(cellKey(r.x, r.y))) {
        setStatus("Поворот отменён: клетки заняты другими приборами.");
        return;
      }
      occupied.add(cellKey(r.x, r.y));
    }

    const nextW = Math.max(project.width, ...rotated.map((c) => c.x));
    const nextH = Math.max(project.height, ...rotated.map((c) => c.y));
    updateActiveGrid((tab) => {
      const nextCells = [...others, ...rotated];
      return {
        ...tab,
        width: Math.max(tab.width, nextW),
        height: Math.max(tab.height, nextH),
        cells: nextCells,
        segments: remapSegmentsForCells(tab.segments || [], tab.cells, nextCells),
      };
    });
    setSelectedKeys(rotated.map((c) => cellKey(c.x, c.y)));
    setStatus(`Повёрнуто ${rotated.length} приб. на 90°.`);
  };

  const handleSpreadSelected = () => {
    const selSet = new Set(selectedKeys);
    const chosen = project.cells.filter((c) => selSet.has(cellKey(c.x, c.y)));
    if (chosen.length < 2) return;

    const minX = Math.min(...chosen.map((c) => c.x));
    const maxX = Math.max(...chosen.map((c) => c.x));
    const minY = Math.min(...chosen.map((c) => c.y));
    const maxY = Math.max(...chosen.map((c) => c.y));
    const horizontal = maxX - minX >= maxY - minY;

    const sorted = [...chosen].sort((a, b) =>
      horizontal ? a.x - b.x || a.y - b.y : a.y - b.y || a.x - b.x
    );
    const stepNow = horizontal
      ? (sorted[sorted.length - 1].x - sorted[0].x) / Math.max(1, sorted.length - 1)
      : (sorted[sorted.length - 1].y - sorted[0].y) / Math.max(1, sorted.length - 1);
    const nextStep = Math.max(2, Math.round(stepNow) + 1);

    const spread = sorted.map((c, idx) => ({
      ...c,
      x: horizontal ? minX + idx * nextStep : c.x,
      y: horizontal ? c.y : minY + idx * nextStep,
    }));

    const others = project.cells.filter((c) => !selSet.has(cellKey(c.x, c.y)));
    const occupied = new Set(others.map((c) => cellKey(c.x, c.y)));
    for (const s of spread) {
      if (occupied.has(cellKey(s.x, s.y))) {
        setStatus("Распределение отменено: на пути стоят другие приборы.");
        return;
      }
      occupied.add(cellKey(s.x, s.y));
    }

    const nextW = Math.max(project.width, ...spread.map((c) => c.x));
    const nextH = Math.max(project.height, ...spread.map((c) => c.y));
    updateActiveGrid((tab) => {
      const nextCells = [...others, ...spread];
      return {
        ...tab,
        width: Math.max(tab.width, nextW),
        height: Math.max(tab.height, nextH),
        cells: nextCells,
        segments: remapSegmentsForCells(tab.segments || [], tab.cells, nextCells),
      };
    });
    setSelectedKeys(spread.map((c) => cellKey(c.x, c.y)));
    setStatus(`Приборы разнесены с шагом ${nextStep} кл. (${spread.length} шт.).`);
  };

  const getTargetCellsForTransform = () => {
    const selSet = new Set(selectedKeys);
    const chosen = project.cells.filter((c) => selSet.has(cellKey(c.x, c.y)));
    return chosen.length >= 2 ? chosen : project.cells;
  };

  const applyTransformedCells = (nextTarget: GridCell[], prevTarget: GridCell[], statusMsg: string) => {
    const prevSet = new Set(prevTarget.map((c) => cellKey(c.x, c.y)));
    const others = project.cells.filter((c) => !prevSet.has(cellKey(c.x, c.y)));
    const occupied = new Set(others.map((c) => cellKey(c.x, c.y)));
    for (const c of nextTarget) {
      if (occupied.has(cellKey(c.x, c.y))) {
        setStatus("Трансформация отменена: клетки заняты другими приборами.");
        return;
      }
      occupied.add(cellKey(c.x, c.y));
    }
    const nextW = Math.max(project.width, ...nextTarget.map((c) => c.x));
    const nextH = Math.max(project.height, ...nextTarget.map((c) => c.y));
    updateActiveGrid((tab) => {
      const nextCells = [...others, ...nextTarget];
      return {
        ...tab,
        width: Math.max(tab.width, nextW),
        height: Math.max(tab.height, nextH),
        cells: nextCells,
        segments: remapSegmentsForCells(tab.segments || [], tab.cells, nextCells),
      };
    });
    if (selectedKeys.length >= 2) {
      setSelectedKeys(nextTarget.map((c) => cellKey(c.x, c.y)));
    }
    setStatus(statusMsg);
  };

  const handleTransposeSelected = () => {
    const chosen = getTargetCellsForTransform();
    if (chosen.length < 2) return;
    const minX = Math.min(...chosen.map((c) => c.x));
    const minY = Math.min(...chosen.map((c) => c.y));
    const next = chosen.map((c) => ({
      ...c,
      x: minX + (c.y - minY),
      y: minY + (c.x - minX),
    }));
    applyTransformedCells(next, chosen, `Transpose X↔Y (${next.length} приб.).`);
  };

  const handleMirrorSelected = (axis: "x" | "y") => {
    const chosen = getTargetCellsForTransform();
    if (chosen.length < 2) return;
    const minX = Math.min(...chosen.map((c) => c.x));
    const maxX = Math.max(...chosen.map((c) => c.x));
    const minY = Math.min(...chosen.map((c) => c.y));
    const maxY = Math.max(...chosen.map((c) => c.y));
    const next = chosen.map((c) => ({
      ...c,
      x: axis === "x" ? minX + maxX - c.x : c.x,
      y: axis === "y" ? minY + maxY - c.y : c.y,
    }));
    applyTransformedCells(next, chosen, `Отражение ${axis.toUpperCase()} (${next.length} приб.).`);
  };

  const handleRemoveGapsSelected = () => {
    const chosen = getTargetCellsForTransform();
    if (chosen.length < 2) return;
    const xs = [...new Set(chosen.map((c) => c.x))].sort((a, b) => a - b);
    const ys = [...new Set(chosen.map((c) => c.y))].sort((a, b) => a - b);
    const xMap = new Map(xs.map((v, idx) => [v, xs[0] + idx]));
    const yMap = new Map(ys.map((v, idx) => [v, ys[0] + idx]));
    const next = chosen.map((c) => ({
      ...c,
      x: xMap.get(c.x) ?? c.x,
      y: yMap.get(c.y) ?? c.y,
    }));
    applyTransformedCells(next, chosen, `Пустоты сжаты (${next.length} приб.).`);
  };

  const handleLinearizeSelected = (mode: "xy" | "yx" | "head") => {
    const chosen = getTargetCellsForTransform();
    if (chosen.length < 2) return;
    const minX = Math.min(...chosen.map((c) => c.x));
    const minY = Math.min(...chosen.map((c) => c.y));
    const sorted = [...chosen].sort((a, b) => {
      if (mode === "head") return a.headNo - b.headNo;
      if (mode === "yx") return a.x - b.x || a.y - b.y || a.headNo - b.headNo;
      return a.y - b.y || a.x - b.x || a.headNo - b.headNo;
    });
    const next = sorted.map((c, idx) => ({
      ...c,
      x: minX + idx,
      y: minY,
    }));
    applyTransformedCells(next, chosen, `Linearize (${mode.toUpperCase()}, ${next.length} приб.).`);
  };

  const handleArrangeShape = (shape: ShapeKind) => {
    const chosen = getTargetCellsForTransform();
    if (chosen.length < 2) return;
    const minX = Math.min(...chosen.map((c) => c.x));
    const minY = Math.min(...chosen.map((c) => c.y));
    const next = arrangeCellsInShape(chosen, shape, minX, minY);
    const label = SHAPE_OPTIONS.find((o) => o.value === shape)?.label ?? shape;
    applyTransformedCells(next, chosen, `Форма «${label}» (${next.length} приб.).`);
  };

  const handleSelectHeadsInMagicQ = async (headNos: number[], label: string) => {
    if (headNos.length === 0) return;
    setBusy(true);
    try {
      const res = await selectHeadsOsc(project.osc, headNos, label);
      setOscLogs(res.logs);
      setStatus(res.message);
    } catch (e: unknown) {
      setStatus(`Ошибка выделения в MagicQ: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleSelectGridSelectionInMagicQ = () => {
    if (orderPanelTab === "segments" && activeSegments.length > 0) {
      const comp = computeCompositeSegmentOrder(project.cells, activeSegments);
      const heads = comp.combined.map((s) => s.cell.headNo);
      if (heads.length > 0) {
        handleSelectHeadsInMagicQ(heads, `маршрут (${activeSegments.length} сегм., ${heads.length})`);
        return;
      }
    }
    const byKey = new Map(project.cells.map((c) => [cellKey(c.x, c.y), c]));
    const chosen = selectedKeys.map((k) => byKey.get(k)).filter((c): c is GridCell => Boolean(c));
    if (chosen.length === 0) return;

    const headNos = getOrderedHeadsForSelection(chosen);

    if (selectionMode === "groups" && selectionOrderMode === "selection") {
      const exact = matchingGroups.find((m) => m.exact);
      if (exact) {
        setSelectedGroupIds([exact.id]);
        selectMagicQGroupOsc(project.osc, exact.id, exact.name)
          .then((res) => {
            setOscLogs(res.logs);
            setStatus(res.message);
          })
          .catch((e) => setStatus(`Ошибка G${exact.id}: ${e instanceof Error ? e.message : String(e)}`));
        return;
      }
      const cover = resolveCoverGroupsForSelection(new Set(headNos), headNos);
      if (cover.length >= 2) {
        const ids = cover.map((g) => g.id);
        setSelectedGroupIds(ids);
        selectMagicQGroupsOsc(project.osc, ids, cover.map((g) => g.name).join(" + "))
          .then((res) => {
            setOscLogs(res.logs);
            setStatus(res.message);
          })
          .catch((e) => setStatus(`Ошибка Within Groups: ${e instanceof Error ? e.message : String(e)}`));
        return;
      }
    }

    handleSelectHeadsInMagicQ(headNos, `сетка (${headNos.length} гол.)`);
  };

  const handleSelectWholeGridInMagicQ = () => {
    if (orderPanelTab === "segments" && activeSegments.length > 0) {
      const comp = computeCompositeSegmentOrder(project.cells, activeSegments);
      const heads = comp.combined.map((s) => s.cell.headNo);
      if (heads.length > 0) {
        handleSelectHeadsInMagicQ(heads, `маршрут (${activeSegments.length} сегм., ${heads.length})`);
        return;
      }
    }
    if (selectionMode === "groups" && activeGrid.groupNo && activeGrid.groupNo > 0) {
      selectMagicQGroupOsc(project.osc, activeGrid.groupNo, activeGrid.name)
        .then((res) => {
          setOscLogs(res.logs);
          setStatus(res.message);
        })
        .catch((e) => setStatus(`Ошибка G${activeGrid.groupNo}: ${e instanceof Error ? e.message : String(e)}`));
      return;
    }
    const ordered = orderCells(project.cells, "x_asc");
    if (ordered.length === 0) return;
    handleSelectHeadsInMagicQ(
      ordered.map((c) => c.headNo),
      `${activeGrid.name} (${ordered.length} гол.)`
    );
  };

  const handleCaptureRecordedGroup = async (silent = false) => {
    const pending = pendingRecRef.current;
    if (!pending) return;
    try {
      const latest = await fetchLiveGroups(project.magicQUrl, project.showDir);
      setLiveGroups(latest);
      setOccupiedGroups(latest);

      const changed = latest.filter((g) => {
        const sig = `${g.name}|${g.count}|${(g.dmxList || []).join(",")}`;
        return pending.before.get(g.id) !== sig;
      });

      const dmxSet = new Set(pending.dmxKeys.filter(Boolean));
      changed.sort((a, b) => {
        const aExactCount = a.count === pending.headNos.length ? 1 : 0;
        const bExactCount = b.count === pending.headNos.length ? 1 : 0;
        if (aExactCount !== bExactCount) return bExactCount - aExactCount;
        const aOverlap = (a.dmxList || []).filter((d) => dmxSet.has(d)).length;
        const bOverlap = (b.dmxList || []).filter((d) => dmxSet.has(d)).length;
        return bOverlap - aOverlap || b.id - a.id;
      });

      const matched = changed[0];
      if (!matched) {
        if (!silent) {
          setStatus("Новая/изменённая группа в MagicQ пока не найдена — ткни слот в GROUP и нажми «Поймать G#».");
        }
        return;
      }

      captureTimersRef.current.forEach((id) => clearTimeout(id));
      captureTimersRef.current = [];
      pendingRecRef.current = null;
      setAwaitingGroupBind(null);

      updateActiveGrid((tab) => {
        const nextSegments = pending.segmentId
          ? (tab.segments || []).map((s) =>
              s.id === pending.segmentId ? { ...s, groupId: matched.id } : s
            )
          : tab.segments;

        let nextSubgroups: SubgroupDef[];
        if (pending.subgroupId) {
          nextSubgroups = tab.subgroups.map((s) =>
            s.id === pending.subgroupId
              ? { ...s, groupNo: matched.id, name: matched.name || s.name }
              : s
          );
        } else {
          const pendingLabelLower = pending.label.trim().toLowerCase();
          const existing = tab.subgroups.find(
            (s) =>
              s.groupNo === matched.id ||
              (Boolean(pending.segmentId) && s.name.trim().toLowerCase() === pendingLabelLower)
          );
          if (existing) {
            nextSubgroups = tab.subgroups.map((s) =>
              s.id === existing.id
                ? {
                    ...s,
                    groupNo: matched.id,
                    name: matched.name || pending.label || s.name,
                    headNos: pending.headNos,
                    dmxKeys: pending.dmxKeys,
                    orderMode: "selection",
                  }
                : s
            );
          } else {
            const newSub: SubgroupDef = {
              id: Math.random().toString(36).slice(2, 10),
              name: matched.name || pending.label || `G${matched.id}`,
              groupNo: matched.id,
              orderMode: "selection",
              headNos: pending.headNos,
              dmxKeys: pending.dmxKeys,
              enabled: true,
            };
            nextSubgroups = [...tab.subgroups, newSub];
          }
        }

        return {
          ...tab,
          segments: nextSegments,
          subgroups: nextSubgroups,
        };
      });

      const queue = segmentRecQueueRef.current;
      if (queue && queue.index + 1 < queue.items.length) {
        queue.index += 1;
        setStatus(
          `Запомнена G${matched.id} для «${pending.label}» — следующий (${queue.index + 1}/${queue.items.length}): ${queue.items[queue.index].name}...`
        );
        const nextTimer = window.setTimeout(() => {
          void runQueuedSegmentRecord(latest);
        }, 350);
        captureTimersRef.current.push(nextTimer);
      } else if (queue) {
        segmentRecQueueRef.current = null;
        setStatus(
          `Записаны все сегменты (${queue.items.length}/${queue.items.length}) — можно жать Within (G)!`
        );
      } else {
        setStatus(`Запомнена группа G${matched.id} (${matched.name}) — готова для Groups / Within Groups!`);
      }
    } catch (e: unknown) {
      if (!silent) {
        setStatus(`Ошибка захвата группы: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  };

  const handleToggleWithinGroup = async (
    groupId: number,
    name: string,
    dmxList?: string[],
    headNosOverride?: number[]
  ) => {
    const nextIds = multiGroupMode
      ? selectedGroupIds.includes(groupId)
        ? selectedGroupIds.filter((id) => id !== groupId)
        : [...selectedGroupIds, groupId]
      : [groupId];

    setSelectedGroupIds(nextIds);

    const dmxUnion = new Set<string>();
    const headUnion = new Set<number>();
    for (const id of nextIds) {
      const lg = liveGroups.find((g) => g.id === id);
      lg?.dmxList?.forEach((d) => dmxUnion.add(d));
      const sg = project.subgroups.find((s) => s.groupNo === id);
      sg?.headNos.forEach((h) => headUnion.add(h));
      sg?.dmxKeys.forEach((d) => d && dmxUnion.add(d));
    }
    if (nextIds.includes(groupId)) {
      dmxList?.forEach((d) => dmxUnion.add(d));
      headNosOverride?.forEach((h) => headUnion.add(h));
    }

    const gridHits = project.cells
      .filter((c) => (c.dmx && dmxUnion.has(c.dmx)) || headUnion.has(c.headNo))
      .map((c) => cellKey(c.x, c.y));
    const headSig = project.cells
      .filter((c) => gridHits.includes(cellKey(c.x, c.y)))
      .map((c) => c.headNo)
      .join(",");
    lastAutoSentRef.current = `${activeGrid.id}:${selectionMode}:${headSig}`;
    setSelectedKeys(gridHits);

    if (nextIds.length === 0) {
      await handleConsoleAction("clear");
      return;
    }

    try {
      const res =
        nextIds.length === 1
          ? await selectMagicQGroupOsc(project.osc, nextIds[0], name)
          : await selectMagicQGroupsOsc(project.osc, nextIds, `${nextIds.length} гр.`);
      setOscLogs(res.logs);
      setStatus(res.message);
    } catch (e: unknown) {
      setStatus(`Ошибка G${groupId}: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handlePickMatchingGroup = async (groupId: number, name: string) => {
    const lg = liveGroups.find((g) => g.id === groupId);
    const sg = project.subgroups.find((s) => s.groupNo === groupId);
    await handleToggleWithinGroup(groupId, name, lg?.dmxList, sg?.headNos);
  };

  const handleRecordHeadsInMagicQ = async (
    headNos: number[],
    label: string,
    subgroupId?: string,
    options?: {
      segmentId?: string;
      baselineOverride?: OccupiedGroup[];
      queueIndex?: number;
      queueTotal?: number;
    }
  ) => {
    if (headNos.length === 0) return;
    setBusy(true);
    captureTimersRef.current.forEach((id) => clearTimeout(id));
    captureTimersRef.current = [];
    try {
      let baseline = options?.baselineOverride ?? liveGroups;
      if (baseline.length === 0) {
        try {
          baseline = await fetchLiveGroups(project.magicQUrl, project.showDir);
          setLiveGroups(baseline);
          setOccupiedGroups(baseline);
        } catch { }
      }
      const dmxByHead = new Map<number, string>();
      for (const c of project.cells) if (c.dmx) dmxByHead.set(c.headNo, c.dmx);
      for (const h of project.patch) if (h.dmx && !dmxByHead.has(h.headNo)) dmxByHead.set(h.headNo, h.dmx);

      pendingRecRef.current = {
        subgroupId,
        segmentId: options?.segmentId,
        headNos: [...headNos],
        dmxKeys: headNos.map((h) => dmxByHead.get(h) || ""),
        label,
        before: new Map(
          baseline.map((g) => [g.id, `${g.name}|${g.count}|${(g.dmxList || []).join(",")}`])
        ),
      };
      setAwaitingGroupBind({
        label,
        headCount: headNos.length,
        queueIndex: options?.queueIndex,
        queueTotal: options?.queueTotal,
      });

      const res = await sendConsoleActionOsc(project.osc, "record_group", headNos, label);
      setOscLogs(res.logs);
      const stepPrefix =
        options?.queueIndex && options?.queueTotal
          ? `[${options.queueIndex}/${options.queueTotal}] `
          : "";
      setStatus(`${stepPrefix}${res.message} — ткни слот в GROUP и нажми «Поймать G#».`);

      captureTimersRef.current.push(
        window.setTimeout(() => handleCaptureRecordedGroup(true), 1600),
        window.setTimeout(() => handleCaptureRecordedGroup(true), 3200),
        window.setTimeout(() => handleCaptureRecordedGroup(true), 5200),
        window.setTimeout(() => handleCaptureRecordedGroup(true), 8000)
      );
    } catch (e: unknown) {
      pendingRecRef.current = null;
      segmentRecQueueRef.current = null;
      setAwaitingGroupBind(null);
      setStatus(`Ошибка записи группы: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleRecordSelectionInMagicQ = () => {
    if (orderPanelTab === "segments" && activeSegments.length > 0) {
      const comp = computeCompositeSegmentOrder(project.cells, activeSegments);
      const heads = comp.combined.map((s) => s.cell.headNo);
      if (heads.length > 0) {
        handleRecordHeadsInMagicQ(heads, `Маршрут (${activeSegments.length} сегм., ${heads.length})`);
        return;
      }
    }
    const byKey = new Map(project.cells.map((c) => [cellKey(c.x, c.y), c]));
    const chosen = selectedKeys.map((k) => byKey.get(k)).filter((c): c is GridCell => Boolean(c));
    const headNos =
      chosen.length > 0
        ? getOrderedHeadsForSelection(chosen)
        : orderCells(project.cells, selectionOrderMode === "selection" ? "x_asc" : selectionOrderMode).map((c) => c.headNo);
    if (headNos.length === 0) return;
    handleRecordHeadsInMagicQ(
      headNos,
      chosen.length > 0 ? `${getOrderModeLabel(selectionOrderMode)} (${headNos.length})` : activeGrid.name
    );
  };

  const handleSaveOrderedSubgroup = () => {
    if (orderPanelTab === "segments" && activeSegments.length > 0) {
      const comp = computeCompositeSegmentOrder(project.cells, activeSegments);
      const ordered = comp.combined.map((s) => s.cell);
      if (ordered.length === 0) return;
      const label = `Маршрут (${activeSegments.length} сегм., ${ordered.length})`;
      const nextNo = project.subgroups.length + 1;
      const item: SubgroupDef = {
        id: Math.random().toString(36).slice(2, 10),
        name: label,
        groupNo: 0,
        orderMode: "selection",
        headNos: ordered.map((c) => c.headNo),
        dmxKeys: ordered.map((c) => c.dmx),
        enabled: true,
      };
      updateActiveGrid((tab) => ({ ...tab, subgroups: [...tab.subgroups, item] }));
      setActiveSubgroupId(item.id);
      setStatus(`Сохранён составной маршрут #${nextNo}: ${label}.`);
      return;
    }
    const byKey = new Map(project.cells.map((c) => [cellKey(c.x, c.y), c]));
    const chosen = selectedKeys.map((k) => byKey.get(k)).filter((c): c is GridCell => Boolean(c));
    const source = chosen.length > 0 ? chosen : project.cells;
    if (source.length === 0) return;
    const orderedHeads =
      chosen.length > 0
        ? getOrderedHeadsForSelection(chosen)
        : orderCells(source, selectionOrderMode, selectedKeys).map((c) => c.headNo);
    const byHead = new Map(source.map((c) => [c.headNo, c]));
    const ordered = orderedHeads.map((h) => byHead.get(h)).filter((c): c is GridCell => Boolean(c));
    const label = `${getOrderModeLabel(selectionOrderMode)} (${ordered.length})`;
    const nextNo = project.subgroups.length + 1;
    const item: SubgroupDef = {
      id: Math.random().toString(36).slice(2, 10),
      name: label,
      groupNo: 0,
      orderMode: selectionOrderMode,
      headNos: ordered.map((c) => c.headNo),
      dmxKeys: ordered.map((c) => c.dmx),
      enabled: true,
    };
    updateActiveGrid((tab) => ({ ...tab, subgroups: [...tab.subgroups, item] }));
    setActiveSubgroupId(item.id);
    setStatus(`Сохранена геометрическая выборка #${nextNo}: ${label}.`);
  };

  const handleAddSegmentFromSelection = () => {
    const byKey = new Map(project.cells.map((c) => [cellKey(c.x, c.y), c]));
    const chosen = selectedKeys.map((k) => byKey.get(k)).filter((c): c is GridCell => Boolean(c));
    if (chosen.length === 0) {
      setStatus("Выделите приборы на сетке, чтобы добавить сегмент.");
      return;
    }
    const segIdx = activeSegments.length + 1;
    const newSeg: SegmentDef = {
      id: `seg-${Math.random().toString(36).slice(2, 8)}`,
      name: `Сегмент ${segIdx}`,
      cellKeys: chosen.map((c) => cellKey(c.x, c.y)),
      direction: defaultDirectionForCells(chosen),
      color: SEGMENT_COLORS[(segIdx - 1) % SEGMENT_COLORS.length],
    };
    updateActiveGrid((tab) => ({
      ...tab,
      segments: [...(tab.segments || []), newSeg],
    }));
    setOrderPanelTab("segments");
    setActiveSegmentId(newSeg.id);
    setStatus(`Добавлен ${newSeg.name} (${chosen.length} приб.).`);
  };

  const handleApplySegmentPreset = async (preset: SegmentPresetKind) => {
    const byKey = new Map(project.cells.map((c) => [cellKey(c.x, c.y), c]));
    const chosen = selectedKeys.map((k) => byKey.get(k)).filter((c): c is GridCell => Boolean(c));
    const source = chosen.length >= 2 ? chosen : project.cells;
    if (source.length === 0) return;

    setLastSegmentPreset(preset);

    let bucketsForPreset = groupBucketsForOrder;
    if (preset === "from_groups" && liveGroups.length === 0) {
      try {
        const fetched = await fetchLiveGroups(project.magicQUrl, project.showDir);
        setLiveGroups(fetched);
        setOccupiedGroups(fetched);
        const seenIds = new Set<number>();
        const freshBuckets: GroupBucketInput[] = [];
        for (const s of project.subgroups) {
          if (s.groupNo > 0 && !seenIds.has(s.groupNo)) {
            seenIds.add(s.groupNo);
            freshBuckets.push({ id: s.groupNo, name: s.name, headNos: s.headNos, dmxKeys: s.dmxKeys });
          }
        }
        for (const lg of fetched) {
          if (!seenIds.has(lg.id) && lg.dmxList && lg.dmxList.length > 0) {
            seenIds.add(lg.id);
            freshBuckets.push({ id: lg.id, name: lg.name, headNos: [], dmxKeys: lg.dmxList });
          }
        }
        if (freshBuckets.length > 0) bucketsForPreset = freshBuckets;
      } catch { }
    }

    const built = buildSegmentPreset(source, preset, bucketsForPreset);
    updateActiveGrid((tab) => ({ ...tab, segments: built }));
    setOrderPanelTab("segments");
    setActiveSegmentId(built[0]?.id ?? null);
    setStatus(`Сегментный пресет: ${built.length} сегм., ${source.length} приб.`);
  };

  const handleRebuildSegments = () => {
    handleApplySegmentPreset(lastSegmentPreset);
  };

  const handleUpdateSegmentDirection = (id: string, direction: SegmentDirection) => {
    updateActiveGrid((tab) => ({
      ...tab,
      segments: (tab.segments || []).map((s) => (s.id === id ? { ...s, direction } : s)),
    }));
  };

  const handleFlipSegment = (id: string) => {
    updateActiveGrid((tab) => ({
      ...tab,
      segments: (tab.segments || []).map((s) =>
        s.id === id ? { ...s, direction: flipSegmentDirection(s.direction) } : s
      ),
    }));
  };

  const handleFlipAllSegments = () => {
    updateActiveGrid((tab) => ({
      ...tab,
      segments: (tab.segments || []).map((s) => ({
        ...s,
        direction: flipSegmentDirection(s.direction),
      })),
    }));
    setStatus("Направление всех сегментов перевёрнуто.");
  };

  const handleToggleCenterSegments = (id?: string) => {
    updateActiveGrid((tab) => ({
      ...tab,
      segments: (tab.segments || []).map((s) =>
        !id || s.id === id
          ? { ...s, direction: toggleSegmentCenterMode(s.direction) }
          : s
      ),
    }));
  };

  const handleMoveSegment = (id: string, delta: -1 | 1) => {
    updateActiveGrid((tab) => {
      const list = [...(tab.segments || [])];
      const idx = list.findIndex((s) => s.id === id);
      if (idx < 0) return tab;
      const target = idx + delta;
      if (target < 0 || target >= list.length) return tab;
      const [item] = list.splice(idx, 1);
      list.splice(target, 0, item);
      return { ...tab, segments: list };
    });
  };

  const handleDeleteSegment = (id: string) => {
    updateActiveGrid((tab) => ({
      ...tab,
      segments: (tab.segments || []).filter((s) => s.id !== id),
    }));
    if (activeSegmentId === id) setActiveSegmentId(null);
  };

  const handleClearSegments = () => {
    updateActiveGrid((tab) => ({ ...tab, segments: [] }));
    setActiveSegmentId(null);
    setStatus("Сегменты очищены.");
  };

  const handleSelectSegment = (seg: SegmentDef, additive = false) => {
    setActiveSegmentId(seg.id);
    if (additive) {
      setSelectedKeys((prev) => {
        const merged = [...prev];
        for (const k of seg.cellKeys) {
          if (!merged.includes(k)) merged.push(k);
        }
        return merged;
      });
    } else {
      setSelectedKeys(seg.cellKeys);
    }
  };

  const runQueuedSegmentRecord = async (baselineOverride?: OccupiedGroup[]) => {
    const queue = segmentRecQueueRef.current;
    if (!queue) return;
    while (queue.index < queue.items.length) {
      const seg = queue.items[queue.index];
      const ordered = getSegmentOrderedCells(project.cells, seg);
      if (ordered.length > 0) {
        const heads = ordered.map((c) => c.headNo);
        const keys = ordered.map((c) => cellKey(c.x, c.y));
        lastAutoSentRef.current = `${activeGrid.id}:segments:${activeSegments
          .map((s) => `${s.id}:${s.direction}:${s.cellKeys.length}`)
          .join("|")}:${heads.join(",")}`;
        setActiveSegmentId(seg.id);
        setSelectedKeys(keys);
        await handleRecordHeadsInMagicQ(heads, seg.name, undefined, {
          segmentId: seg.id,
          baselineOverride,
          queueIndex: queue.index + 1,
          queueTotal: queue.items.length,
        });
        return;
      }
      queue.index += 1;
    }
    segmentRecQueueRef.current = null;
    setAwaitingGroupBind(null);
    setStatus("Пакетная запись сегментов завершена.");
  };

  const handleSelectSegmentInMagicQ = async (seg: SegmentDef) => {
    const ordered = getSegmentOrderedCells(project.cells, seg);
    if (ordered.length === 0) return;
    const heads = ordered.map((c) => c.headNo);
    lastAutoSentRef.current = `${activeGrid.id}:segments:${activeSegments
      .map((s) => `${s.id}:${s.direction}:${s.cellKeys.length}`)
      .join("|")}:${heads.join(",")}`;
    setActiveSegmentId(seg.id);
    setSelectedKeys(ordered.map((c) => cellKey(c.x, c.y)));

    if (selectionMode === "groups" && seg.groupId && seg.groupId > 0) {
      setSelectedGroupIds([seg.groupId]);
      try {
        const res = await selectMagicQGroupOsc(project.osc, seg.groupId, seg.name);
        setOscLogs(res.logs);
        setStatus(res.message);
      } catch (e: unknown) {
        setStatus(`Ошибка G${seg.groupId}: ${e instanceof Error ? e.message : String(e)}`);
      }
      return;
    }

    await handleSelectHeadsInMagicQ(heads, `${seg.name} (${heads.length} гол.)`);
  };

  const handleRecordSegmentInMagicQ = async (seg: SegmentDef) => {
    segmentRecQueueRef.current = null;
    const ordered = getSegmentOrderedCells(project.cells, seg);
    if (ordered.length === 0) return;
    const heads = ordered.map((c) => c.headNo);
    lastAutoSentRef.current = `${activeGrid.id}:segments:${activeSegments
      .map((s) => `${s.id}:${s.direction}:${s.cellKeys.length}`)
      .join("|")}:${heads.join(",")}`;
    setActiveSegmentId(seg.id);
    setSelectedKeys(ordered.map((c) => cellKey(c.x, c.y)));
    await handleRecordHeadsInMagicQ(heads, seg.name, undefined, { segmentId: seg.id });
  };

  const handleSaveSingleSegmentAsSubgroup = (seg: SegmentDef) => {
    const res = upsertSubgroupsFromSegments(project.cells, [seg], project.subgroups);
    if (res.addedCount === 0 && res.updatedCount === 0) return;
    updateActiveGrid((tab) => ({ ...tab, subgroups: res.nextSubgroups }));
    if (!touchMode) setShowGroupsPanel(true);
    const created = buildSubgroupFromSegment(project.cells, seg);
    if (created) {
      const match = res.nextSubgroups.find(
        (s) => s.name.trim().toLowerCase() === created.name.trim().toLowerCase()
      );
      if (match) setActiveSubgroupId(match.id);
    }
    setStatus(
      res.addedCount > 0
        ? `Сегмент «${seg.name}» добавлен в выборки.`
        : `Выборка «${seg.name}» обновлена по текущему направлению сегмента.`
    );
  };

  const handleSaveAllSegmentsAsSubgroups = () => {
    if (activeSegments.length === 0) return;
    const res = upsertSubgroupsFromSegments(project.cells, activeSegments, project.subgroups);
    updateActiveGrid((tab) => ({ ...tab, subgroups: res.nextSubgroups }));
    if (!touchMode) setShowGroupsPanel(true);
    setStatus(
      `Сегменты → Выборки: +${res.addedCount} новых, ${res.updatedCount} обновлено (всего сегм.: ${activeSegments.length}).`
    );
  };

  const handleStartRecordAllSegments = async () => {
    if (activeSegments.length === 0) return;
    const unbound = activeSegments.filter((s) => !(s.groupId && s.groupId > 0));
    const queueItems = unbound.length > 0 ? unbound : activeSegments;
    let freshBaseline = liveGroups;
    try {
      freshBaseline = await fetchLiveGroups(project.magicQUrl, project.showDir);
      setLiveGroups(freshBaseline);
      setOccupiedGroups(freshBaseline);
    } catch { }
    segmentRecQueueRef.current = { items: queueItems, index: 0 };
    await runQueuedSegmentRecord(freshBaseline);
  };

  const handleSkipSegmentRecQueue = () => {
    captureTimersRef.current.forEach((id) => clearTimeout(id));
    captureTimersRef.current = [];
    pendingRecRef.current = null;
    setAwaitingGroupBind(null);
    const queue = segmentRecQueueRef.current;
    if (queue && queue.index + 1 < queue.items.length) {
      queue.index += 1;
      void runQueuedSegmentRecord();
    } else {
      segmentRecQueueRef.current = null;
      setStatus("Пакетная запись сегментов завершена.");
    }
  };

  const handleSelectSegmentsWithinGroups = async () => {
    const bound = activeSegments.filter((s) => s.groupId && s.groupId > 0);
    const ids = [...new Set(bound.map((s) => s.groupId!))];
    if (ids.length < 2) {
      setStatus("Привяжите минимум 2 сегмента через ● REC, чтобы выбрать Within Groups.");
      return;
    }
    const keys = [...new Set(bound.flatMap((s) => s.cellKeys))];
    lastAutoSentRef.current = `${activeGrid.id}:segments:${activeSegments
      .map((s) => `${s.id}:${s.direction}:${s.cellKeys.length}`)
      .join("|")}:${keys.join(",")}`;
    setSelectedKeys(keys);
    setSelectedGroupIds(ids);
    try {
      const res = await selectMagicQGroupsOsc(project.osc, ids, `Сегменты (${ids.length} гр.)`);
      setOscLogs(res.logs);
      setStatus(res.message);
    } catch (e: unknown) {
      setStatus(`Ошибка Within Groups: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const resolveSubgroupOrderedKeys = (sg: SubgroupDef): string[] => {
    const byDmx = new Map<string, GridCell>();
    const byHead = new Map<number, GridCell>();
    for (const c of project.cells) {
      if (c.dmx && !byDmx.has(c.dmx)) byDmx.set(c.dmx, c);
      if (!byHead.has(c.headNo)) byHead.set(c.headNo, c);
    }
    const keys: string[] = [];
    const seen = new Set<string>();
    sg.headNos.forEach((hn, idx) => {
      const dmx = sg.dmxKeys?.[idx];
      const hit = (dmx ? byDmx.get(dmx) : undefined) ?? byHead.get(hn);
      if (!hit) return;
      const k = cellKey(hit.x, hit.y);
      if (!seen.has(k)) {
        seen.add(k);
        keys.push(k);
      }
    });
    return keys;
  };

  const handleVisualizeSubgroup = (sg: SubgroupDef) => {
    const orderedKeys = resolveSubgroupOrderedKeys(sg);
    setActiveSubgroupId(sg.id);
    setOrderPanelTab("waves");
    setSelectionOrderMode("selection");
    lastAutoSentRef.current = `${activeGrid.id}:waves:selection:${orderSeed}:${sg.headNos.join(",")}`;
    setSelectedKeys(orderedKeys);
  };

  const handleConsoleAction = async (
    action:
      | "locate"
      | "highlight"
      | "clear"
      | "update"
      | "record_palette"
      | "int_window"
      | "pos_window"
      | "col_window"
      | "beam_window",
    label?: string
  ) => {
    try {
      const res = await sendConsoleActionOsc(project.osc, action, undefined, label);
      setOscLogs(res.logs);
      setStatus(res.message);
    } catch (e: unknown) {
      setStatus(`Ошибка пульта: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handleRefreshPalettes = async (kindOverride?: PaletteKind) => {
    const targetKind = kindOverride ?? paletteKind;
    try {
      const list = await fetchLivePalettes(project.magicQUrl, targetKind);
      setLivePalettes(list);
      setStatus(`Загружено палитр (${targetKind}): ${list.length} шт.`);
    } catch (e: unknown) {
      setStatus(`Ошибка загрузки палитр: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handleClickPalette = async (pal: PaletteEntry) => {
    const kind = (pal.kind as PaletteKind) || paletteKind;
    try {
      if (kind === "intensity") {
        const numMatch = pal.name.match(/^(\d{1,3})$/);
        if (numMatch) {
          const res = await setDimmerOsc(project.osc, Number(numMatch[1]));
          setOscLogs(res.logs);
          setStatus(res.message);
          return;
        }
        await handleConsoleAction("int_window");
        return;
      }
      const res = await includePaletteOsc(project.osc, kind, pal.id, pal.name);
      setOscLogs(res.logs);
      setStatus(res.message);
    } catch (e: unknown) {
      setStatus(`Ошибка палитры: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handleSetDimmer = async (level: number) => {
    try {
      const res = await setDimmerOsc(project.osc, level);
      setOscLogs(res.logs);
      setStatus(res.message);
    } catch (e: unknown) {
      setStatus(`Ошибка диммера: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handleClickLiveGroup = async (group: OccupiedGroup) => {
    if (multiGroupMode) {
      await handleToggleWithinGroup(group.id, group.name, group.dmxList);
      return;
    }

    setSelectedGroupIds([group.id]);
    if (group.dmxList && group.dmxList.length > 0) {
      const dmxSet = new Set(group.dmxList);
      const gridHits = project.cells
        .filter((c) => c.dmx && dmxSet.has(c.dmx))
        .map((c) => cellKey(c.x, c.y));
      lastAutoSentRef.current = `${activeGrid.id}:${selectionMode}:${project.cells
        .filter((c) => gridHits.includes(cellKey(c.x, c.y)))
        .map((c) => c.headNo)
        .join(",")}`;
      setSelectedKeys(gridHits);

      const patchHits = project.patch
        .filter((h) => h.dmx && dmxSet.has(h.dmx))
        .map((h) => headIdentity(h));
      setSelectedHeadKeys(patchHits);
    }

    try {
      const res = await selectMagicQGroupOsc(project.osc, group.id, group.name);
      setOscLogs(res.logs);
      setStatus(res.message);
    } catch (e: unknown) {
      setStatus(`Ошибка выбора G${group.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handleSendOscBatch = async (dryRun: boolean) => {
    setBusy(true);
    try {
      const res = await sendOscBatch(project.osc, project.subgroups, occupiedGroups, dryRun);
      setOscLogs(res.logs);
      setStatus(res.message);
    } catch (e: unknown) {
      setStatus(`Ошибка OSC: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProject = async () => {
    setBusy(true);
    try {
      await saveSession(project);
      await saveProjectJson(projectPath, project);
      setStatus(`Сеанс и JSON сохранены: ${projectPath}`);
    } catch (e: unknown) {
      setStatus(`Ошибка сохранения: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleLoadProject = async (pathOverride?: string) => {
    const targetPath = pathOverride ?? projectPath;
    if (pathOverride) setProjectPath(pathOverride);
    setBusy(true);
    try {
      const loaded = await loadProjectJson(targetPath);
      const norm = normalizeProject(loaded);
      setProject(norm);
      setActiveSubgroupId(norm.subgroups[0]?.id ?? null);
      setSelectedKeys([]);
      setSelectedHeadKeys([]);
      setPlacementMode(null);
      setStatus(
        `Проект загружен: ${norm.grids!.length} сет., активная «${activeName(norm)}» (${norm.cells.length} приб.).`
      );
    } catch (e: unknown) {
      setStatus(`Ошибка загрузки проекта: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const activeName = (proj: GridProject) =>
    proj.grids?.find((g) => g.id === proj.activeGridId)?.name ?? "Grid 1";

  const extractConsoleHostAndPort = (urlStr: string): { host: string; port: number } => {
    try {
      const norm = /^https?:\/\//i.test(urlStr) ? urlStr : `http://${urlStr || "127.0.0.1:8080"}`;
      const u = new URL(norm);
      return {
        host: u.hostname || "127.0.0.1",
        port: u.port ? Number(u.port) || 8080 : 8080,
      };
    } catch {
      return { host: "127.0.0.1", port: 8080 };
    }
  };

  const normalizeConsoleIp = (raw: string): string => {
    let clean = raw.trim().replace(/^https?:\/\//i, "").split("/")[0].split(":")[0].trim();
    if (!clean || clean.toLowerCase() === "localhost" || clean.toLowerCase() === "auto") {
      clean = "127.0.0.1";
    }
    return clean;
  };

  const currentConsole = extractConsoleHostAndPort(project.magicQUrl);

  const openConsoleModal = () => {
    const cur = extractConsoleHostAndPort(project.magicQUrl);
    setConsoleIpInput(cur.host);
    setConsoleHttpPort(cur.port);
    setConsoleModalOpen(true);
  };

  const rememberConsoleIp = (ip: string) => {
    setRecentConsoleIps((prev) => {
      const next = ["127.0.0.1", ...prev.filter((x) => x !== "127.0.0.1" && x !== ip), ...(ip !== "127.0.0.1" ? [ip] : [])].slice(0, 5);
      try {
        localStorage.setItem("mq_recent_console_ips", JSON.stringify(next));
      } catch { }
      return next;
    });
  };

  const handleTestAndConnectConsole = async (hostOverride?: string, pullPatch = true) => {
    const cleanIp = normalizeConsoleIp(hostOverride ?? consoleIpInput);
    const port = Math.max(1, Math.min(65535, consoleHttpPort || 8080));
    const nextUrl = `http://${cleanIp}:${port}`;
    setConsoleIpInput(cleanIp);
    rememberConsoleIp(cleanIp);

    setProject((p) => ({
      ...p,
      magicQUrl: nextUrl,
      osc: {
        ...p.osc,
        host: cleanIp === "127.0.0.1" ? "auto" : cleanIp,
      },
    }));

    setBusy(true);
    try {
      const res = await testConsoleConnection({
        host: cleanIp,
        httpPort: port,
        oscPort: project.osc.oscPort,
        crepPort: project.osc.crepPort,
        transport: project.osc.transport,
      });
      setConsoleTestResult(res);
      setConsoleStatus(res.httpOk ? "online" : "offline");
      if (res.httpOk && pullPatch) {
        await handleFetchHttp(nextUrl);
      } else if (!res.httpOk) {
        setStatus(`Пульт ${cleanIp}:${port} не отвечает по HTTP: ${res.httpMessage}`);
      }
    } catch (e: unknown) {
      setConsoleStatus("offline");
      setStatus(`Ошибка проверки пульта: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const handlePickExportFolder = async () => {
    try {
      const picked = await pickFolderDialog({
        title: "Папка для экспорта Grid CSV (или USB-флешка пульта)",
        initialDir: project.showDir,
      });
      if (picked) {
        setProject((p) => ({ ...p, showDir: picked }));
        setStatus(`Папка экспорта CSV: ${picked}`);
      }
    } catch (e: unknown) {
      setStatus(`Ошибка выбора папки: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handleBrowseConsoleShowFile = async () => {
    try {
      const picked = await openFileDialog({
        title: "Копия шоу пульта (.shw / .sbk) — опционально",
        filter: "MagicQ Show (*.shw;*.sbk)|*.shw;*.sbk|Все файлы (*.*)|*.*",
        initialDir: project.showDir,
      });
      if (picked) {
        setProject((p) => ({ ...p, showFilePath: picked }));
        setStatus(`Подключён шоу-файл пульта: ${picked}`);
      }
    } catch (e: unknown) {
      setStatus(`Ошибка выбора шоу-файла: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const openQrModal = async (ip?: string) => {
    setQrOpen(true);
    setLanError("");
    setQrCopied(false);
    try {
      const info = await fetchLanInfo(ip);
      setLanInfo(info);
    } catch (e: unknown) {
      setLanError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleCopyLanUrl = async () => {
    if (!lanInfo?.lanUrl) return;
    try {
      await navigator.clipboard.writeText(lanInfo.lanUrl);
      setQrCopied(true);
      setTimeout(() => setQrCopied(false), 1800);
    } catch { }
  };

  const handlePullSessionFromPc = async () => {
    setBusy(true);
    try {
      const saved = await loadSession();
      if (saved) {
        const norm = normalizeProject(saved);
        setProject(norm);
        setActiveSubgroupId(norm.subgroups[0]?.id ?? null);
        setSelectedKeys([]);
        setSelectedHeadKeys([]);
        setStatus(`Сеанс обновлён с ПК (${norm.grids!.length} сет., «${activeName(norm)}»).`);
      } else {
        setStatus("На ПК ещё нет сохранённого сеанса.");
      }
    } catch (e: unknown) {
      setStatus(`Ошибка обновления сеанса: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const activeSubgroup = project.subgroups.find((s) => s.id === activeSubgroupId) ?? null;
  const showLeftPatch = !touchMode && showPatchPanel;
  const showRightPanel = showGroupsPanel;
  const isFullscreenGrid = !showLeftPatch && !showRightPanel;
  const workspaceLayoutClass =
    showLeftPatch && showRightPanel
      ? "workspace"
      : !showLeftPatch && showRightPanel
        ? "workspace no-left-patch"
        : showLeftPatch && !showRightPanel
          ? "workspace no-right-panel"
          : "workspace canvas-only";

  const toggleFullscreenGrid = () => {
    if (isFullscreenGrid) {
      setShowPatchPanel(true);
      setShowGroupsPanel(true);
    } else {
      setShowPatchPanel(false);
      setShowGroupsPanel(false);
    }
  };

  return (
    <div className={`app-shell ${touchMode ? "touch-mode" : ""}`}>
      <header className="topbar">
        <span className="brand">
          <span className="brand-dot" aria-hidden="true" />
          Grid Studio
        </span>

        {touchMode ? (
          <>
            <span className="live-fixed-badge" title="На iPad Live FX и Auto-Select всегда включены">
              <span className="status-dot active" aria-hidden="true" />
              Live · Auto{currentConsole.host !== "127.0.0.1" ? ` · ${currentConsole.host}` : ""}
            </span>
            <button
              type="button"
              className="btn btn-sm btn-accent-outline"
              onClick={handlePullSessionFromPc}
              disabled={busy}
              title="Подтянуть актуальные сетки и группы с ПК"
            >
              <IconRefresh /> Сеанс
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className={`console-pill ${consoleStatus}`}
              onClick={openConsoleModal}
              title="IP пульта MagicQ (HTTP :8080 + OSC/CREP) — нажми чтобы переключить с ноута на физический пульт"
            >
              <span className={`console-dot ${consoleStatus}`} />
              {currentConsole.host === "127.0.0.1" ? "Локально" : `Пульт ${currentConsole.host}`}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => handleFetchHttp()}
              disabled={busy}
              title="Загрузить патч и группы из MagicQ"
            >
              <IconRefresh /> MagicQ
            </button>
            <button
              type="button"
              className="btn btn-sm btn-accent-outline"
              onClick={handlePullLivePlan}
              disabled={busy}
              title="Забрать текущую сетку из MagicQ outputs.html?5=Plan"
            >
              <IconDownload /> Plan
            </button>
            <span className="toolbar-sep" aria-hidden="true" />
            <div className="segmented-group" role="group" aria-label="Панели рабочей области">
              <button
                type="button"
                className={`seg-btn ${showPatchPanel ? "active" : ""}`}
                onClick={() => setShowPatchPanel((v) => !v)}
                title="Показать / скрыть левую панель «Приборы»"
              >
                <IconPanelLeft /> Приборы
              </button>
              <button
                type="button"
                className={`seg-btn ${showGroupsPanel ? "active" : ""}`}
                onClick={() => setShowGroupsPanel((v) => !v)}
                title="Показать / скрыть правую панель «Группы / Палитры / Выборки»"
              >
                <IconPanelRight /> Группы
              </button>
              <button
                type="button"
                className={`seg-btn ${isFullscreenGrid ? "active-accent" : ""}`}
                onClick={toggleFullscreenGrid}
                title="Скрыть обе боковые панели и развернуть сетку на весь экран"
              >
                <IconMaximize /> Грид
              </button>
            </div>
          </>
        )}

        <div className="spacer" />

        {!touchMode && (
          <>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handleExportGridCsv}
              disabled={busy}
              title={`Export → ${joinPath(project.showDir, project.csvFileName || "grid1.csv")}`}
            >
              Export CSV
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => openQrModal()}
              title="Подключить iPad / планшет по QR"
            >
              <IconTablet /> iPad
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setSettingsOpen(true)}
              title="Импорт CSV, JSON, пути и настройки OSC"
            >
              <IconSettings /> Меню
            </button>
          </>
        )}

        {touchMode && (
          <button
            type="button"
            className={`btn btn-sm ${showGroupsPanel ? "btn-accent-outline" : "btn-primary"}`}
            onClick={() => setShowGroupsPanel((v) => !v)}
            title="Показать / скрыть правую панель (Группы / Палитры)"
          >
            {showGroupsPanel ? <><IconMaximize /> Грид</> : <><IconPanelRight /> Группы</>}
          </button>
        )}
        <button
          type="button"
          className={`btn btn-sm ${touchMode ? "btn-accent-outline" : ""}`}
          onClick={() => setTouchMode((v) => !v)}
          title="Переключить режим iPad / Touch или Desktop"
        >
          {touchMode ? <><IconDesktop /> Desktop</> : <><IconTablet /> Touch</>}
        </button>
      </header>

      <div className="grid-tabs-bar">
        {grids.map((tab) => {
          const isActive = tab.id === activeGrid.id;
          const isEditing = editingTabId === tab.id && !touchMode;
          return (
            <div
              key={tab.id}
              className={`grid-tab ${isActive ? "active" : ""}`}
              title={`${tab.csvFileName} — двойной клик для переименования`}
            >
              {isEditing ? (
                <input
                  className="grid-tab-input"
                  value={editingTabName}
                  autoFocus
                  onChange={(e) => setEditingTabName(e.target.value)}
                  onBlur={commitTabRename}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitTabRename();
                    if (e.key === "Escape") setEditingTabId(null);
                  }}
                />
              ) : (
                <button
                  type="button"
                  className="grid-tab-main"
                  onClick={() => handleSelectGridTab(tab.id)}
                  onDoubleClick={() => {
                    if (touchMode) return;
                    setEditingTabId(tab.id);
                    setEditingTabName(tab.name);
                  }}
                >
                  <span className="grid-tab-name">{tab.name}</span>
                  <span className="grid-tab-meta">
                    {tab.cells.length} · {tab.width}×{tab.height}
                  </span>
                </button>
              )}
              {!touchMode && (
                <span className="grid-tab-actions">
                  <button
                    type="button"
                    className="grid-tab-btn"
                    title="Дублировать сетку"
                    onClick={() => handleDuplicateGridTab(tab.id)}
                  >
                    ⧉
                  </button>
                  {grids.length > 1 && (
                    <button
                      type="button"
                      className="grid-tab-btn danger"
                      title="Удалить сетку"
                      onClick={() => handleDeleteGridTab(tab.id)}
                    >
                      <IconClose size={10} />
                    </button>
                  )}
                </span>
              )}
            </div>
          );
        })}
        {!touchMode && (
          <button className="grid-tab-add" onClick={handleAddGridTab}>
            + Новая сетка
          </button>
        )}
      </div>

      <main className={workspaceLayoutClass}>
        {showLeftPatch && (
          <PatchPanel
          patch={project.patch}
          cells={project.cells}
          selectedHeadKeys={selectedHeadKeys}
          onChangeSelectedHeadKeys={setSelectedHeadKeys}
          placementMode={placementMode}
          onStartPlacement={handleStartPlacement}
          onPlaceImmediateAtCursor={handlePlaceImmediateAtCursor}
          onCancelPlacement={() => setPlacementMode(null)}
          focusedGridCoord={focusedGridCoord}
          onFetchHttp={() => handleFetchHttp()}
          onOpenSettings={() => setSettingsOpen(true)}
          onSelectHeadsInMagicQ={handleSelectHeadsInMagicQ}
          onBeginDragHeads={(heads) => {
            dragPayloadRef.current = heads;
          }}
            onEndDragHeads={() => {
              dragPayloadRef.current = null;
            }}
            busy={busy}
          />
        )}

        <GridCanvas
          width={project.width}
          height={project.height}
          cells={project.cells}
          selectedKeys={selectedKeys}
          activeSubgroup={activeSubgroup}
          placementMode={placementMode}
          onSelectKeys={setSelectedKeys}
          onMoveSelected={handleMoveSelected}
          onDropPlacementAt={handleDropPlacementAt}
          onTogglePlacementOrientation={() =>
            setPlacementMode((pm) =>
              pm
                ? {
                    ...pm,
                    orientation: pm.orientation === "horizontal" ? "vertical" : "horizontal",
                  }
                : null
            )
          }
          onTogglePlacementReverse={() =>
            setPlacementMode((pm) => (pm ? { ...pm, reverse: !pm.reverse } : null))
          }
          onCancelPlacement={() => setPlacementMode(null)}
          onClearSelected={handleClearSelected}
          onAlignSelected={handleAlignSelected}
          onReverseSelected={handleReverseSelected}
          onRotateSelected={handleRotateSelected}
          onSpreadSelected={handleSpreadSelected}
          onSelectInMagicQ={handleSelectGridSelectionInMagicQ}
          onSelectWholeGridInMagicQ={handleSelectWholeGridInMagicQ}
          onRecordSelectionInMagicQ={handleRecordSelectionInMagicQ}
          onConsoleAction={handleConsoleAction}
          liveEnabled={liveEnabled}
          onToggleLive={setLiveEnabled}
          liveSource={liveSource}
          autoSelectEnabled={autoSelectEnabled}
          onToggleAutoSelect={setAutoSelectEnabled}
          selectionMode={selectionMode}
          onChangeSelectionMode={setSelectionMode}
          selectionOrderMode={selectionOrderMode}
          onChangeSelectionOrderMode={setSelectionOrderMode}
          onFlipOrderMode={() => setSelectionOrderMode((m) => flipOrderMode(m))}
          orderPanelTab={orderPanelTab}
          onChangeOrderPanelTab={setOrderPanelTab}
          segments={activeSegments}
          activeSegmentId={activeSegmentId}
          onSelectSegment={handleSelectSegment}
          onAddSegmentFromSelection={handleAddSegmentFromSelection}
          onApplySegmentPreset={handleApplySegmentPreset}
          onRebuildSegments={handleRebuildSegments}
          onUpdateSegmentDirection={handleUpdateSegmentDirection}
          onFlipSegment={handleFlipSegment}
          onFlipAllSegments={handleFlipAllSegments}
          onToggleCenterSegments={handleToggleCenterSegments}
          onMoveSegment={handleMoveSegment}
          onDeleteSegment={handleDeleteSegment}
          onClearSegments={handleClearSegments}
          onSelectSegmentInMagicQ={handleSelectSegmentInMagicQ}
          onRecordSegmentInMagicQ={handleRecordSegmentInMagicQ}
          onSaveSingleSegmentAsSubgroup={handleSaveSingleSegmentAsSubgroup}
          onSaveAllSegmentsAsSubgroups={handleSaveAllSegmentsAsSubgroups}
          onStartRecordAllSegments={handleStartRecordAllSegments}
          onSkipSegmentRecQueue={handleSkipSegmentRecQueue}
          onSelectSegmentsWithinGroups={handleSelectSegmentsWithinGroups}
          orderSeed={orderSeed}
          onRerollOrderSeed={() => setOrderSeed((s) => (s >= 99999 ? 1 : s + 1))}
          onArrangeShape={handleArrangeShape}
          onSaveOrderedSubgroup={handleSaveOrderedSubgroup}
          groupBuckets={selectionMode === "groups" ? groupBucketsForOrder : []}
          matchingGroups={selectionMode === "groups" ? matchingGroups : []}
          onPickMatchingGroup={handlePickMatchingGroup}
          onDropExternalHeads={(heads, x, y, orient) =>
            buildCellsForBatch(heads, x, y, orient, false)
          }
          dragPayloadRef={dragPayloadRef}
          liveIntensities={liveIntensities}
          oscRunning={oscRunning}
          touchMode={touchMode}
          layoutKey={`${showLeftPatch ? 1 : 0}-${showRightPanel ? 1 : 0}`}
          gridGroupNo={activeGrid.groupNo || 0}
          onChangeGridWidth={(val) => updateActiveGrid((tab) => ({ ...tab, width: val }))}
          onChangeGridHeight={(val) => updateActiveGrid((tab) => ({ ...tab, height: val }))}
          onChangeGridGroupNo={(val) => updateActiveGrid((tab) => ({ ...tab, groupNo: val }))}
          gridCursor={gridCursor}
          cursorMode={cursorMode}
          onChangeCursorMode={setCursorMode}
          onCursorChange={(x, y) => setGridCursor({ x, y })}
          onTransposeSelected={handleTransposeSelected}
          onMirrorSelected={handleMirrorSelected}
          onRemoveGapsSelected={handleRemoveGapsSelected}
          onLinearizeSelected={handleLinearizeSelected}
          multiGroupMode={multiGroupMode}
          onToggleMultiGroupMode={() => setMultiGroupMode((v) => !v)}
          selectedGroupIds={selectedGroupIds}
          awaitingGroupBind={awaitingGroupBind}
          onCaptureRecordedGroup={() => handleCaptureRecordedGroup(false)}
          onCancelCaptureRecordedGroup={() => {
            captureTimersRef.current.forEach((id) => clearTimeout(id));
            captureTimersRef.current = [];
            pendingRecRef.current = null;
            segmentRecQueueRef.current = null;
            setAwaitingGroupBind(null);
          }}
        />

        {showRightPanel && (
          <SubgroupsPanel
          touchMode={touchMode}
          multiGroupMode={multiGroupMode}
          onToggleMultiGroupMode={() => setMultiGroupMode((v) => !v)}
          selectedGroupIds={selectedGroupIds}
          onVisualizeSubgroup={handleVisualizeSubgroup}
          onClickSubgroupItem={(sg) => {
            handleVisualizeSubgroup(sg);
            if (sg.groupNo && sg.groupNo > 0) {
              handleToggleWithinGroup(sg.groupNo, sg.name, sg.dmxKeys, sg.headNos);
            } else {
              handleSelectHeadsInMagicQ(sg.headNos, sg.name);
            }
          }}
          cells={project.cells}
          selectedKeys={selectedKeys}
          subgroups={project.subgroups}
          activeSubgroupId={activeSubgroupId}
          onSelectSubgroup={setActiveSubgroupId}
          onAddSubgroups={(items) =>
            updateActiveGrid((tab) => ({ ...tab, subgroups: [...tab.subgroups, ...items] }))
          }
          onUpdateSubgroup={(id, patch) =>
            updateActiveGrid((tab) => ({
              ...tab,
              subgroups: tab.subgroups.map((s) => (s.id === id ? { ...s, ...patch } : s)),
            }))
          }
          onDeleteSubgroup={(id) =>
            updateActiveGrid((tab) => ({
              ...tab,
              subgroups: tab.subgroups.filter((s) => s.id !== id),
            }))
          }
          oscConfig={project.osc}
          onChangeOscConfig={(patch) =>
            setProject((p) => ({ ...p, osc: { ...p.osc, ...patch } }))
          }
          onSelectHeadsInMagicQ={handleSelectHeadsInMagicQ}
          onRecordHeadsInMagicQ={handleRecordHeadsInMagicQ}
          liveGroups={liveGroups}
          onRefreshLiveGroups={() => handleRefreshLiveGroups()}
          onClickLiveGroup={handleClickLiveGroup}
          onRecordGroupsWindow={handleRecordSelectionInMagicQ}
          paletteKind={paletteKind}
          onChangePaletteKind={setPaletteKind}
          livePalettes={livePalettes}
          onRefreshPalettes={handleRefreshPalettes}
          onClickPalette={handleClickPalette}
          onSetDimmer={handleSetDimmer}
          onRecordPaletteWindow={(kind) => handleConsoleAction("record_palette", kind)}
          onUpdateMagicQ={() => handleConsoleAction("update")}
          onStopOsc={() => stopOscBatch()}
          oscLogs={oscLogs}
          onClearLogs={() => {
            clearOscLogs();
            setOscLogs([]);
          }}
          oscRunning={oscRunning}
          busy={busy}
          />
        )}
      </main>

      {!touchMode && (
        <footer className="statusbar">
          <span>{status}</span>
          <span className="muted">
            На сетке: {project.cells.length} уник. приб. (идентификатор {headIdentity({ dmx: "", headNo: 1 }).replace("H#", "Head")})
          </span>
        </footer>
      )}

      {consoleModalOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Подключение к пульту MagicQ">
          <button
            type="button"
            className="modal-scrim"
            aria-label="Закрыть окно"
            onClick={() => setConsoleModalOpen(false)}
          />
          <div className="modal-card qr-modal">
            <div className="modal-head">
              <h3>Подключение к пульту MagicQ</h3>
              <button type="button" className="icon-btn" onClick={() => setConsoleModalOpen(false)} aria-label="Закрыть">
                <IconClose />
              </button>
            </div>
            <div className="modal-body qr-modal-body">
              <div className="qr-adapters">
                {recentConsoleIps.map((ip) => (
                  <button
                    key={ip}
                    className={`chip-btn ${normalizeConsoleIp(consoleIpInput) === ip ? "active" : ""}`}
                    onClick={() => handleTestAndConnectConsole(ip, true)}
                    disabled={busy}
                  >
                    {ip === "127.0.0.1" ? "Локально (127.0.0.1)" : `Пульт ${ip}`}
                  </button>
                ))}
              </div>

              <div className="modal-section">
                <label className="field-label">IP пульта и порт Web UI (HTTP + OSC синхронизируются вместе)</label>
                <div className="row">
                  <input
                    className="input flex-1"
                    value={consoleIpInput}
                    onChange={(e) => setConsoleIpInput(e.target.value)}
                    placeholder="2.0.0.10 или 192.168.1.50"
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleTestAndConnectConsole();
                    }}
                  />
                  <NumberStepper
                    value={consoleHttpPort}
                    min={1}
                    max={65535}
                    width={46}
                    onChange={setConsoleHttpPort}
                  />
                </div>
                <div className="row mt-6">
                  <CustomSelect
                    value={project.osc.transport}
                    options={[
                      { value: "osc_rpc", label: "OSC /rpc (8000)" },
                      { value: "crep_udp", label: "CREP UDP (6553)" },
                    ]}
                    onChange={(transport) =>
                      setProject((p) => ({
                        ...p,
                        osc: { ...p.osc, transport },
                      }))
                    }
                    width={175}
                  />
                  <NumberStepper
                    value={project.osc.transport === "crep_udp" ? project.osc.crepPort : project.osc.oscPort}
                    min={1025}
                    max={65535}
                    width={46}
                    onChange={(val) =>
                      setProject((p) => ({
                        ...p,
                        osc:
                          p.osc.transport === "crep_udp"
                            ? { ...p.osc, crepPort: val }
                            : { ...p.osc, oscPort: val },
                      }))
                    }
                  />
                  <button
                    className="btn btn-primary btn-sm flex-1"
                    onClick={() => handleTestAndConnectConsole()}
                    disabled={busy}
                  >
                    Подключиться и проверить
                  </button>
                </div>
              </div>

              {consoleTestResult && (
                <div className="console-checks">
                  <div className={`check-pill ${consoleTestResult.httpOk ? "ok" : "err"}`}>
                    HTTP: {consoleTestResult.httpOk ? `OK (${consoleTestResult.latencyMs} мс)` : consoleTestResult.httpMessage}
                  </div>
                  <div className="check-pill ok">
                    OSC/CREP → {consoleTestResult.oscTarget}
                  </div>
                  <div className="check-pill">
                    Art-Net: {consoleTestResult.artNetActive ? "Активен (60 FPS)" : "Нет (будет HTTP)"}
                  </div>
                </div>
              )}

              <div className="modal-section">
                <label className="field-label">Копия шоу пульта (.shw/.sbk, опционально)</label>
                <div className="row">
                  <input
                    className="input flex-1"
                    value={project.showFilePath}
                    onChange={(e) => setProject((p) => ({ ...p, showFilePath: e.target.value }))}
                    placeholder="Нужно только если на пульте >100 приб. или для Art-Net FX"
                  />
                  <button className="btn btn-sm" onClick={handleBrowseConsoleShowFile}>
                    Обзор…
                  </button>
                  {project.showFilePath && (
                    <button
                      className="btn btn-sm"
                      onClick={() => setProject((p) => ({ ...p, showFilePath: "" }))}
                      title="Убрать привязку шоу-файла"
                    >
                      ✕
                    </button>
                  )}
                </div>
              </div>

              <div className="qr-steps">
                <div>1. На пульте MagicQ: <b>Setup → View Settings → Network</b> → включи <b>Web Server (:8080)</b> и <b>Remote Control (OSC 8000 / CREP 6553)</b>.</div>
                <div>2. Ноут и пульт должны быть в одной подсети (например пульт <code>2.0.0.10</code>, ноут <code>2.0.0.2</code>). iPad по-прежнему подключается к ноуту, а ноут рулит пультом.</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {qrOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Подключение iPad">
          <button
            type="button"
            className="modal-scrim"
            aria-label="Закрыть окно"
            onClick={() => setQrOpen(false)}
          />
          <div className="modal-card qr-modal">
            <div className="modal-head">
              <h3>Подключение iPad / Планшета (без панели Safari)</h3>
              <button type="button" className="icon-btn" onClick={() => setQrOpen(false)} aria-label="Закрыть">
                <IconClose />
              </button>
            </div>
            <div className="modal-body qr-modal-body">
              <div className="qr-relay-badge">
                Схема: <b>iPad</b> → <b>Grid Studio (ПК)</b> → <b>MagicQ</b>. Планшет напрямую в пульт не ходит.
              </div>

              {lanInfo && lanInfo.adapters.length > 0 && (
                <div className="qr-adapters">
                  {lanInfo.adapters.map((a) => (
                    <button
                      key={a.ip}
                      className={`chip-btn ${lanInfo.lanIp === a.ip ? "active" : ""}`}
                      onClick={() => openQrModal(a.ip)}
                      title={a.name}
                    >
                      {a.kind}: {a.ip}
                    </button>
                  ))}
                </div>
              )}

              {lanError && <div className="warn-box">Ошибка сети: {lanError}</div>}

              {lanInfo?.qrSvg && (
                <div className="qr-center">
                  <div
                    className="qr-box"
                    dangerouslySetInnerHTML={{ __html: lanInfo.qrSvg }}
                  />
                </div>
              )}

              {lanInfo?.lanUrl && (
                <div className="row qr-url-row">
                  <input className="input flex-1 mono" value={lanInfo.lanUrl} readOnly />
                  <button className="btn btn-primary btn-sm" onClick={handleCopyLanUrl}>
                    {qrCopied ? "Скопировано ✓" : "Копировать"}
                  </button>
                </div>
              )}

              <div className="qr-steps">
                <div>1. Подключи iPad к той же <b>Wi-Fi сети</b>, что и ПК (при запросе Брандмауэра Windows разреши порт <b>{lanInfo?.port || 8790}</b>).</div>
                <div>2. Отсканируй QR камерой iPad: страница откроется в <b>Safari</b>.</div>
                <div>3. Нажми <b>Поделиться (↑)</b> → <b>«На экран „Домой“»</b> → <b>Добавить</b>.</div>
                <div>4. Запускай с иконки <b>Grid Studio</b>: откроется во весь экран <b>без адресной строки и вкладок</b>.</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {settingsOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Настройки и импорт">
          <button
            type="button"
            className="modal-scrim"
            aria-label="Закрыть окно"
            onClick={() => setSettingsOpen(false)}
          />
          <div className="modal-card">
            <div className="modal-head">
              <h3>Импорт, пути и расширенные настройки</h3>
              <button type="button" className="icon-btn" onClick={() => setSettingsOpen(false)} aria-label="Закрыть">
                <IconClose />
              </button>
            </div>

            <div className="modal-body">
              <div className="modal-section">
                <label className="field-label">MagicQ Web UI URL (HTTP)</label>
                <div className="row">
                  <input
                    className="input flex-1"
                    value={project.magicQUrl}
                    onChange={(e) => setProject((p) => ({ ...p, magicQUrl: e.target.value }))}
                  />
                  <button className="btn btn-primary btn-sm" onClick={() => handleFetchHttp()} disabled={busy}>
                    Загрузить
                  </button>
                  <button className="btn btn-sm" onClick={handleSyncPatch} disabled={busy}>
                    Синхронизировать
                  </button>
                </div>
              </div>

              <div className="modal-section">
                <label className="field-label">Каталог шоу и файл экспорта Grid CSV</label>
                <div className="row">
                  <input
                    className="input flex-1"
                    value={project.showDir}
                    onChange={(e) => setProject((p) => ({ ...p, showDir: e.target.value }))}
                  />
                  <button className="btn btn-sm" onClick={handlePickExportFolder} title="Выбрать папку или USB-флешку">
                    Папка / USB…
                  </button>
                  <input
                    className="input"
                    style={{ width: 130 }}
                    value={project.csvFileName}
                    onChange={(e) => setProject((p) => ({ ...p, csvFileName: e.target.value }))}
                  />
                  <ToggleSwitch
                    checked={createBackup}
                    onChange={setCreateBackup}
                    label=".bak бэкап"
                  />
                  {grids.length > 1 && (
                    <button className="btn btn-sm" onClick={handleExportAllGridsCsv} disabled={busy}>
                      Export все ({grids.length})
                    </button>
                  )}
                </div>
              </div>

              <div className="modal-section">
                <label className="field-label">Оффлайн импорт (Patch CSV / существующий Grid CSV)</label>
                <div className="row">
                  <input
                    className="input flex-1"
                    value={patchCsvPath}
                    onChange={(e) => setPatchCsvPath(e.target.value)}
                  />
                  <button className="btn btn-sm" onClick={handleBrowsePatchCsv} disabled={busy}>
                    Обзор…
                  </button>
                  <button className="btn btn-sm" onClick={() => handleLoadPatchCsv()} disabled={busy}>
                    Patch CSV
                  </button>
                </div>
                <div className="row mt-6">
                  <input
                    className="input flex-1"
                    value={gridCsvPath}
                    onChange={(e) => setGridCsvPath(e.target.value)}
                  />
                  <button className="btn btn-sm" onClick={handleBrowseAndImportGridCsv} disabled={busy}>
                    Обзор…
                  </button>
                  <button className="btn btn-sm" onClick={() => handleImportGridCsv()} disabled={busy}>
                    Import Grid CSV
                  </button>
                </div>
              </div>

              <div className="modal-section">
                <label className="field-label">Проект раскладки (JSON)</label>
                <div className="row">
                  <input
                    className="input flex-1"
                    value={projectPath}
                    onChange={(e) => setProjectPath(e.target.value)}
                  />
                  <button className="btn btn-sm" onClick={handleBrowseProjectJson} disabled={busy}>
                    Обзор…
                  </button>
                  <button className="btn btn-sm" onClick={handleSaveProject} disabled={busy}>
                    Сохранить
                  </button>
                  <button className="btn btn-sm" onClick={() => handleLoadProject()} disabled={busy}>
                    Загрузить
                  </button>
                </div>
              </div>

              <div className="modal-section">
                <label className="field-label">Расширенный OSC / CREP и Group Grid CSV</label>
                <div className="row">
                  <CustomSelect
                    value={project.osc.transport}
                    options={[
                      { value: "osc_rpc", label: "OSC /rpc (порт 8000)" },
                      { value: "crep_udp", label: "CREP UDP (порт 6553)" },
                    ]}
                    onChange={(transport) =>
                      setProject((p) => ({
                        ...p,
                        osc: { ...p.osc, transport },
                      }))
                    }
                    width={195}
                  />
                  <input
                    className="input w-80"
                    value={project.osc.clearCommand}
                    onChange={(e) =>
                      setProject((p) => ({ ...p, osc: { ...p.osc, clearCommand: e.target.value } }))
                    }
                    title="Clear command"
                  />
                  <input
                    className="input flex-1"
                    value={project.osc.selectHeadTemplate}
                    onChange={(e) =>
                      setProject((p) => ({
                        ...p,
                        osc: { ...p.osc, selectHeadTemplate: e.target.value },
                      }))
                    }
                    title="Select head template"
                  />
                </div>
                <div className="row mt-6">
                  <input
                    className="input flex-1"
                    value={project.showFilePath}
                    onChange={(e) => setProject((p) => ({ ...p, showFilePath: e.target.value }))}
                    placeholder="Путь к .sbk для проверки занятых групп"
                  />
                  <button className="btn btn-sm" onClick={handleLoadOccupiedGroups} disabled={busy}>
                    Занятые ({occupiedGroups.length})
                  </button>
                  <button
                    className="btn btn-sm"
                    onClick={handleExportSubgroupsCsv}
                    disabled={project.subgroups.length === 0 || busy}
                  >
                    Export grid&lt;100+G&gt;.csv
                  </button>
                </div>
                <div className="row mt-6">
                  <input
                    className="input flex-1"
                    value={project.osc.recordGroupTemplate}
                    onChange={(e) =>
                      setProject((p) => ({
                        ...p,
                        osc: { ...p.osc, recordGroupTemplate: e.target.value },
                      }))
                    }
                    placeholder="Опциональная команда записи (пусто = только выделение)"
                  />
                  <button
                    className="btn btn-sm"
                    onClick={() => handleSendOscBatch(true)}
                    disabled={oscRunning || busy}
                  >
                    Dry-Run
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
