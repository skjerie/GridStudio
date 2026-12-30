import React, { useMemo, useRef, useState } from "react";
import type { PlaceBy } from "../state/useApp";
import type { GridCell, PatchHead } from "../types";
import { getModelColorCss, getModelKey } from "../utils/fixtureColors";
import { headRange, swipePick } from "../utils/listPick";
import { Button, Stepper, WholeChoice } from "./controls";
import { IconRefresh } from "./Icons";

interface PatchDrawerProps {
  patch: PatchHead[];
  cells: GridCell[];
  selected: string[];
  busy: boolean;
  onLoad: () => void;
  /** Lights heads that already stand on the grid. */
  onFind: (heads: number[]) => void;
  onPlace: (heads: PatchHead[], by: PlaceBy) => void;
  /** Heads are being carried from the list by the pointer. */
  onCarry: (clientX: number, clientY: number) => void;
  /** False when they were let go outside the grid. */
  onDrop: (clientX: number, clientY: number) => boolean;
  onDragEnd: () => void;
  onElementCount: (model: string, count: number) => void;
  /** Multi-element fixtures go down as one cell. */
  whole: boolean;
  onWhole: (whole: boolean) => void;
}

/** The rig: every fixture is a small key. Dark keys are already on the grid, lit ones are picked for placing. */
export const PatchDrawer: React.FC<PatchDrawerProps> = React.memo((props) => {
  const { patch, cells, selected, onFind, onPlace } = props;
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<number[]>([]);
  const [onlyFree, setOnlyFree] = useState(false);
  const anchor = useRef<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const placed = useMemo(() => new Set(cells.map((c) => c.headNo)), [cells]);
  const placedCount = useMemo(() => new Set(patch.filter((h) => placed.has(h.headNo)).map((h) => h.headNo)).size, [patch, placed]);
  const onGridSelected = useMemo(() => {
    const sel = new Set(selected);
    return new Set(cells.filter((c) => sel.has(`${c.x},${c.y}`)).map((c) => c.headNo));
  }, [cells, selected]);

  const models = useMemo(() => {
    const q = query.trim().toLowerCase();
    const span = headRange(q);
    const map = new Map<string, PatchHead[]>();
    for (const h of patch) {
      if (onlyFree && placed.has(h.headNo)) continue;
      const model = getModelKey(h.name, h.type);
      if (span ? h.headNo < span[0] || h.headNo > span[1] : q && !String(h.headNo).startsWith(q) && !h.dmx.toLowerCase().includes(q) && !model.toLowerCase().includes(q)) continue;
      const list = map.get(model);
      if (list) list.push(h);
      else map.set(model, [h]);
    }
    return [...map.entries()].map(([model, heads]) => ({ model, heads, color: getModelColorCss(model) }));
  }, [patch, query, onlyFree, placed]);

  const visible = useMemo(() => models.flatMap((m) => m.heads), [models]);
  const byNo = useMemo(() => new Map(patch.map((h) => [h.headNo, h])), [patch]);
  const pickedSet = new Set(picked);
  const headsOf = (nos: number[]) => nos.map((n) => byNo.get(n)).filter((h): h is PatchHead => Boolean(h));

  /** Heads that already stand on the grid light up there; letting them go puts them out again. */
  const change = (next: number[]) => {
    setPicked(next);
    const standing = next.filter((n) => placed.has(n));
    if (standing.length > 0 || picked.some((n) => placed.has(n))) onFind(standing);
  };

  const tap = (no: number, range: boolean) => {
    if (range && anchor.current !== null) {
      change(swipePick(visible.map((v) => v.headNo), picked, anchor.current, no));
      return;
    }
    anchor.current = no;
    change(pickedSet.has(no) ? picked.filter((n) => n !== no) : [...picked, no]);
  };

  /**
   * One gesture for the mouse and the finger. Within the list it picks everything between where it began and where
   * it is; carried over to the grid it puts heads down. The list still scrolls: the browser keeps the vertical
   * swipes for itself, so whatever reaches us began sideways.
   */
  const press = (e: React.PointerEvent<HTMLButtonElement>, no: number) => {
    if (e.button !== 0) return;
    const list = listRef.current!;
    const drawer = list.closest(".drawer")!;
    const id = e.pointerId;
    const start = { x: e.clientX, y: e.clientY };
    const base = picked;
    const wasPicked = pickedSet.has(no);
    const order = visible.map((v) => v.headNo);
    const spot = { ...start };
    let range = base;
    let state: "tap" | "pick" | "carry" = "tap";
    let edge = 0;

    const extend = () => {
      const key = document.elementFromPoint(spot.x, spot.y)?.closest<HTMLElement>("[data-head]");
      if (!key || wasPicked) return;
      range = swipePick(order, base, no, Number(key.dataset.head));
      setPicked(range);
    };
    const scroll = () => {
      const r = list.getBoundingClientRect();
      const by = spot.y < r.top + 36 ? spot.y - r.top - 36 : spot.y > r.bottom - 36 ? spot.y - r.bottom + 36 : 0;
      if (state === "pick" && by !== 0) {
        list.scrollTop += Math.max(-14, Math.min(14, by * 0.35));
        extend();
      }
      edge = requestAnimationFrame(scroll);
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      spot.x = ev.clientX;
      spot.y = ev.clientY;
      if (state === "tap") {
        const finger = ev.pointerType !== "mouse";
        const dx = Math.abs(spot.x - start.x);
        const dy = Math.abs(spot.y - start.y);
        if (Math.hypot(dx, dy) < (finger ? 9 : 5) || (finger && dy > dx)) return;
        state = "pick";
        edge = requestAnimationFrame(scroll);
      }
      if (state === "pick" && spot.x > drawer.getBoundingClientRect().right) {
        // Leaving the list with a head that was not picked takes just that head along.
        state = "carry";
        setPicked(base);
        onPlace(headsOf(wasPicked ? base : [no]), "same");
      }
      if (state === "carry") props.onCarry(spot.x, spot.y);
      else extend();
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      cancelAnimationFrame(edge);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      const done = ev.type === "pointerup";
      if (state === "tap") {
        if (done) tap(no, ev.shiftKey);
      } else if (state === "pick") {
        anchor.current = no;
        change(done ? range : base);
      } else if (done && props.onDrop(ev.clientX, ev.clientY)) setPicked([]);
      else props.onDragEnd();
    };
    // A finger holds on to the key it touched; let go, or the key under it would never be found.
    if (e.currentTarget.hasPointerCapture(id)) e.currentTarget.releasePointerCapture(id);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };

  const take = (heads: PatchHead[], by: PlaceBy) => {
    if (heads.length === 0) return;
    onPlace(heads, by);
    setPicked([]);
  };

  return (
    <aside className="drawer" aria-label="Приборы">
      <header>
        <h2>Приборы</h2>
        <span className="count" title="Стоит на сетке, из всех">{patch.length > 0 && `${placedCount} из ${patch.length}`}</span>
        <Button tone="quiet" icon={<IconRefresh />} disabled={props.busy} title="Обновить патч из MagicQ" aria-label="Обновить патч из MagicQ" onClick={props.onLoad} />
      </header>
      {patch.length > 0 && (
        <div className="row">
          <input className="input" type="search" placeholder="Номер или 12-40" aria-label="Поиск прибора" value={query} onChange={(e) => setQuery(e.target.value)} />
          <Button on={onlyFree} title="Показать только те, которых ещё нет на сетке" onClick={() => setOnlyFree(!onlyFree)}>Свободные</Button>
        </div>
      )}
      <div className="drawer-list" ref={listRef}>
        {patch.length === 0 ? (
          <div className="drawer-empty">
            <p>Патч ещё не загружен.</p>
            <Button tone="lamp" disabled={props.busy} onClick={props.onLoad}>Загрузить из MagicQ</Button>
          </div>
        ) : models.length === 0 ? (
          <p className="empty-note">{onlyFree && !query ? "Все приборы уже на сетке." : "Ничего не нашлось."}</p>
        ) : (
          models.map(({ model, heads, color }) => {
            const free = heads.filter((h) => !placed.has(h.headNo));
            const pool = (free.length > 0 ? free : heads).map((h) => h.headNo);
            const all = pool.every((n) => pickedSet.has(n));
            const count = Math.max(...heads.map((h) => h.elementCount ?? 1));
            return (
              <section key={model} className="model" style={{ "--gel": color } as React.CSSProperties}>
                <header>
                  <h3 title={model}>{model}</h3>
                  <Button
                    tone="quiet"
                    title={free.length > 0 ? "Приборы этой модели, которых ещё нет на сетке" : "Все приборы этой модели"}
                    onClick={() => change(all ? picked.filter((n) => !pool.includes(n)) : [...picked, ...pool.filter((n) => !pickedSet.has(n))])}
                  >
                    {all ? "Снять" : free.length > 0 ? `Выбрать ${pool.length}` : "Выбрать все"}
                  </Button>
                </header>
                <div className="model-elements">
                  <span>{count === 1 && heads.some((h) => h.multiElement) ? "Секций? Пульт не сказал" : count > 1 ? "Мульти, секций" : "Секций"}</span>
                  <Stepper label={`Секций, ${model}`} min={1} max={128} value={count} onChange={(n) => props.onElementCount(model, n)} />
                </div>
                {count > 1 && (
                  <div className="model-elements">
                    <span>Ставить</span>
                    <WholeChoice whole={props.whole} sections={count} onChange={props.onWhole} />
                  </div>
                )}
                <div className="head-keys">
                  {heads.map((h) => (
                    <button
                      key={`${h.headNo}#${h.dmx}`}
                      type="button"
                      className={`head-key ${placed.has(h.headNo) ? "is-placed" : ""} ${onGridSelected.has(h.headNo) ? "is-lit" : ""}`}
                      aria-pressed={pickedSet.has(h.headNo)}
                      title={`${h.headNo} ${model}\n${h.dmx}${placed.has(h.headNo) ? "\nуже на сетке" : ""}`}
                      data-head={h.headNo}
                      onPointerDown={(e) => press(e, h.headNo)}
                      onClick={(e) => e.detail === 0 && tap(h.headNo, e.shiftKey)}
                      onDoubleClick={() => take([h], "same")}
                    >
                      {h.headNo}
                    </button>
                  ))}
                </div>
              </section>
            );
          })
        )}
      </div>
      {/* Also while others are in hand: these simply take their place. */}
      {picked.length > 0 && (
        <footer>
          <p>
            Поставить <b>{picked.length}</b>
            <Button tone="quiet" onClick={() => change([])}>Сбросить</Button>
          </p>
          <Button tone="lamp" icon={<span aria-hidden="true">→</span>} onClick={() => take(headsOf(picked), "horizontal")}>В ряд</Button>
          <Button tone="lamp" icon={<span aria-hidden="true">↓</span>} onClick={() => take(headsOf(picked), "vertical")}>В столбец</Button>
          <Button title="Каждый щелчок ставит следующий прибор" onClick={() => take(headsOf(picked), "cells")}>По клеткам</Button>
        </footer>
      )}
    </aside>
  );
});
PatchDrawer.displayName = "PatchDrawer";
