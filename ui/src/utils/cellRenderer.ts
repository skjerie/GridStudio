/**
 * GPU-first renderer of the grid.
 *
 * Every cell owns a few pooled sprites that share a handful of pre-baked white textures; a state change is a
 * property write (tint / alpha / visible). The cost grows with the number of CHANGED cells, not with the grid.
 *
 * Look: an unlit fixture is a matte plate tinted with its gel, a selected one is a lit lamp. A multi-element
 * fixture is one body: neighbouring elements are joined, the first carries the head number.
 */
import { BitmapText, Container, Graphics, Rectangle, Sprite, Texture, type Renderer } from "pixi.js";
import type { GridCell } from "../types";
import { FONT_NUM, FONT_SMALL } from "./canvasFonts";
import { getModelColorNumber, modelOfCell } from "./fixtureColors";

export const CELL_SIZE = 54;
export const CELL_GAP = 6;
export const STEP = CELL_SIZE + CELL_GAP;

/** Below this zoom the labels are an unreadable smudge: hide them (saves the whole text pass). */
const LABEL_MIN_ZOOM = 0.3;
const RADIUS = 7;

export const CANVAS = {
  cloth: 0x191b1e,
  slot: 0x1f2225,
  plate: 0x3a3f45,
  text: 0xe4e8ea,
  textQuiet: 0xa4abb2,
  lamp: 0xffd89a,
  lampText: 0x2b1e0a,
  lampTextQuiet: 0x735628,
  missing: 0x5a2529,
  order: 0x5cc8e0,
  badgeText: 0x10181b,
};

export function mix(a: number, b: number, t: number): number {
  const ch = (s: number) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t) << s;
  return ch(16) | ch(8) | ch(0);
}

export interface CellPaint {
  selected: ReadonlySet<string>;
  badges: ReadonlyMap<string, { text: string; color: number }>;
}

interface CellView {
  cell: GridCell;
  key: string;
  px: number;
  py: number;
  gel: number;
  plateTint: number;
  /** Fillers towards the next element of the same fixture; the neighbour's key decides how they are lit. */
  joints: { sprite: Sprite; to: string; selected: boolean }[];
  plate: Sprite;
  glow: Sprite;
  strip: Sprite;
  meter: Sprite;
  title: BitmapText;
  sub: BitmapText | null;
  pill: Sprite;
  pillText: BitmapText;
  main: boolean;
  selected: boolean | null;
  badge: string;
  live: number;
  /** Bright enough that only dark text reads on it. */
  bright: boolean;
}

type Tex = Record<"plate" | "strip" | "pill" | "pillWide", Texture>;

function bake(renderer: Renderer, draw: (g: Graphics) => void, w: number, h: number): Texture {
  const g = new Graphics();
  draw(g);
  const tex = renderer.generateTexture({
    target: g,
    frame: new Rectangle(0, 0, w, h),
    resolution: Math.min(3, Math.max(2, (globalThis.devicePixelRatio || 1) * 1.5)),
    antialias: true,
  });
  g.destroy();
  return tex;
}

const LAYERS = ["joint", "plate", "glow", "strip", "meter", "title", "sub", "pill", "pillText"] as const;
type LayerName = (typeof LAYERS)[number];
const TEXT_LAYERS: LayerName[] = ["title", "sub", "pillText", "pill"];
const STRIP_W = CELL_SIZE - 12;

export class CellRenderer {
  private tex: Tex;
  private layers = {} as Record<LayerName, Container>;
  private slots = new Graphics();
  private views: CellView[] = [];
  private sig = "";
  private labelsOn = true;

  constructor(renderer: Renderer, parent: Container) {
    const C = CELL_SIZE;
    this.tex = {
      plate: bake(renderer, (g) => g.roundRect(0, 0, C, C, RADIUS).fill({ color: 0xffffff }), C, C),
      strip: bake(renderer, (g) => g.roundRect(0, 0, STRIP_W, 3, 1.5).fill({ color: 0xffffff }), STRIP_W, 3),
      pill: bake(renderer, (g) => g.roundRect(0, 0, 17, 15, 5).fill({ color: 0xffffff }), 17, 15),
      pillWide: bake(renderer, (g) => g.roundRect(0, 0, 25, 15, 5).fill({ color: 0xffffff }), 25, 15),
    };
    parent.addChild(this.slots);
    for (const name of LAYERS) {
      this.layers[name] = new Container();
      parent.addChild(this.layers[name]);
    }
  }

  /** Rebuilds the pool only when the cells or the grid size really changed, never on selection. */
  sync(cells: readonly GridCell[], w: number, h: number): boolean {
    const sig = `${w}x${h}|${cells
      .map((c) => `${c.x},${c.y},${c.headNo}.${c.elementNo},${c.dmx},${c.missing ? 1 : 0},${getModelColorNumber(modelOfCell(c))}`)
      .join(";")}`;
    if (sig === this.sig) return false;
    this.sig = sig;
    this.rebuild(cells, w, h);
    return true;
  }

  private sprite(layer: LayerName, tex: Texture, x: number, y: number): Sprite {
    const s = new Sprite(tex);
    s.position.set(x, y);
    this.layers[layer].addChild(s);
    return s;
  }

  private label(layer: LayerName, text: string, size: number, x: number, y: number, small = false): BitmapText {
    const t = new BitmapText({
      text,
      style: { fontFamily: small ? FONT_SMALL : FONT_NUM, fontSize: size, fill: 0xffffff },
    });
    t.anchor.set(0.5, 0.5);
    t.position.set(x, y);
    this.layers[layer].addChild(t);
    return t;
  }

  private rebuild(cells: readonly GridCell[], w: number, h: number) {
    for (const c of Object.values(this.layers)) for (const ch of c.removeChildren()) ch.destroy();
    this.views = [];

    const at = new Map(cells.map((c) => [`${c.x},${c.y}`, c]));
    this.slots.clear();
    for (let y = 1; y <= h; y++) {
      for (let x = 1; x <= w; x++) {
        if (!at.has(`${x},${y}`)) this.slots.roundRect((x - 1) * STEP, (y - 1) * STEP, CELL_SIZE, CELL_SIZE, RADIUS);
      }
    }
    this.slots.fill({ color: CANVAS.slot });

    const first = new Map<number, number>();
    for (const c of cells) first.set(c.headNo, Math.min(first.get(c.headNo) ?? Infinity, c.elementNo));

    for (const cell of cells) {
      const px = (cell.x - 1) * STEP;
      const py = (cell.y - 1) * STEP;
      const mid = px + CELL_SIZE / 2;
      const gel = getModelColorNumber(modelOfCell(cell));
      const plateTint = cell.missing ? CANVAS.missing : mix(CANVAS.plate, gel, 0.2);

      const joints: CellView["joints"] = [];
      if (cell.elementNo > 0) {
        for (const [dx, dy] of [
          [1, 0],
          [0, 1],
        ]) {
          const to = `${cell.x + dx},${cell.y + dy}`;
          const n = at.get(to);
          if (!n || n.headNo !== cell.headNo) continue;
          const s = this.sprite("joint", Texture.WHITE, px + dx * (CELL_SIZE - RADIUS), py + dy * (CELL_SIZE - RADIUS));
          s.width = dx ? CELL_GAP + RADIUS * 2 : CELL_SIZE;
          s.height = dy ? CELL_GAP + RADIUS * 2 : CELL_SIZE;
          joints.push({ sprite: s, to, selected: false });
        }
      }

      const plate = this.sprite("plate", this.tex.plate, px, py);
      const glow = this.sprite("glow", this.tex.plate, px, py);
      glow.tint = mix(gel, 0xffffff, 0.25);
      glow.visible = false;
      const strip = this.sprite("strip", this.tex.strip, px + 6, py + CELL_SIZE - 7);
      const meter = this.sprite("meter", this.tex.strip, px + 6, py + CELL_SIZE - 7);
      meter.visible = false;

      const main = cell.elementNo === 0 || first.get(cell.headNo) === cell.elementNo;
      const text = main ? String(cell.headNo) : String(cell.elementNo);
      const caption = cell.missing ? "нет в патче" : cell.elementNo > 0 ? (main ? `.${cell.elementNo}` : "") : cell.dmx;
      const title = this.label("title", text, main ? (text.length > 3 ? 18 : 21) : 15, mid, py + (caption ? 21 : 24));
      const sub = caption ? this.label("sub", caption, cell.missing ? 9 : 11, mid, py + 37, true) : null;

      const pill = this.sprite("pill", this.tex.pill, 0, 0);
      pill.visible = false;
      const pillText = this.label("pillText", "0", 12, 0, 0);
      pillText.style.fill = CANVAS.badgeText;
      pillText.visible = false;

      this.views.push({
        cell, key: `${cell.x},${cell.y}`, px, py, gel, plateTint, joints, plate, glow, strip, meter,
        title, sub, pill, pillText, main, selected: null, badge: "", live: 0, bright: false,
      });
    }
    this.showLabels(this.labelsOn);
  }

  /** Applies selection and order numbers; touches only sprites whose state changed. */
  paint({ selected, badges }: CellPaint) {
    for (const v of this.views) {
      const isSel = selected.has(v.key);
      for (const j of v.joints) j.selected = isSel && selected.has(j.to);

      if (isSel !== v.selected) {
        v.selected = isSel;
        v.plate.tint = isSel ? CANVAS.lamp : v.plateTint;
        v.strip.tint = isSel ? mix(v.gel, 0x000000, 0.25) : v.gel;
        this.ink(v);
        this.light(v);
      } else if (v.joints.length > 0) this.join(v);

      const badge = badges.get(v.key);
      const sig = badge ? `${badge.text}|${badge.color}` : "";
      if (sig === v.badge) continue;
      v.badge = sig;
      v.pill.visible = v.pillText.visible = Boolean(badge);
      if (badge) {
        const wide = badge.text.length > 2;
        const bw = wide ? 25 : 17;
        v.pill.texture = wide ? this.tex.pillWide : this.tex.pill;
        v.pill.tint = badge.color;
        v.pill.position.set(v.px + CELL_SIZE - bw + 3, v.py - 3);
        v.pillText.text = badge.text;
        v.pillText.position.set(v.px + CELL_SIZE - bw / 2 + 3, v.py + 4.5);
      }
    }
  }

  private ink(v: CellView) {
    const dark = v.selected || v.bright;
    v.title.style.fill = dark ? CANVAS.lampText : v.main ? CANVAS.text : CANVAS.textQuiet;
    if (v.sub) v.sub.style.fill = v.selected ? CANVAS.lampTextQuiet : v.bright ? CANVAS.lampText : CANVAS.textQuiet;
  }

  private join(v: CellView) {
    const body = v.glow.visible ? mix(v.plateTint, v.glow.tint as number, v.glow.alpha) : v.plateTint;
    for (const j of v.joints) j.sprite.tint = j.selected ? CANVAS.lamp : body;
  }

  private light(v: CellView) {
    const n = v.live / 100;
    v.glow.visible = !v.selected && n > 0.005;
    v.glow.alpha = 0.1 + n * 0.62;
    v.meter.visible = n > 0.005;
    v.meter.tint = v.selected ? CANVAS.lampText : 0xffffff;
    v.meter.width = Math.max(3, STRIP_W * n);
    // Two thresholds, so that a head breathing around the limit does not flicker.
    const bright = v.live > (v.bright ? 48 : 56);
    if (bright !== v.bright) {
      v.bright = bright;
      this.ink(v);
    }
    this.join(v);
  }

  /** `levels`: smoothed intensity 0..100 per head. */
  setLevels(levels: Readonly<Record<number, number>>) {
    for (const v of this.views) {
      const next = levels[v.cell.headNo] ?? 0;
      if (Math.abs(next - v.live) < 0.05 && !(next === 0 && v.live > 0)) continue;
      v.live = next;
      this.light(v);
    }
  }

  setZoom(z: number) {
    const on = z >= LABEL_MIN_ZOOM;
    if (on !== this.labelsOn) this.showLabels(on);
  }

  private showLabels(on: boolean) {
    this.labelsOn = on;
    for (const n of TEXT_LAYERS) this.layers[n].visible = on;
  }

  destroy() {
    for (const c of Object.values(this.layers)) c.destroy({ children: true });
    this.slots.destroy();
    for (const t of Object.values(this.tex)) t.destroy(true);
    this.views = [];
  }
}
