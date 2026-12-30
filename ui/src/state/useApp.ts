import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  exportGridCsv,
  fetchLivePalettes,
  fetchPatchCsv,
  importGridCsv,
  includePaletteOsc,
  loadProjectJson,
  loadSession,
  openFileDialog,
  pickFolderDialog,
  saveProjectJson,
  selectHeadsOsc,
  selectMagicQGroupOsc,
  selectMagicQGroupsOsc,
  sendConsoleActionOsc,
  setDimmerOsc,
} from "../api";
import type {
  GridCell,
  GridTab,
  OrderMode,
  OscLogEntry,
  PaletteEntry,
  PaletteKind,
  PatchHead,
  SegmentPresetKind,
  SubgroupDef,
} from "../types";
import { buildChunkSlices, type ChunkSliceOptions } from "../utils/batchLayout";
import { assignModelColors, getModelKey, modelShares } from "../utils/fixtureColors";
import { computeGeometricOrder, getOrderModeLabel } from "../utils/geometryOrder";
import {
  aligned, byReading, cellsForKeys, currentGap, expandToHeads, insertCells, insertLine, mirrored, moveCells, removeCells, removeLine,
  resizeGrid, retargetCells, reversed, rotated, spacedOut, stepWalk, transposed, trimGrid,
  type Axis, type GridEdit, type GridState, type PickUnit, type Walk,
  MAX_GRID,
} from "../utils/gridOps";
import { cellsOfGroup } from "../utils/groupMatch";
import { dressPlanCells } from "../utils/liveLink";
import { betterAxis, DIFFERENT_SECTIONS, foldedHeads, foldHeads, maskedTokens, sectionCounts, unfoldHeads } from "../utils/sections";
import { cellsOfTokens, cellToken, dedupeAndMergeCells, formatHeadToken, pickHeads } from "../utils/multiElement";
import { EMPTY_ORDER, splitSteps, viewOfSegments, viewOfSelection } from "../utils/orderView";
import { arrangeCells, DEFAULT_LAYOUT, placeHeads, stampHeads, type LayoutOptions, type StampedHead } from "../utils/placement";
import { elementsWord, headsWord } from "../utils/plural";
import { outgoingCells, planGroups, widenToGroups, type GroupPlan } from "../utils/groupPlan";
import { subgroupOf, type RecordJob } from "../utils/recordQueue";
import {
  buildSegmentPreset, defaultDirectionForCells, getSegmentOrderedCells, SEGMENT_COLORS,
} from "../utils/segmentOrder";
import { arrangeCellsInShape, arrangeHeadsInShape, type ShapeKind } from "../utils/shapeLayouts";
import { buildSlicesFromCells, type SlicePreset } from "../utils/subgroupOrder";
import {
  activeTab, DEFAULT_GRID, DEFAULT_PROJECT, editGrids, editTab, ensureCsvExt, knownGroups, newId, openStudio,
  openTab, patchProject, redoStudio, stripCsvExt, undoStudio, type Studio, type TabEditor,
} from "./studio";
import { errorText, useConsole } from "./useConsole";
import { useShows } from "./useShows";
import { useRecorder } from "./useRecorder";
import { useSession } from "./useSession";

export type PanelId = "groups" | "order" | "layout" | "palettes";
export type OrderSource = "waves" | "segments";
export type ConsoleAction = "locate" | "highlight" | "clear" | "deselect";

export interface Toast {
  id: number;
  text: string;
  tone: "info" | "ok" | "error";
}

const keyOf = (c: { x: number; y: number }) => `${c.x},${c.y}`;
const CSV_FILTER = "Таблицы CSV (*.csv)|*.csv|Все файлы (*.*)|*.*";
const PROJECT_FILTER = "Проекты Grid Studio (*.json)|*.json|Все файлы (*.*)|*.*";

/** The page is open on another device, where files and folders of this computer are out of reach. */
const REMOTE = !["127.0.0.1", "localhost", "[::1]"].includes(window.location.hostname);

function startsAsTouch(): boolean {
  const saved = localStorage.getItem("gridstudio_touch");
  return saved ? saved === "1" : isTablet();
}

function isTablet(): boolean {
  const q = new URLSearchParams(window.location.search).get("touch");
  if (q) return q === "1";
  return /iPad|iPhone|iPod|Android/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

/** Next free number for grid files, so two grids never overwrite each other. */
/** "Сетка 5", unless a tab is already called that. */
function freeName(grids: readonly GridTab[], n: number): string {
  const taken = new Set(grids.map((g) => g.name.trim().toLowerCase()));
  while (taken.has(`сетка ${n}`)) n += 1;
  return `Сетка ${n}`;
}

function nextGridNumber(grids: readonly GridTab[]): number {
  const used = new Set(grids.map((g) => Number(/^grid\s*(\d+)/i.exec(g.csvFileName)?.[1] ?? 0)));
  let n = 1;
  while (used.has(n)) n += 1;
  return n;
}

/** How heads leave the list: in a row, in a column, one per tap, or the way it was last time. */
export type PlaceBy = "horizontal" | "vertical" | "cells" | "same";

export function useApp() {
  const [studio, setStudio] = useState<Studio>(() => openStudio(DEFAULT_PROJECT));
  const [ready, setReady] = useState(false);
  const { project, selection, history } = studio;
  const tab = activeTab(project);
  const segments = useMemo(() => tab.segments ?? [], [tab.segments]);

  const [touch, setTouchState] = useState(startsAsTouch);
  const setTouch = (on: boolean) => {
    localStorage.setItem("gridstudio_touch", on ? "1" : "0");
    setTouchState(on);
  };
  // The first finger on the screen brings keys of a finger's size. After the tap, so nothing slips from under it.
  useEffect(() => {
    if (touch || localStorage.getItem("gridstudio_touch")) return;
    const onUp = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") setTimeout(() => setTouch(true), 60);
    };
    window.addEventListener("pointerup", onUp, true);
    return () => window.removeEventListener("pointerup", onUp, true);
  }, [touch]);
  const [unit, setUnitState] = useState<PickUnit>("head");
  const [mode, setMode] = useState<OrderMode>("selection");
  const [seed, setSeed] = useState(1);
  const [orderSource, setOrderSource] = useState<OrderSource>("waves");
  const [activeSegment, setActiveSegment] = useState<string | null>(null);
  const [byGroups, setByGroupsState] = useState(() => localStorage.getItem("gridstudio_send") === "groups");
  const setByGroups = (on: boolean) => {
    localStorage.setItem("gridstudio_send", on ? "groups" : "heads");
    setByGroupsState(on);
  };
  const [auto, setAuto] = useState(false);
  const [layout, setLayoutState] = useState<LayoutOptions>(DEFAULT_LAYOUT);
  /** Heads taken from the list and not put down yet. */
  const [hand, setPlacingHeads] = useState<PatchHead[] | null>(null);
  /** A tap puts them all down in line, or only the next one. */
  const [placeBy, setPlaceBy] = useState<"line" | "cells">("line");
  const [panel, setPanel] = useState<PanelId>("groups");
  const [toast, setToast] = useState<Toast | null>(null);
  const [busy, setBusy] = useState(false);
  const [palettes, setPalettes] = useState<PaletteEntry[]>([]);

  const toastId = useRef(0);
  const notify = useCallback((text: string, tone: Toast["tone"] = "info") => {
    toastId.current += 1;
    setToast({ id: toastId.current, text, tone });
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast((cur) => (cur === toast ? null : cur)), toast.tone === "error" ? 8000 : 3500);
    return () => clearTimeout(t);
  }, [toast]);

  // Colours must be known before anything is drawn with them.
  const models = useMemo(() => {
    const set = new Set(project.patch.map((h) => getModelKey(h.name, h.type)));
    for (const g of project.grids!) for (const c of g.cells) if (c.modelName) set.add(c.modelName);
    return [...set].sort().join("\n");
  }, [project.patch, project.grids]);
  useMemo(() => assignModelColors(models ? models.split("\n") : []), [models]);

  // ---- Session --------------------------------------------------------------------------------

  const session = useSession(studio, setStudio, ready, notify);
  const { adopt } = session;
  useEffect(() => {
    let gone = false;
    loadSession()
      .then((saved) => {
        if (saved && !gone) adopt(saved.project, saved.rev);
      })
      .catch(() => notify("Не удалось открыть прошлый сеанс. Начинаю с пустого проекта.", "error"))
      .finally(() => !gone && setReady(true));
    return () => {
      gone = true;
    };
  }, [notify, adopt]);

  const shows = useShows(studio, session, ready, notify, () => {
    if (recorder.job) throw Object.assign(new Error("Сначала закончи запись группы."), { name: "ShowBusy" });
    link.setPush(false);
    setHand(null);
    setActiveSegment(null);
    setGroupIds([]);
    setMode("selection");
    setOrderSource("waves");
  });
  const link = useConsole(studio, setStudio, ready, notify, shows);
  const recorder = useRecorder(studio, setStudio, link, notify);

  // A tablet is held next to the console: there the selection goes over at once and the levels are shown.
  useEffect(() => {
    if (!isTablet()) return;
    setAuto(true);
    link.setLevelsOn(true);
  }, []);

  // ---- Helpers --------------------------------------------------------------------------------

  const attempt = async (what: string, job: () => Promise<string | void>) => {
    setBusy(true);
    try {
      const done = await job();
      if (done) notify(done, "ok");
      return true;
    } catch (e) {
      notify(`${what}. ${errorText(e)}`, "error");
      return false;
    } finally {
      setBusy(false);
    }
  };

  /** One OSC exchange: the log always updates, the toast appears only when something failed. */
  const talk = async (what: string, job: () => Promise<{ logs: OscLogEntry[] }>) => {
    try {
      link.setLogs((await job()).logs);
      return true;
    } catch (e) {
      notify(`${what}. ${errorText(e)}`, "error");
      return false;
    }
  };

  const edit = (label: string, fn: TabEditor) => setStudio((s) => editTab(s, label, Date.now(), fn));
  const setSelection = (keys: string[]) => setStudio((s) => ({ ...s, selection: keys }));

  const known = useMemo(() => knownGroups(project.grids!), [project.grids]);
  const picked = useMemo(() => cellsForKeys(tab.cells, selection), [tab.cells, selection]);
  const pickedHeads = useMemo(() => new Set(picked.map((c) => c.headNo)).size, [picked]);
  const hasElements = useMemo(() => tab.cells.some((c) => c.elementNo > 0), [tab.cells]);

  const route = orderSource === "segments" && segments.length > 0;
  const order = useMemo(() => {
    if (route) return viewOfSegments(tab.cells, segments);
    return picked.length > 0 ? viewOfSelection(picked, unit, mode, seed, null) : EMPTY_ORDER;
  }, [route, tab.cells, segments, picked, unit, mode, seed]);
  // Numbers and arrows are drawn only when they tell something: an order is set or being set.
  const shownOrder = useMemo(
    () => (route || mode !== "selection" || panel === "order" ? order : { ...order, badges: new Map(), arrows: [], centers: [] }),
    [route, mode, panel, order]
  );

  const wholeGrid = () => computeGeometricOrder(tab.cells, "rows_lr", [], 1).map((s) => s.cell);
  /** What is picked, in words: "Beam 12, из центра". Becomes the name of a saved or recorded selection. */
  const orderLabel = (() => {
    const cells = order.ordered.length > 0 ? order.ordered : tab.cells;
    const models = modelShares(cells).map((m) => m.model);
    const heads = new Set(cells.map((c) => c.headNo)).size;
    const partial = unit === "cell" && cells.some((c) => c.elementNo > 0);
    const what = models.length > 2 ? tab.name : models.join(" и ");
    const how = route ? ", маршрут" : mode === "selection" ? "" : `, ${getOrderModeLabel(mode).toLowerCase()}`;
    return `${what} ${partial ? `${cells.length} ${elementsWord(cells.length)}` : heads}${how}`.trim();
  })();

  // ---- To the console -------------------------------------------------------------------------

  /** Exactly what "select in MagicQ" sends: the picked heads in order, or the whole route when none is picked. */
  const outgoing = useMemo(() => (route ? outgoingCells(order.ordered, picked) : order.ordered), [route, order, picked]);
  const outgoingHeads = useMemo(() => new Set(outgoing.map((c) => c.headNo)).size, [outgoing]);
  const [groupIds, setGroupIds] = useState<number[]>([]);
  const groupPlan = useMemo((): GroupPlan => {
    const sent = new Set(outgoing.map(keyOf));
    const heads = new Set(outgoing.map((c) => c.headNo));
    if (tab.cells.some((c) => heads.has(c.headNo) && !sent.has(keyOf(c)))) {
      return { ok: false, why: "Выбраны отдельные секции, а в группе приборы целиком. Отправь головами." };
    }
    return planGroups({ cells: outgoing, segments: route ? segments : null, known: known.values(), live: link.groups, chosen: groupIds });
  }, [outgoing, route, segments, known, link.groups, tab.cells, groupIds]);

  /** What one touch on the grid takes: a section, a whole fixture or a whole group. */
  const widen = (keys: string[]) =>
    byGroups
      ? widenToGroups(tab.cells, keys, route ? segments : null, known.values())
      : unit === "head" ? expandToHeads(tab.cells, keys) : keys;

  const countOf = useMemo(() => sectionCounts(project.patch, tab.cells), [project.patch, tab.cells]);
  const sendTokens = async (headNos: number[], label: string, headTokens?: string[]) => {
    const tokens = headTokens && maskedTokens(headTokens, countOf);
    if (tokens === null) {
      notify(DIFFERENT_SECTIONS, "error");
      return false;
    }
    return talk("MagicQ не принял выделение", () =>
      selectHeadsOsc(project.osc, headNos, label, tokens, project.magicQUrl)
    );
  };
  const sendCells = async (cells: GridCell[], label: string) => {
    const { headNos, headTokens } = pickHeads(cells, unit);
    return sendTokens(headNos, label, headTokens);
  };
  const sendGroups = (groups: { id: number; name: string }[], label: string) =>
    talk("MagicQ не принял группы", () =>
      groups.length === 1
        ? selectMagicQGroupOsc(project.osc, groups[0].id, groups[0].name)
        : selectMagicQGroupsOsc(project.osc, groups.map((g) => g.id), label, project.magicQUrl)
    );
  /** Sends the way the operator chose. Groups that cannot be sent are never quietly replaced by heads. */
  const send = async (cells: GridCell[], label: string) => {
    if (cells.length === 0) return false;
    if (!byGroups) return sendCells(cells, label);
    if (groupPlan.ok) return sendGroups(groupPlan.groups, label);
    notify(groupPlan.why, "error");
    return false;
  };

  const lastSent = useRef("");
  /** The console holds the whole route while nothing is picked here. */
  const wholeRouteSent = useRef(false);
  const sigOf = (cells: readonly GridCell[]) => `${unit}|${byGroups}|${cells.map(cellToken).join(",")}`;
  const sentSig = sigOf(outgoing);
  useEffect(() => {
    if (!auto || !ready || hand || recorder.job) return;
    if (sentSig === lastSent.current) return;
    if (picked.length === 0 && !(wholeRouteSent.current && outgoing.length > 0)) {
      // Nothing was sent yet: opening the program must not touch the selection on the console.
      if (lastSent.current === "") return;
      lastSent.current = "";
      void consoleAction("deselect");
      return;
    }
    const t = setTimeout(() => {
      lastSent.current = sentSig;
      wholeRouteSent.current = picked.length === 0;
      void send(outgoing, orderLabel);
    }, 110);
    return () => clearTimeout(t);
  }, [auto, ready, hand, recorder.job, sentSig, picked.length === 0]);

  const selectInMagicQ = async () => {
    if (!(await send(outgoing, orderLabel))) return;
    lastSent.current = sentSig;
    wholeRouteSent.current = picked.length === 0;
    if (byGroups && groupPlan.ok) {
      notify(`Выделено группами: ${groupPlan.groups.map((g) => g.id).join(", ")}.`, "ok");
      return;
    }
    const elements = unit === "cell" && hasElements ? `${outgoing.length} ${elementsWord(outgoing.length)}, ` : "";
    notify(`Выделено в MagicQ: ${elements}${outgoingHeads} ${headsWord(outgoingHeads)}.`, "ok");
  };

  /** Back to a clean start: nothing picked here or on the console, no wave, no route on the screen. Saved work stays. */
  const resetSelection = () => {
    if (lastSent.current !== "") {
      lastSent.current = "";
      void consoleAction("deselect");
    }
    wholeRouteSent.current = false;
    setSelection([]);
    setMode("selection");
    setOrderSource("waves");
    setActiveSegment(null);
    setGroupIds([]);
  };

  /** The console gets this selection from elsewhere: remember it so that auto-select does not repeat it. */
  const selectSilently = (cells: GridCell[]) => {
    const v = viewOfSelection(cells, unit, "selection", seed, null);
    lastSent.current = sigOf(v.ordered);
    setOrderSource("waves");
    setMode("selection");
    setSelection(cells.map(keyOf));
  };

  const pickGroup = async (id: number, addTo: boolean) => {
    const ids = addTo ? (groupIds.includes(id) ? groupIds.filter((g) => g !== id) : [...groupIds, id]) : [id];
    setGroupIds(ids);
    const cells = ids.flatMap((g) => (known.has(g) ? cellsOfGroup(tab.cells, known.get(g)!) : []));
    selectSilently([...new Map(cells.map((c) => [keyOf(c), c])).values()]);
    const names = ids.map((g) => link.groups.find((x) => x.id === g)?.name || `Группа ${g}`);
    if (ids.length === 0) return consoleAction("deselect");
    await talk("MagicQ не принял группу", () =>
      ids.length === 1
        ? selectMagicQGroupOsc(project.osc, ids[0], names[0])
        : selectMagicQGroupsOsc(project.osc, ids, names.join(", "), project.magicQUrl)
    );
  };
  // A new selection on the grid means the lit group tiles are no longer what is selected.
  const groupSel = useRef("");
  useEffect(() => {
    const sig = selection.join(" ");
    const fromTile = lastSent.current.endsWith(order.ordered.map(cellToken).join(",")) && groupIds.length > 0;
    if (sig !== groupSel.current && !fromTile) setGroupIds([]);
    groupSel.current = sig;
  }, [selection]);

  const consoleAction = async (action: ConsoleAction) => {
    if (action === "clear") {
      // The console let go of everything: the grid must not go on showing a selection that is no longer there.
      lastSent.current = "";
      resetSelection();
    }
    await talk("MagicQ не ответил", () => sendConsoleActionOsc(project.osc, action));
  };

  const record = (jobs?: RecordJob[]) => {
    const cells = outgoing.length > 0 ? outgoing : wholeGrid();
    recorder.record(jobs ?? [{ label: orderLabel, cells, unit }]);
  };

  // ---- Changing the grid ----------------------------------------------------------------------

  const apply = (label: string, fn: (grid: GridState, keys: string[], cells: GridCell[]) => GridEdit) =>
    setStudio((s) =>
      editTab(s, label, Date.now(), (t) => {
        const keys = unit === "head" ? expandToHeads(t.cells, s.selection) : s.selection;
        const cells = cellsForKeys(t.cells, keys);
        if (cells.length === 0) return null;
        const r = fn(t, cells.map(keyOf), cells);
        const same = r.cells === t.cells;
        return { tab: same ? t : { ...t, width: r.width, height: r.height, cells: r.cells }, selection: r.selected };
      })
    );

  const walk = useRef<Walk | null>(null);
  const nudge = (dx: number, dy: number) => {
    const from = walk.current;
    let step: Walk | null = null;
    apply("Перенос", (g, keys) => {
      step ??= stepWalk(from, g, keys, dx, dy);
      walk.current = step;
      return step.result;
    });
  };

  const reshape = (label: string, fn: (cells: GridCell[]) => GridCell[]) =>
    apply(label, (grid, _keys, cells) => retargetCells(grid, cells, fn(cells)));

  const regrid = (label: string, fn: (grid: GridState) => GridState) =>
    setStudio((s) =>
      editTab(s, label, Date.now(), (t) => {
        const r = fn(t);
        if (r.cells === t.cells && r.width === t.width && r.height === t.height) return null;
        const heads = cellsForKeys(t.cells, s.selection).map(cellToken);
        const now = new Map(r.cells.map((c) => [cellToken(c), keyOf(c)]));
        return {
          tab: { ...t, width: r.width, height: r.height, cells: r.cells },
          selection: heads.map((h) => now.get(h)!).filter(Boolean),
        };
      })
    );

  const space = (axis: Axis, delta: number) =>
    reshape("Расстояние", (cells) => {
      const gap = Math.max(0, currentGap(cells, axis, unit) + delta);
      return axis === "x" ? spacedOut(cells, gap, null, unit) : spacedOut(cells, null, gap, unit);
    });

  const shape = (kind: ShapeKind) =>
    reshape("Фигура", (cells) => {
      const x = Math.min(...cells.map((c) => c.x));
      const y = Math.min(...cells.map((c) => c.y));
      const sorted = [...cells].sort((a, b) => a.headNo - b.headNo || a.elementNo - b.elementNo);
      const placed = (unit === "head" ? arrangeHeadsInShape : arrangeCellsInShape)(sorted, kind, x, y);
      const by = new Map(placed.map((c) => [cellToken(c), c]));
      return cells.map((c) => by.get(cellToken(c))!);
    });

  const arrange = () =>
    reshape("Раскладка рядами", (cells) => {
      const by = new Map(arrangeCells(cells, { ...layout, room: layout.axis === "horizontal" ? tab.width : tab.height }, unit).map((c) => [cellToken(c), c]));
      return cells.map((c) => by.get(cellToken(c))!);
    });

  // ---- Sections of multi-element heads --------------------------------------------------------

  const multi = useMemo(() => {
    const scope = picked.length > 0 ? picked : tab.cells;
    const heads = [...new Set(scope.map((c) => c.headNo))].filter((h) => countOf(h) > 1);
    const inScope = new Set(heads);
    const folded = foldedHeads(tab.cells, countOf).filter((h) => inScope.has(h));
    return { heads, folded, sections: [...new Set(folded.map(countOf))], better: betterAxis(tab, heads, countOf) };
  }, [picked, tab, countOf]);

  /** Grids where the user chose to keep multi-element heads as single cells. */
  const [keptFolded, setKeptFolded] = useState<string[]>(() => {
    try {
      const list = JSON.parse(localStorage.getItem("gridstudio_folded") ?? "[]");
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  });
  const foldKey = `${project.showId ?? ""}|${tab.id}`;
  const keepFolded = () => {
    const next = [...new Set([...keptFolded, foldKey])];
    setKeptFolded(next);
    localStorage.setItem("gridstudio_folded", JSON.stringify(next));
  };
  const offerSections = multi.folded.length > 0 && picked.length === 0 && !keptFolded.includes(foldKey);

  const [refit, setRefit] = useState(0);
  const setSections = (label: string, fn: (t: GridTab) => ReturnType<typeof foldHeads>) => {
    if (!fn(tab)) {
      notify(`Не помещается: сетка не бывает больше ${MAX_GRID}×${MAX_GRID}. Попробуй в другую сторону.`, "error");
      return;
    }
    edit(label, (t) => {
      const r = fn(t);
      return r && { tab: { ...t, width: r.width, height: r.height, cells: r.cells }, selection: picked.length > 0 ? r.selected : [] };
    });
    setRefit((n) => n + 1);
  };
  const unfold = (axis: Axis) => setSections("Разложить на секции", (t) => unfoldHeads(t, multi.heads, countOf, axis));
  const fold = () => {
    setSections("Собрать в одну клетку", (t) => foldHeads(t, multi.heads));
    keepFolded();
  };

  // ---- Laying heads out from the patch --------------------------------------------------------

  /** Whole heads in a line may make the grid wider; bars in sections wrap at its edge instead of running out of it. */
  const placing = useMemo(() => {
    if (!hand) return null;
    if (placeBy === "cells") return placeHeads([layout.reverse ? hand[hand.length - 1] : hand[0]], layout);
    const wide = !layout.whole && hand.some((h) => !h.elementNo && (h.elementCount ?? 1) > 1);
    return placeHeads(hand, { ...layout, room: !wide ? MAX_GRID : layout.axis === "horizontal" ? tab.width : tab.height });
  }, [hand, placeBy, layout, tab.width, tab.height]);

  /** What was put down since the heads were taken, stroke by stroke: "back" returns the last one to the hand. */
  const strokes = useRef<{ label: string; hand: PatchHead[]; keys: string[] }[]>([]);
  const setHand = (heads: PatchHead[] | null) => {
    if (!heads) strokes.current = [];
    setPlacingHeads(heads);
  };
  const startPlacing = (heads: PatchHead[], by: PlaceBy) => {
    strokes.current = [];
    setPlaceBy(by === "cells" ? "cells" : "line");
    if (by !== "cells" && by !== "same") setLayoutState((l) => ({ ...l, axis: by, perLine: 0 }));
    setPlacingHeads(heads);
  };

  const stamp = (path: { x: number; y: number }[]): StampedHead[] => (hand ? stampHeads(hand, path, tab.cells, layout, MAX_GRID) : []);
  const putDown = (placed: StampedHead[]) => {
    if (!hand || placed.length === 0) return;
    const incoming: GridCell[] = placed.map((p) => ({
      x: p.x,
      y: p.y,
      headNo: p.head.headNo,
      elementNo: p.elementNo,
      dmx: p.head.dmx,
      label: `${formatHeadToken(p.head.headNo, p.elementNo)} ${p.head.name}`.trim(),
      modelName: getModelKey(p.head.name, p.head.type),
      role: p.head.role,
      duplicateHeadNo: p.head.duplicateHeadNo,
      missing: false,
    }));
    if (!insertCells(tab, incoming)) {
      notify(`Здесь не поместится: сетка бывает до ${MAX_GRID} на ${MAX_GRID}.`, "error");
      return;
    }
    const gone = new Set(placed.map((p) => p.head.headNo));
    const earlier = strokes.current.flatMap((s) => s.keys);
    // The label names the heads, so that two quick strokes stay two steps of undo.
    const label = `Поставить ${placed[0].head.headNo}${gone.size > 1 ? ` и ещё ${gone.size - 1}` : ""}`;
    edit(label, (t) => {
      const r = insertCells(t, incoming);
      return r && { tab: { ...t, width: r.width, height: r.height, cells: r.cells }, selection: [...new Set([...earlier, ...r.selected])] };
    });
    // Put down whole on purpose: no question about sections afterwards.
    if (layout.whole && placed.some((p) => (p.head.elementCount ?? 1) > 1)) keepFolded();
    strokes.current.push({ label, hand, keys: incoming.map(keyOf) });
    const rest = hand.filter((h) => !gone.has(h.headNo));
    setHand(rest.length > 0 ? rest : null);
  };
  const placeAt = (x: number, y: number) => putDown((placing ?? []).map((p) => ({ head: p.head, elementNo: p.elementNo, x: x + p.dx, y: y + p.dy })));
  /** Puts everything in hand under what is already there, without aiming. */
  const placeBelow = () => placeAt(1, Math.max(0, ...tab.cells.map((c) => c.y)) + 1);
  /** One step back or forward. False: it belongs to another grid, so that grid was only opened. */
  const step = (go: (s: Studio) => Studio) => {
    const next = go(studio);
    setStudio(go);
    if (next.history !== studio.history || next === studio) return true;
    notify(`Этот шаг был в сетке «${activeTab(next.project).name}». Нажми ещё раз, чтобы ${go === undoStudio ? "отменить" : "вернуть"} его.`);
    return false;
  };
  const undo = () => {
    const last = strokes.current[strokes.current.length - 1];
    const back = hand && last && history.past[history.past.length - 1]?.label === last.label;
    if (step(undoStudio) && back) {
      strokes.current.pop();
      setPlacingHeads(last.hand);
    }
  };

  const setElementCount = (model: string, count: number) =>
    setStudio((s) =>
      patchProject(s, (p) => ({
        ...p,
        patch: p.patch.map((h) =>
          getModelKey(h.name, h.type) === model ? { ...h, elementCount: Math.max(1, count) } : h
        ),
      }))
    );

  // ---- Saved selections, slices, segments -----------------------------------------------------

  const addSelections = (list: { label: string; cells: GridCell[]; mode?: OrderMode }[]) => {
    const made = list
      .filter((l) => l.cells.length > 0)
      .map((l): SubgroupDef => ({ ...subgroupOf({ ...l, unit }, newId("sel")), orderMode: l.mode ?? "selection" }));
    if (made.length === 0) return;
    edit("Сохранить выборку", (t) => ({ tab: { ...t, subgroups: [...t.subgroups, ...made] } }));
    setPanel("groups");
    notify(made.length === 1 ? `Сохранена выборка «${made[0].name}».` : `Сохранено выборок: ${made.length}.`, "ok");
  };

  const saveSelection = () => {
    const cells = outgoing.length > 0 ? outgoing : wholeGrid();
    addSelections([{ label: orderLabel, cells, mode: route ? "selection" : mode }]);
  };

  const source = () => (picked.length > 1 ? picked : tab.cells);
  const slice = (preset: SlicePreset) =>
    addSelections(buildSlicesFromCells(source(), preset).map((g) => ({ label: g.name, cells: g.cells })));
  const chunk = (opts: ChunkSliceOptions) =>
    addSelections(buildChunkSlices(source(), opts).map((g) => ({ label: g.name, cells: g.cells })));

  const cellsOfSaved = (s: SubgroupDef) => cellsOfTokens(tab.cells, s.headNos, s.headTokens);
  const openSaved = async (s: SubgroupDef) => {
    const cells = cellsOfSaved(s);
    if (cells.length === 0) {
      notify("Приборов этой выборки нет на открытой сетке.", "error");
      return;
    }
    if (s.headTokens && unit === "head") setUnitState("cell");
    selectSilently(cells);
    if (!auto) return;
    if (s.groupNo > 0) await talk("MagicQ не принял группу", () => selectMagicQGroupOsc(project.osc, s.groupNo, s.name));
    else await sendTokens(s.headNos, s.name, s.headTokens);
  };
  const patchSaved = (id: string, change: Partial<SubgroupDef>) =>
    edit("Изменить выборку", (t) => ({
      tab: { ...t, subgroups: t.subgroups.map((s) => (s.id === id ? { ...s, ...change } : s)) },
    }));
  const deleteSaved = (id: string) =>
    edit("Удалить выборку", (t) => ({ tab: { ...t, subgroups: t.subgroups.filter((s) => s.id !== id) } }));

  const setSegments = (label: string, fn: (list: NonNullable<GridTab["segments"]>) => NonNullable<GridTab["segments"]>) =>
    edit(label, (t) => ({ tab: { ...t, segments: fn(t.segments ?? []) } }));
  const presetSegments = (preset: SegmentPresetKind) => {
    const groups = [...known.values()].map((g) => ({ id: g.id, name: g.name, headNos: g.headNos, dmxKeys: [] }));
    const built = buildSegmentPreset(source(), preset, groups);
    if (built.length === 0) {
      notify("Не получилось разделить на участки. Выдели приборы и добавь участок вручную.", "error");
      return;
    }
    setSegments("Участки", () => built);
    setOrderSource("segments");
  };
  const addSegment = () => {
    if (picked.length === 0) return;
    const id = newId("seg");
    setSegments("Новый участок", (list) => [
      ...list,
      {
        id,
        name: `Участок ${list.length + 1}`,
        cellKeys: picked.map(keyOf),
        direction: defaultDirectionForCells(picked),
        color: SEGMENT_COLORS[list.length % SEGMENT_COLORS.length],
      },
    ]);
    setOrderSource("segments");
    setActiveSegment(id);
  };
  /** The operator says which group a stretch is, e.g. when it was recorded on the console by hand. */
  const bindSegment = (id: string, groupId: number) =>
    edit("Группа участка", (t) => {
      const seg = t.segments?.find((s) => s.id === id);
      if (!seg) return null;
      const segs = t.segments!.map((s) => (s.id === id ? { ...s, groupId: groupId || undefined } : s));
      const old = t.subgroups.find((s) => s.groupNo === seg.groupId && seg.groupId);
      const cells = getSegmentOrderedCells(t.cells, seg);
      const fresh = subgroupOf({ label: seg.name, cells, unit: "head" }, old?.id ?? newId("sel"), groupId);
      const rest = t.subgroups.filter((s) => s !== old).map((s) => (groupId && s.groupNo === groupId ? { ...s, groupNo: 0 } : s));
      return { tab: { ...t, segments: segs, subgroups: groupId ? [...rest, fresh] : t.subgroups } };
    });
  const recordSegments = (ids?: string[]) =>
    record(
      segments
        .filter((s) => !ids || ids.includes(s.id))
        .map((s) => ({ label: s.name, cells: getSegmentOrderedCells(tab.cells, s), unit, segmentId: s.id }))
    );

  const split = useMemo(
    () => (blocks: number, groups: number, wings: number, base: string[]) =>
      splitSteps(base.length > 0 ? cellsForKeys(tab.cells, base) : tab.cells, unit, blocks, groups, wings),
    [tab.cells, unit]
  );

  // ---- Grids ----------------------------------------------------------------------------------

  const grids = {
    open: (id: string) => {
      setHand(null);
      setActiveSegment(null);
      setStudio((s) => openTab(s, id));
    },
    add: () =>
      setStudio((s) =>
        editGrids(s, "Новая сетка", Date.now(), (list) => {
          const n = nextGridNumber(list);
          const g: GridTab = { ...DEFAULT_GRID, id: newId("grid"), name: freeName(list, n), csvFileName: `grid${n}.csv` };
          return { grids: [...list, g], activeId: g.id };
        })
      ),
    duplicate: (id: string) =>
      setStudio((s) =>
        editGrids(s, "Копия сетки", Date.now(), (list) => {
          const from = list.find((g) => g.id === id)!;
          const { groupNo: _g, mirror: _m, syncedSig: _s, ...rest } = from;
          const copy: GridTab = {
            ...rest,
            id: newId("grid"),
            name: `${from.name}, копия`,
            csvFileName: `grid${nextGridNumber(list)}.csv`,
          };
          const at = list.indexOf(from) + 1;
          return { grids: [...list.slice(0, at), copy, ...list.slice(at)], activeId: copy.id };
        })
      ),
    rename: (id: string, name: string) =>
      setStudio((s) =>
        editGrids(s, "Имя сетки", Date.now(), (list, activeId) => ({
          grids: list.map((g) => (g.id === id && name.trim() ? { ...g, name: name.trim() } : g)),
          activeId,
        }))
      ),
    remove: (id: string) =>
      setStudio((s) =>
        editGrids(s, "Удалить сетку", Date.now(), (list, activeId) => ({
          grids: list.length > 1 ? list.filter((g) => g.id !== id) : [{ ...DEFAULT_GRID, id: newId("grid") }],
          activeId,
        }))
      ),
    /** Number the grid has on the console: a group's own grid or a free one. */
    bind: (kind: "group" | "grid", n: number) =>
      edit("Номер в MagicQ", (t) => ({
        tab: kind === "group" ? { ...t, groupNo: n || undefined } : { ...t, groupNo: undefined, csvFileName: n > 0 ? `grid${n}.csv` : t.csvFileName },
      })),
  };

  // ---- Files ----------------------------------------------------------------------------------

  const files = {
    importGrid: () =>
      attempt("Сетка не открылась", async () => {
        const path = await openFileDialog({ title: "Открыть сетку из CSV", filter: CSV_FILTER, initialDir: link.documentsDir });
        if (!path) return;
        const r = await importGridCsv(path, project.patch);
        const file = path.split(/[\\/]/).pop()!;
        const cells = dressPlanCells(dedupeAndMergeCells([], r.cells, r.width, r.height), project.patch);
        setStudio((s) =>
          editGrids(s, "Открыть CSV", Date.now(), (list, activeId) => {
            const g: GridTab = {
              ...DEFAULT_GRID, id: newId("grid"), name: stripCsvExt(file), csvFileName: ensureCsvExt(file),
              width: r.width, height: r.height, cells,
            };
            // An untouched empty grid is replaced, not left hanging next to the new one.
            const kept = list.filter((x) => x.id !== activeId || x.cells.length > 0);
            return { grids: [...kept, g], activeId: g.id };
          })
        );
        return `Открыта сетка ${file}: ${cells.length} яч.`;
      }),
    exportGrid: () =>
      attempt("Сетка не сохранилась", async () => {
        if (tab.cells.length === 0) throw new Error("Она пустая.");
        const dir = await pickFolderDialog({ title: `Куда сохранить ${tab.csvFileName}`, initialDir: link.documentsDir });
        if (!dir) return;
        const r = await exportGridCsv(`${dir.replace(/[\\/]+$/, "")}\\${tab.csvFileName}`, tab.width, tab.height, tab.cells);
        return `Сохранено: ${r.path}`;
      }),
    importPatch: () =>
      attempt("Патч не открылся", async () => {
        const path = await openFileDialog({ title: "Открыть патч из CSV", filter: CSV_FILTER, initialDir: link.documentsDir });
        if (!path) return;
        const heads = await fetchPatchCsv(path);
        setStudio((s) => patchProject(s, (p) => ({ ...p, patch: heads })));
        return `Загружено приборов: ${heads.length}.`;
      }),
    saveProject: () =>
      attempt("Проект не сохранился", async () => {
        const dir = await pickFolderDialog({ title: "Куда сохранить проект", initialDir: link.documentsDir });
        if (!dir) return;
        const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
        const path = `${dir.replace(/[\\/]+$/, "")}\\grid-studio-${stamp}.json`;
        await saveProjectJson(path, project);
        return `Сохранено: ${path}`;
      }),
    openProject: () =>
      attempt("Проект не открылся", async () => {
        const path = await openFileDialog({ title: "Открыть проект", filter: PROJECT_FILTER, initialDir: link.documentsDir });
        if (!path) return;
        const name = path.split(/[\\/]/).pop()!.replace(/\.json$/i, "");
        await shows.add(name, await loadProjectJson(path));
        return `Проект открыт как шоу «${name}».`;
      }),
  };

  // ---- Palettes -------------------------------------------------------------------------------

  const loadPalettes = useCallback(
    async (kind: PaletteKind) => {
      setPalettes([]);
      try {
        setPalettes(await fetchLivePalettes(project.magicQUrl, kind));
      } catch (e) {
        notify(`Палитры не загрузились. ${errorText(e)}`, "error");
      }
    },
    [project.magicQUrl, notify]
  );
  const usePalette = (kind: PaletteKind, p: PaletteEntry) =>
    talk("MagicQ не принял палитру", () => includePaletteOsc(project.osc, kind, p.id, p.name));
  const dim = (level: number) => talk("MagicQ не принял яркость", () => setDimmerOsc(project.osc, level));

  return {
    studio, setStudio, project, tab, segments, selection, picked, pickedHeads, hasElements, known, ready, busy,
    canUndo: history.past.at(-1)?.label ?? null,
    canRedo: history.future[0]?.label ?? null,
    undo,
    redo: () => void step(redoStudio),
    toast, notify, dismissToast: () => setToast(null), attempt,
    link, recorder, shows,
    touch, setTouch, remote: REMOTE, widen, panel, setPanel,
    unit,
    setUnit: (u: PickUnit) => {
      setUnitState(u);
      if (u === "head") setStudio((s) => ({ ...s, selection: expandToHeads(activeTab(s.project).cells, s.selection) }));
    },
    mode, setMode: (m: OrderMode) => { setOrderSource("waves"); setMode(m); },
    seed, reroll: () => setSeed((n) => n + 1),
    orderSource, setOrderSource, order, shownOrder, route,
    activeSegment, setActiveSegment, byGroups, setByGroups, auto, setAuto,
    setSelection,
    selectAll: () => setSelection([...tab.cells].sort(byReading).map(keyOf)),
    selectInMagicQ, outgoing, outgoingHeads, groupPlan, resetSelection, pickGroup, groupIds, consoleAction, record,
    move: (dx: number, dy: number) => apply("Перенос", (g, keys) => moveCells(g, keys, dx, dy)),
    nudge,
    remove: () => apply("Убрать с сетки", (g, keys) => removeCells(g, keys)),
    rotate: () => reshape("Поворот", rotated),
    transpose: () => reshape("Транспонирование", transposed),
    mirror: (axis: Axis) => reshape("Отражение", (c) => mirrored(c, axis)),
    reverse: () => reshape("Обратный порядок", (c) => reversed(c, unit)),
    align: (axis: Axis) => reshape("Выравнивание", (c) => aligned(c, axis)),
    close: () => reshape("Убрать промежутки", (c) => spacedOut(c, 0, 0, unit)),
    space, shape, arrange,
    resize: (w: number, h: number) => regrid("Размер сетки", (g) => resizeGrid(g, w, h)),
    trim: () => regrid("Обрезка полей", trimGrid),
    insertLine: (axis: Axis, at: number) => regrid(axis === "x" ? "Новый столбец" : "Новый ряд", (g) => insertLine(g, axis, at)),
    removeLine: (axis: Axis, at: number) => regrid(axis === "x" ? "Убрать столбец" : "Убрать ряд", (g) => removeLine(g, axis, at)),
    layout,
    setLayout: (change: Partial<LayoutOptions>) => setLayoutState((l) => ({ ...l, ...change })),
    hand, placing, placeBy, setPlaceBy, startPlacing, cancelPlacing: () => setHand(null), placeAt, placeBelow, stamp, putDown,
    strokes: strokes.current.length,
    setElementCount, multi, unfold, fold, refit, offerSections, keepFolded,
    saveSelection, slice, chunk, openSaved, patchSaved, deleteSaved, cellsOfSaved,
    recordSaved: (s: SubgroupDef) =>
      record([{ label: s.name, cells: cellsOfSaved(s), unit: s.headTokens ? "cell" : "head", subgroupId: s.id }]),
    setSegments, presetSegments, addSegment, recordSegments, bindSegment, split,
    grids, files, palettes, loadPalettes, usePalette, dim,
  };
}

export type AppModel = ReturnType<typeof useApp>;
