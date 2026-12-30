import React, { useEffect, useImperativeHandle, useRef, useState } from "react";
import { animate } from "animejs";
import { Application, BitmapText, Container, Graphics } from "pixi.js";
import type { GridCell } from "../types";
import { FONT_SMALL, installCanvasFonts } from "../utils/canvasFonts";
import { CANVAS, CELL_SIZE, CellRenderer, STEP } from "../utils/cellRenderer";
import { boundsOfCells, cellsForKeys, clampShift, byReading, keysOfLine, lineCells, MAX_GRID } from "../utils/gridOps";
import type { OrderView } from "../utils/orderView";
import { extendPath, type PlacedHead, type StampedHead } from "../utils/placement";

export type StageTool = "select" | "pan";

export interface StageHandle {
  fit: () => void;
  zoomBy: (factor: number) => void;
  playOrder: () => void;
  /** Heads carried in from the list: shows where they would land. False when the point is not over the grid. */
  carryOver: (clientX: number, clientY: number) => boolean;
  /** Puts the carried heads down. False when they were let go outside the grid. */
  drop: (clientX: number, clientY: number) => boolean;
}

interface StageProps {
  gridId: string;
  /** Changes when the heads were laid out anew and should be brought into view. */
  refit: number;
  width: number;
  height: number;
  cells: GridCell[];
  selection: string[];
  /** What one touch takes: a section, a fixture or a whole group. */
  widen: (keys: string[]) => string[];
  order: OrderView;
  levels: Record<number, number>;
  tool: StageTool;
  /** Plain clicks add to the selection (for touch screens without Ctrl). */
  additive: boolean;
  /** The layout is protected: heads can be picked but not dragged. */
  locked: boolean;
  /** What is being laid out; follows the pointer until it is put down. */
  placing: PlacedHead[] | null;
  onSelect: (keys: string[]) => void;
  onMove: (dx: number, dy: number) => void;
  onPlace: (x: number, y: number) => void;
  /** Where the heads in hand would land along a stroke. */
  stamp: (path: Spot[]) => StampedHead[];
  onStamp: (placed: StampedHead[]) => void;
  onZoom: (zoom: number) => void;
}

const MIN_ZOOM = 0.18;
const MAX_ZOOM = 2.5;
const READABLE_ZOOM = 0.42;
/** Room kept free around a fitted grid: axis numbers, the zoom keys on top and the action bar below. */
const EDGE = { left: 40, top: 76, right: 24, bottom: 84 };

type Drag =
  | { mode: "none" }
  /** Heads in hand: a tap puts them down, a stroke lays them along the cells it crosses. */
  | { mode: "place"; sx: number; sy: number; at: Spot }
  | { mode: "pan"; sx: number; sy: number; panX: number; panY: number }
  | { mode: "marquee"; sx: number; sy: number; x: number; y: number; op: "set" | "add" | "drop" }
  /** A finger on a head or on an axis number. A tap toggles it, a swipe goes on picking whatever it crosses. */
  | { mode: "finger"; sx: number; sy: number; x: number; y: number; at: Spot; tap: string[]; picked: string[]; started: boolean }
  | { mode: "move"; sx: number; sy: number; x: number; y: number; clickKeys: string[]; keys: string[] };

interface Spot { x: number; y: number }

/** How far a finger may roll before a tap becomes a swipe. */
const FINGER_SLOP = 10;
/** Axis numbers are small when the grid is; a finger still has to hit them. */
const AXIS_REACH = 36;

const keyOf = (c: { x: number; y: number }) => `${c.x},${c.y}`;

export const Stage = React.forwardRef<StageHandle, StageProps>((props, ref) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const live = useRef(props);
  live.current = props;

  const gfx = useRef<{
    app: Application;
    world: Container;
    axis: Container;
    cells: CellRenderer;
    paths: Graphics;
    wave: Graphics;
    ghost: Container;
    overlay: Graphics;
  } | null>(null);
  const [ready, setReady] = useState(false);

  const view = useRef({ zoom: 1, x: EDGE.left, y: EDGE.top });
  const drag = useRef<Drag>({ mode: "none" });
  const hover = useRef<{ x: number; y: number } | null>(null);
  /** Cells of the stroke being drawn with heads in hand; null until it is long enough to be one. */
  const path = useRef<Spot[] | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; mx: number; my: number; zoom: number; x: number; y: number } | null>(null);
  /** The selection before the finger came down: a second finger means zooming, and what was picked on the way is undone. */
  const before = useRef<string[]>([]);
  const spaceHeld = useRef(false);
  const levels = useRef<Record<number, number>>({});
  const wave = useRef<ReturnType<typeof animate> | null>(null);
  /** The whole grid is in view and nobody has zoomed or panned since: keep it so when the room changes. */
  const fitted = useRef(false);
  const showAll = useRef(false);

  // ---- View -----------------------------------------------------------------------------------

  const applyView = (zoom: number, x: number, y: number) => {
    view.current = { zoom, x, y };
    const g = gfx.current;
    if (g) {
      g.world.scale.set(zoom);
      g.world.position.set(x, y);
      g.cells.setZoom(zoom);
      drawOverlay();
    }
    live.current.onZoom(zoom);
  };

  const zoomAt = (px: number, py: number, factor: number) => {
    fitted.current = false;
    const v = view.current;
    const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, v.zoom * factor));
    applyView(zoom, px - ((px - v.x) / v.zoom) * zoom, py - ((py - v.y) / v.zoom) * zoom);
  };

  const fit = (all?: boolean) => {
    const host = hostRef.current;
    if (!host || host.clientWidth < 40 || host.clientHeight < 40) return;
    if (all !== undefined) showAll.current = all;
    const { width, height, cells } = live.current;
    // A big grid is mostly empty: opening it shows the heads, the key on top shows it whole.
    const b = showAll.current || cells.length === 0 ? null : boundsOfCells(cells);
    const box = b
      ? { x: Math.max(1, b.minX - 1), y: Math.max(1, b.minY - 1), right: Math.min(width, b.maxX + 1), bottom: Math.min(height, b.maxY + 1) }
      : { x: 1, y: 1, right: width, bottom: height };
    const w = (box.right - box.x + 1) * STEP;
    const h = (box.bottom - box.y + 1) * STEP;
    const roomW = host.clientWidth - EDGE.left - EDGE.right;
    const roomH = host.clientHeight - EDGE.top - EDGE.bottom;
    const whole = Math.min(1.35, roomW / w, roomH / h);
    // A tall narrow rig starts at its top, large enough to read, rather than shrinking to a thread.
    const zoom = Math.max(MIN_ZOOM, b ? Math.min(Math.max(whole, READABLE_ZOOM), 1.35, roomW / w) : whole);
    applyView(
      zoom,
      EDGE.left + Math.max(0, (roomW - w * zoom) / 2) - (box.x - 1) * STEP * zoom,
      EDGE.top + Math.max(0, (roomH - h * zoom) / 2) - (box.y - 1) * STEP * zoom
    );
    fitted.current = true;
  };

  // ---- Drawing --------------------------------------------------------------------------------

  const drawAxis = () => {
    const g = gfx.current;
    if (!g) return;
    for (const c of g.axis.removeChildren()) c.destroy();
    const { width, height, cells, selection } = live.current;
    const picked = cellsForKeys(cells, selection);
    const xs = new Set(picked.map((c) => c.x));
    const ys = new Set(picked.map((c) => c.y));
    const put = (n: number, x: number, y: number, lit: boolean) => {
      const t = new BitmapText({
        text: String(n),
        style: { fontFamily: FONT_SMALL, fontSize: 13, fill: lit ? CANVAS.lamp : 0x757c84 },
      });
      t.anchor.set(0.5, 0.5);
      t.position.set(x, y);
      g.axis.addChild(t);
    };
    for (let x = 1; x <= width; x++) put(x, (x - 1) * STEP + CELL_SIZE / 2, -15, xs.has(x));
    for (let y = 1; y <= height; y++) put(y, -18, (y - 1) * STEP + CELL_SIZE / 2, ys.has(y));
  };

  const drawPaths = () => {
    const g = gfx.current?.paths;
    if (!g) return;
    g.clear();
    const at = (p: { x: number; y: number }) => ({
      x: (p.x - 1) * STEP + CELL_SIZE / 2,
      y: (p.y - 1) * STEP + CELL_SIZE / 2,
    });
    for (const a of live.current.order.arrows) {
      const from = at(a.from);
      const to = at(a.to);
      const len = Math.hypot(to.x - from.x, to.y - from.y);
      if (len < 10) continue;
      const ux = (to.x - from.x) / len;
      const uy = (to.y - from.y) / len;
      // The line starts and ends beside the head numbers, never across them.
      const cut = Math.min(20, len / 2 - 5);
      g.moveTo(from.x + ux * cut, from.y + uy * cut)
        .lineTo(to.x - ux * cut, to.y - uy * cut)
        .stroke({ color: a.color, width: a.jump ? 1.5 : 2.5, alpha: a.jump ? 0.4 : 0.75, cap: "round" });
      const mx = (from.x + to.x) / 2;
      const my = (from.y + to.y) / 2;
      const s = a.jump ? 4 : 6;
      g.poly([
        mx + ux * s, my + uy * s,
        mx - ux * s - uy * s * 0.75, my - uy * s + ux * s * 0.75,
        mx - ux * s + uy * s * 0.75, my - uy * s - ux * s * 0.75,
      ]).fill({ color: a.color, alpha: a.jump ? 0.6 : 1 });
    }
    for (const c of live.current.order.centers) {
      const p = at(c);
      g.circle(p.x, p.y, 7).stroke({ color: CANVAS.order, width: 2 });
      g.circle(p.x, p.y, 2).fill({ color: CANVAS.order });
    }
  };

  const drawGhost = () => {
    const layer = gfx.current?.ghost;
    if (!layer) return;
    for (const c of layer.removeChildren()) c.destroy();
    const { placing, cells } = live.current;
    const h = hover.current;
    const stroke = path.current;
    if (!placing || (!h && !stroke)) return;
    const ghosts = stroke
      ? live.current.stamp(stroke)
      : placing.map((p) => ({ head: p.head, elementNo: p.elementNo, x: h!.x + p.dx, y: h!.y + p.dy }));
    const own = new Set(ghosts.map((p) => `${p.head.headNo}.${p.elementNo}`));
    const whole = new Set(ghosts.filter((p) => p.elementNo === 0).map((p) => p.head.headNo));
    const heads = new Set(ghosts.map((p) => p.head.headNo));
    // Cells of the same heads give way to them, so they are not in the way.
    const taken = new Set(
      cells
        .filter((c) => !own.has(`${c.headNo}.${c.elementNo}`) && !whole.has(c.headNo) && !(c.elementNo === 0 && heads.has(c.headNo)))
        .map(keyOf)
    );
    const boxes = new Graphics();
    layer.addChild(boxes);
    for (const p of ghosts) {
      const { x, y } = p;
      const px = (x - 1) * STEP;
      const py = (y - 1) * STEP;
      const outside = x > MAX_GRID || y > MAX_GRID;
      const color = outside ? 0xf0483e : CANVAS.lamp;
      // A taken cell shows through at the rim: its head will step aside.
      const over = !stroke && taken.has(`${x},${y}`);
      const inset = over ? 5 : 0;
      if (over) boxes.roundRect(px, py, CELL_SIZE, CELL_SIZE, 7).stroke({ color: 0xf0483e, width: 2 });
      boxes.roundRect(px + inset, py + inset, CELL_SIZE - inset * 2, CELL_SIZE - inset * 2, 6).fill({ color, alpha: 0.94 });
      const t = new BitmapText({
        text: p.elementNo > 1 ? String(p.elementNo) : String(p.head.headNo),
        style: { fontFamily: FONT_SMALL, fontSize: p.elementNo > 1 ? 14 : 19, fill: 0x2b1e0a },
      });
      t.anchor.set(0.5, 0.5);
      t.position.set(px + CELL_SIZE / 2, py + CELL_SIZE / 2);
      layer.addChild(t);
    }
  };

  const shiftOf = (d: Extract<Drag, { mode: "move" }>) => {
    const cells = cellsForKeys(live.current.cells, d.keys);
    const z = view.current.zoom;
    return {
      cells,
      ...clampShift(cells, Math.round((d.x - d.sx) / (STEP * z)), Math.round((d.y - d.sy) / (STEP * z))),
    };
  };

  function drawOverlay() {
    const g = gfx.current?.overlay;
    if (!g) return;
    g.clear();
    const d = drag.current;
    if (d.mode === "marquee") {
      const color = d.op === "drop" ? 0xf0483e : CANVAS.lamp;
      g.rect(Math.min(d.sx, d.x), Math.min(d.sy, d.y), Math.abs(d.x - d.sx), Math.abs(d.y - d.sy))
        .fill({ color, alpha: 0.1 })
        .stroke({ color, width: 1.5, alpha: 0.9 });
    } else if (d.mode === "move") {
      const { cells, dx, dy } = shiftOf(d);
      if (dx === 0 && dy === 0) return;
      const { zoom, x, y } = view.current;
      for (const c of cells) {
        g.roundRect(
          x + (c.x + dx - 1) * STEP * zoom,
          y + (c.y + dy - 1) * STEP * zoom,
          CELL_SIZE * zoom,
          CELL_SIZE * zoom,
          7 * zoom
        )
          .fill({ color: CANVAS.lamp, alpha: 0.35 })
          .stroke({ color: CANVAS.lamp, width: 2 });
      }
    }
  }

  const playOrder = () => {
    const g = gfx.current?.wave;
    const entries = [...live.current.order.ranks.entries()];
    if (!g || entries.length < 2) return;
    wave.current?.cancel();
    const last = Math.max(...entries.map(([, r]) => r));
    const trail = Math.max(1.6, last * 0.14);
    const clock = { t: 0 };
    wave.current = animate(clock, {
      t: last + trail,
      duration: Math.min(3200, Math.max(900, last * 90)),
      ease: "linear",
      onUpdate: () => {
        g.clear();
        for (const [key, rank] of entries) {
          const age = clock.t - (rank - 1);
          if (age < 0 || age > trail) continue;
          const [x, y] = key.split(",").map(Number);
          g.roundRect((x - 1) * STEP - 3, (y - 1) * STEP - 3, CELL_SIZE + 6, CELL_SIZE + 6, 9).fill({
            color: CANVAS.order,
            alpha: 0.85 * (1 - age / trail),
          });
        }
      },
      onComplete: () => g.clear(),
    });
  };

  useImperativeHandle(ref, () => ({
    fit: () => fit(true),
    zoomBy: (factor) => {
      const host = hostRef.current;
      if (host) zoomAt(host.clientWidth / 2, host.clientHeight / 2, factor);
    },
    playOrder,
    carryOver: (clientX, clientY) => {
      const inside = overStage(clientX, clientY);
      const p = locate({ clientX, clientY });
      hover.current = inside ? { x: Math.max(1, p.x), y: Math.max(1, p.y) } : null;
      drawGhost();
      return inside;
    },
    drop: (clientX, clientY) => {
      const inside = overStage(clientX, clientY);
      const p = locate({ clientX, clientY });
      hover.current = null;
      if (inside && live.current.placing) live.current.onPlace(Math.max(1, p.x), Math.max(1, p.y));
      drawGhost();
      return inside;
    },
  }));

  const overStage = (clientX: number, clientY: number) => {
    const top = document.elementFromPoint(clientX, clientY);
    return Boolean(top && hostRef.current?.contains(top));
  };

  // ---- Life of the canvas ---------------------------------------------------------------------

  /** Grows when the canvas has to be made anew. */
  const [epoch, setEpoch] = useState(0);
  useEffect(() => {
    const host = hostRef.current!;
    let gone = false;
    let started = false;
    let lost = false;
    let again = 0;
    // A tablet takes the graphics away from a page that was put aside, and what was drawn does not come back by itself.
    const renew = () => {
      if (!lost || document.hidden || gone) return;
      clearTimeout(again);
      again = window.setTimeout(() => setEpoch((n) => n + 1), 200);
    };
    const onLost = () => {
      lost = true;
      renew();
    };
    document.addEventListener("visibilitychange", renew);
    let size = { w: 0, h: 0 };
    const app = new Application();
    const observer = new ResizeObserver(() => {
      if (!started || gone) return;
      const w = Math.max(1, Math.floor(host.clientWidth));
      const h = Math.max(1, Math.floor(host.clientHeight));
      app.renderer.resize(w, h);
      // A side panel opened or closed: what was in the middle stays in the middle.
      const v = view.current;
      if (fitted.current) fit();
      else if (size.w > 0) applyView(v.zoom, v.x + (w - size.w) / 2, v.y + (h - size.h) / 2);
      size = { w, h };
    });

    (async () => {
      await Promise.all([
        app.init({
          background: CANVAS.cloth,
          width: Math.max(1, host.clientWidth),
          height: Math.max(1, host.clientHeight),
          antialias: true,
          resolution: window.devicePixelRatio || 1,
          autoDensity: true,
        }),
        installCanvasFonts(),
      ]);
      started = true;
      if (gone) {
        app.destroy(true);
        return;
      }
      host.appendChild(app.canvas);
      app.canvas.addEventListener("webglcontextlost", onLost);
      size = { w: host.clientWidth, h: host.clientHeight };
      const world = new Container();
      const cellLayer = new Container();
      const axis = new Container();
      const paths = new Graphics();
      const waveG = new Graphics();
      const ghost = new Container();
      const overlay = new Graphics();
      world.addChild(axis, cellLayer, paths, waveG, ghost);
      app.stage.addChild(world, overlay);
      gfx.current = {
        app, world, axis, paths, ghost, overlay,
        wave: waveG,
        cells: new CellRenderer(app.renderer, cellLayer),
      };
      observer.observe(host);
      app.ticker.add((ticker) => {
        const shown = levels.current;
        const target = live.current.levels;
        const k = Math.min(1, ticker.deltaTime * 0.22);
        let moved = false;
        for (const key of new Set([...Object.keys(shown), ...Object.keys(target)])) {
          const head = Number(key);
          const cur = shown[head] ?? 0;
          const next = target[head] ?? 0;
          if (cur === next) continue;
          moved = true;
          const v = Math.abs(next - cur) < 0.5 ? next : cur + (next - cur) * k;
          if (v === 0) delete shown[head];
          else shown[head] = v;
        }
        if (moved) gfx.current?.cells.setLevels(shown);
      });
      setReady(true);
    })();

    const typing = (e: Event) => {
      const t = e.target as HTMLElement | null;
      return Boolean(t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(t.tagName)));
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" || typing(e)) return;
      spaceHeld.current = e.type === "keydown";
      e.preventDefault();
    };
    const onBlur = () => {
      spaceHeld.current = false;
    };
    // React attaches wheel listeners as passive, which would let the page zoom along with the grid.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = host.getBoundingClientRect();
      zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0013)));
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    window.addEventListener("blur", onBlur);
    host.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      gone = true;
      clearTimeout(again);
      document.removeEventListener("visibilitychange", renew);
      setReady(false);
      observer.disconnect();
      wave.current?.cancel();
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      window.removeEventListener("blur", onBlur);
      host.removeEventListener("wheel", onWheel);
      gfx.current = null;
      if (started) app.destroy(true);
    };
  }, [epoch]);

  useEffect(() => {
    if (ready) fit(false);
  }, [ready, props.gridId, props.refit]);
  useEffect(() => {
    // A grid that grew while heads were dragged stays where it is unless it no longer fits.
    const host = hostRef.current;
    const v = view.current;
    if (!ready || !host || !fitted.current || !showAll.current) return;
    const over =
      v.x + props.width * STEP * v.zoom > host.clientWidth - 8 ||
      v.y + props.height * STEP * v.zoom > host.clientHeight - EDGE.bottom + 20;
    if (over) fit();
  }, [ready, props.width, props.height]);

  useEffect(() => {
    const g = gfx.current;
    if (!g) return;
    if (g.cells.sync(props.cells, props.width, props.height)) g.cells.setLevels(levels.current);
    g.cells.paint({ selected: new Set(props.selection), badges: props.order.badges });
    drawAxis();
  }, [ready, props.cells, props.width, props.height, props.selection, props.order]);

  useEffect(drawPaths, [ready, props.order]);
  useEffect(drawGhost, [ready, props.placing, props.cells]);

  // ---- Pointer --------------------------------------------------------------------------------

  const locate = (e: { clientX: number; clientY: number }) => {
    const r = hostRef.current!.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    const v = view.current;
    return {
      px,
      py,
      x: Math.floor((px - v.x) / v.zoom / STEP) + 1,
      y: Math.floor((py - v.y) / v.zoom / STEP) + 1,
    };
  };

  const widen = (keys: string[]) => live.current.widen(keys);

  /** Heads under an axis number, when the point is on one. */
  const lineAt = (p: ReturnType<typeof locate>, reach: number): string[] | null => {
    const { cells, width, height } = live.current;
    const v = view.current;
    const band = Math.max(STEP * v.zoom, reach);
    if (p.py < v.y && p.py > v.y - band && p.x >= 1 && p.x <= width) return keysOfLine(cells, "x", p.x);
    if (p.px < v.x && p.px > v.x - band && p.y >= 1 && p.y <= height) return keysOfLine(cells, "y", p.y);
    return null;
  };

  const pick = (keys: string[], op: "set" | "add" | "drop" | "toggle") => {
    const { selection, onSelect } = live.current;
    const have = new Set(selection);
    if (op === "toggle") op = keys.length > 0 && keys.every((k) => have.has(k)) ? "drop" : "add";
    if (op === "set") onSelect(keys);
    else if (op === "add") onSelect([...selection, ...keys.filter((k) => !have.has(k))]);
    else {
      const gone = new Set(keys);
      onSelect(selection.filter((k) => !gone.has(k)));
    }
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Keys belong to the grid again after working in a panel.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = locate(e);
    const finger = e.pointerType !== "mouse";
    pointers.current.set(e.pointerId, { x: p.px, y: p.py });
    if (pointers.current.size === 1) before.current = live.current.selection;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      if (drag.current.mode === "finger" && drag.current.started) live.current.onSelect(before.current);
      hover.current = null;
      path.current = null;
      drawGhost();
      drag.current = { mode: "none" };
      pinch.current = {
        dist: Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)),
        mx: (a.x + b.x) / 2,
        my: (a.y + b.y) / 2,
        ...view.current,
      };
      drawOverlay();
      return;
    }
    if (pinch.current) return;

    const s = live.current;
    if (e.button === 1 || e.button === 2 || spaceHeld.current || s.tool === "pan") {
      drag.current = { mode: "pan", sx: p.px, sy: p.py, panX: view.current.x, panY: view.current.y };
      return;
    }
    if (s.placing) {
      hover.current = { x: Math.max(1, p.x), y: Math.max(1, p.y) };
      drawGhost();
      if (e.button === 0) drag.current = { mode: "place", sx: p.px, sy: p.py, at: { x: p.x, y: p.y } };
      return;
    }

    // A finger has no Ctrl: taps always add to the selection, and one beside the grid clears it.
    const add = finger || e.shiftKey || e.ctrlKey || e.metaKey || s.additive;
    const line = lineAt(p, finger ? AXIS_REACH : 0);
    if (line && finger) {
      drag.current = { mode: "finger", sx: p.px, sy: p.py, x: p.px, y: p.py, at: p, tap: widen(line), picked: s.selection, started: false };
      return;
    }
    if (line) {
      pick(widen(line), e.altKey ? "drop" : add ? "toggle" : "set");
      return;
    }

    const key = keyOf(p);
    const onCell = s.cells.some((c) => c.x === p.x && c.y === p.y);
    if (onCell && finger) {
      const keys = widen([key]);
      // Heads that are already picked can be dragged; from any other head a swipe picks.
      drag.current =
        !s.locked && keys.every((k) => s.selection.includes(k))
          ? { mode: "move", sx: p.px, sy: p.py, x: p.px, y: p.py, clickKeys: keys, keys: s.selection }
          : { mode: "finger", sx: p.px, sy: p.py, x: p.px, y: p.py, at: p, tap: keys, picked: s.selection, started: false };
      return;
    }
    if (onCell && !add && !e.altKey && !s.locked) {
      const keys = widen([key]);
      const already = keys.every((k) => s.selection.includes(k));
      if (!already) s.onSelect(keys);
      drag.current = {
        mode: "move",
        sx: p.px, sy: p.py, x: p.px, y: p.py,
        clickKeys: keys,
        keys: already ? s.selection : keys,
      };
      return;
    }
    drag.current = {
      mode: "marquee",
      sx: p.px, sy: p.py, x: p.px, y: p.py,
      op: e.altKey ? "drop" : add ? "add" : "set",
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = locate(e);
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: p.px, y: p.py });
    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const s = pinch.current;
      fitted.current = false;
      const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, (s.zoom * Math.hypot(b.x - a.x, b.y - a.y)) / s.dist));
      applyView(
        zoom,
        (a.x + b.x) / 2 - ((s.mx - s.x) / s.zoom) * zoom,
        (a.y + b.y) / 2 - ((s.my - s.y) / s.zoom) * zoom
      );
      return;
    }
    if (live.current.placing) {
      hover.current = { x: Math.max(1, p.x), y: Math.max(1, p.y) };
      const d = drag.current;
      if (d.mode === "place") {
        // Half a cell of play, or a tap near an edge would become a stroke of two cells.
        const long = Math.hypot(p.px - d.sx, p.py - d.sy) >= Math.max(FINGER_SLOP, STEP * view.current.zoom * 0.5);
        if (!path.current && !long) return;
        path.current ??= [d.at];
        for (const step of [...(e.nativeEvent.getCoalescedEvents?.() ?? []), e.nativeEvent]) {
          const to = locate(step);
          if (to.x === d.at.x && to.y === d.at.y) continue;
          for (const c of lineCells(d.at, to).slice(1)) path.current = extendPath(path.current, c);
          d.at = { x: to.x, y: to.y };
        }
      }
      drawGhost();
    }
    const d = drag.current;
    if (d.mode === "pan") {
      fitted.current = false;
      applyView(view.current.zoom, d.panX + p.px - d.sx, d.panY + p.py - d.sy);
    } else if (d.mode === "finger") {
      if (!d.started && Math.hypot(p.px - d.sx, p.py - d.sy) < FINGER_SLOP) return;
      const crossed = new Set<string>(d.started ? [] : d.tap);
      const known = new Set(live.current.cells.map(keyOf));
      for (const step of [...(e.nativeEvent.getCoalescedEvents?.() ?? []), e.nativeEvent]) {
        const to = locate(step);
        const line = lineAt(to, AXIS_REACH);
        // A fast finger skips cells between two events: take the straight line between them.
        for (const k of line ?? lineCells(d.at, to).map(keyOf)) if (known.has(k)) crossed.add(k);
        d.at = to;
      }
      d.started = true;
      // Kept here and not read back: several moves can come before the screen is drawn again.
      const have = new Set(d.picked);
      const fresh = widen([...crossed]).filter((k) => !have.has(k));
      if (fresh.length > 0) {
        d.picked = [...d.picked, ...fresh];
        live.current.onSelect(d.picked);
      }
    } else if (d.mode !== "none" && d.mode !== "place") {
      d.x = p.px;
      d.y = p.py;
      drawOverlay();
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    if (pinch.current) {
      if (pointers.current.size === 0) pinch.current = null;
      return;
    }
    const d = drag.current;
    const stroke = path.current;
    drag.current = { mode: "none" };
    path.current = null;
    drawOverlay();
    if (e.type === "pointercancel") {
      drawGhost();
      return;
    }
    const s = live.current;
    const p = locate(e);
    const finger = e.pointerType !== "mouse";

    if (d.mode === "finger") {
      if (!d.started) pick(d.tap, "toggle");
      return;
    }

    if (d.mode === "place") {
      // A finger leaves the glass: nothing hovers there any more.
      if (finger) hover.current = null;
      if (stroke) s.onStamp(s.stamp(stroke));
      else if (s.placing && p.x >= 1 && p.y >= 1) s.onPlace(p.x, p.y);
      drawGhost();
      return;
    }
    if (d.mode === "none") return;
    if (d.mode === "move") {
      d.x = p.px;
      d.y = p.py;
      const { dx, dy } = shiftOf(d);
      if (dx !== 0 || dy !== 0) s.onMove(dx, dy);
      else if (finger) {
        if (Math.hypot(p.px - d.sx, p.py - d.sy) < FINGER_SLOP) pick(d.clickKeys, "drop");
      }
      // A plain click on one head of a larger selection leaves just that head.
      else if (Math.hypot(p.px - d.sx, p.py - d.sy) < 5 && d.keys.length > d.clickKeys.length) s.onSelect(d.clickKeys);
      return;
    }
    if (d.mode !== "marquee") return;
    if (Math.hypot(p.px - d.sx, p.py - d.sy) < (finger ? FINGER_SLOP : 6)) {
      const hit = s.cells.some((c) => c.x === p.x && c.y === p.y);
      if (hit) pick(widen([keyOf(p)]), d.op === "add" ? "toggle" : d.op);
      else if (d.op === "set" || finger) s.onSelect([]);
      return;
    }
    const v = view.current;
    const x1 = (Math.min(d.sx, p.px) - v.x) / v.zoom;
    const y1 = (Math.min(d.sy, p.py) - v.y) / v.zoom;
    const x2 = (Math.max(d.sx, p.px) - v.x) / v.zoom;
    const y2 = (Math.max(d.sy, p.py) - v.y) / v.zoom;
    const hits = s.cells
      .filter((c) => {
        const cx = (c.x - 1) * STEP;
        const cy = (c.y - 1) * STEP;
        return cx + CELL_SIZE >= x1 && cx <= x2 && cy + CELL_SIZE >= y1 && cy <= y2;
      })
      .sort(byReading)
      .map(keyOf);
    pick(widen(hits), d.op);
  };

  const cursor = props.placing ? "crosshair" : props.tool === "pan" ? "grab" : "default";
  return (
    <div
      ref={hostRef}
      className="stage"
      style={{ cursor }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onPointerLeave={() => {
        hover.current = null;
        drawGhost();
      }}
      onContextMenu={(e) => e.preventDefault()}
    />
  );
});
Stage.displayName = "Stage";
