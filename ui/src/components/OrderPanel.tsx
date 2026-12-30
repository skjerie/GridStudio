import React, { useEffect, useState } from "react";
import type { AppModel } from "../state/useApp";
import type { OrderMode, SegmentDef, SegmentDirection, SegmentPresetKind } from "../types";
import { flipOrderMode, getOrderModeLabel } from "../utils/geometryOrder";
import { groupStateOf } from "../utils/groupPlan";
import { flipSegmentDirection, getSegmentOrderedCells } from "../utils/segmentOrder";
import { Button, Field, Section, Segmented, Stepper } from "./controls";
import { OrderGlyph } from "./Glyphs";
import { IconChevronLeft, IconChevronRight, IconFlip, IconPlay, IconRecord, IconRefresh, IconTrash } from "./Icons";

const MODES: { title: string; modes: OrderMode[] }[] = [
  { title: "По рядам и столбцам", modes: ["selection", "rows_lr", "rows_rl", "cols_tb", "cols_bt", "snake_x", "snake_y", "odd_even", "random_geo"] },
  { title: "Волной", modes: ["x_asc", "x_desc", "y_asc", "y_desc"] },
  { title: "От центра и к центру", modes: ["center_out", "edges_in", "center_out_x", "center_in_x", "center_out_y", "center_in_y", "center_out_portal", "center_in_portal"] },
  { title: "Фигурами", modes: ["radial_out", "radial_in", "box_out", "box_in", "diamond_out", "diamond_in", "spiral_out", "spiral_in", "clock_cw", "clock_ccw"] },
  { title: "Наискосок", modes: ["diag_tl_br", "diag_tr_bl", "diag_bl_tr", "diag_br_tl", "v_wave_down", "v_wave_up", "checkerboard", "cross_x"] },
];

const PRESETS: { value: SegmentPresetKind; label: string }[] = [
  { value: "contour_lr", label: "Контур слева" },
  { value: "contour_rl", label: "Контур справа" },
  { value: "portal_center_out", label: "Портал из центра" },
  { value: "portal_center_in", label: "Портал к центру" },
  { value: "legs_alt", label: "Стойки через одну" },
  { value: "from_groups", label: "По группам" },
];

const DIRECTIONS: { value: SegmentDirection; label: string; title: string }[] = [
  { value: "lr", label: "→", title: "Вправо" },
  { value: "rl", label: "←", title: "Влево" },
  { value: "tb", label: "↓", title: "Вниз" },
  { value: "bt", label: "↑", title: "Вверх" },
  { value: "center_out", label: "↔", title: "Из центра" },
  { value: "center_in", label: "⇥⇤", title: "К центру" },
];

export const OrderPanel: React.FC<{ app: AppModel; onPlay: () => void }> = ({ app, onPlay }) => {
  const { segments } = app;
  return (
    <>
      <Segmented
        wide
        label="Вид порядка"
        value={app.orderSource}
        onChange={app.setOrderSource}
        options={[
          { value: "waves", label: "Волна" },
          { value: "segments", label: `Маршрут${segments.length ? ` (${segments.length})` : ""}` },
        ]}
      />
      <div className="row even">
        <Button icon={<IconPlay />} disabled={app.order.ranks.size < 2} onClick={onPlay}>
          Проиграть
        </Button>
        {app.orderSource === "waves" ? (
          <>
            <Button icon={<IconFlip />} disabled={flipOrderMode(app.mode) === app.mode} onClick={() => app.setMode(flipOrderMode(app.mode))}>
              Наоборот
            </Button>
            {app.mode === "random_geo" && <Button icon={<IconRefresh />} onClick={app.reroll}>Ещё раз</Button>}
          </>
        ) : (
          <Button
            icon={<IconFlip />}
            disabled={segments.length === 0}
            onClick={() =>
              app.setSegments("Маршрут наоборот", (l) =>
                [...l].reverse().map((s) => ({ ...s, direction: flipSegmentDirection(s.direction) }))
              )
            }
          >
            Наоборот
          </Button>
        )}
        <Button tone="quiet" disabled={app.tab.cells.length === 0} onClick={app.saveSelection}>
          Сохранить
        </Button>
      </div>
      {app.orderSource === "waves" ? <Waves app={app} /> : <Route app={app} />}
    </>
  );
};

const Waves: React.FC<{ app: AppModel }> = ({ app }) => (
  <>
    {app.picked.length === 0 && <p className="empty-note">Выдели приборы, и номера порядка появятся прямо на них.</p>}
    {MODES.map((g) => (
      <Section key={g.title} title={g.title}>
        <div className="mode-grid">
          {g.modes.map((m) => (
            <button key={m} type="button" className="mode-tile" aria-pressed={app.mode === m} onClick={() => app.setMode(m)}>
              <OrderGlyph mode={m} />
              <span>{getOrderModeLabel(m)}</span>
            </button>
          ))}
        </div>
      </Section>
    ))}
    <Steps app={app} />
  </>
);

/** Blocks, groups and wings: walk through the parts of a selection with "next" and "back". */
const Steps: React.FC<{ app: AppModel }> = ({ app }) => {
  const [blocks, setBlocks] = useState(1);
  const [groups, setGroups] = useState(2);
  const [wings, setWings] = useState(1);
  const [walk, setWalk] = useState<{ base: string[]; at: number; shown: string } | null>(null);

  // A selection made by hand ends the walk; the next one starts from it.
  const current = app.selection.join(" ");
  useEffect(() => {
    if (walk && walk.shown !== current) setWalk(null);
  }, [current]);

  const base = walk?.base ?? (app.picked.length > 1 ? app.selection : []);
  const parts = app.split(blocks, groups, wings, base);
  const go = (at: number) => {
    if (parts.length === 0) return;
    const i = ((at % parts.length) + parts.length) % parts.length;
    const keys = parts[i].map((c) => `${c.x},${c.y}`);
    setWalk({ base, at: i, shown: keys.join(" ") });
    app.setSelection(keys);
  };
  return (
    <Section title="Шаги по частям">
      <Field label="Блоки" hint="по сколько соседей"><Stepper label="Блоки" min={1} max={99} value={blocks} onChange={setBlocks} /></Field>
      <Field label="Группы" hint="через сколько"><Stepper label="Группы" min={1} max={99} value={groups} onChange={setGroups} /></Field>
      <Field label="Крылья" hint="зеркальных частей"><Stepper label="Крылья" min={1} max={16} value={wings} onChange={setWings} /></Field>
      <div className="row">
        <Button icon={<IconChevronLeft />} aria-label="Предыдущая часть" disabled={parts.length < 2} onClick={() => go((walk?.at ?? 0) - 1)} />
        <output className="step-count">{walk ? `${walk.at + 1} из ${parts.length}` : `частей: ${parts.length}`}</output>
        <Button icon={<IconChevronRight />} aria-label="Следующая часть" disabled={parts.length < 2} onClick={() => go(walk ? walk.at + 1 : 0)} />
        {walk && <Button tone="quiet" onClick={() => app.setSelection(base.length ? base : app.tab.cells.map((c) => `${c.x},${c.y}`))}>Все</Button>}
      </div>
    </Section>
  );
};

const GROUP_NOTES = {
  ok: "Нажми, чтобы поменять номер группы",
  missing: "На пульте эта группа пустая. Нажми и впиши верный номер или запиши участок заново",
  reordered: "Порядок здесь уже не тот, что записан в группе. Запиши участок заново",
};

/** The group a stretch is recorded in; a tap turns the number into a field. */
const SegmentGroup: React.FC<{ app: AppModel; segment: SegmentDef }> = ({ app, segment }) => {
  const [open, setOpen] = useState(false);
  const id = segment.groupId ?? 0;
  const heads = getSegmentOrderedCells(app.tab.cells, segment).map((c) => c.headNo);
  const state = id ? groupStateOf(id, heads, app.known, app.link.groups) : "ok";
  if (open) {
    return (
      <input
        className="input segment-group-input"
        inputMode="numeric"
        autoFocus
        aria-label={`Номер группы, ${segment.name}`}
        defaultValue={id || ""}
        onFocus={(e) => e.target.select()}
        onBlur={(e) => {
          const n = parseInt(e.target.value, 10) || 0;
          if (n !== id) app.bindSegment(segment.id, n);
          setOpen(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            e.currentTarget.value = String(id);
            e.currentTarget.blur();
          }
        }}
      />
    );
  }
  return (
    <button type="button" className="segment-group" data-state={state} title={GROUP_NOTES[state]} onClick={() => setOpen(true)}>
      {id ? `группа ${id}` : "без группы"}
      {state !== "ok" && <b>{state === "missing" ? "пустая" : "другой порядок"}</b>}
    </button>
  );
};

const Route: React.FC<{ app: AppModel }> = ({ app }) => {
  const { segments, setSegments } = app;
  const move = (i: number, by: number) =>
    setSegments("Порядок участков", (l) => {
      const n = [...l];
      const [s] = n.splice(i, 1);
      n.splice(i + by, 0, s);
      return n;
    });
  return (
    <>
      <Section title="Разложить на участки">
        <div className="chips">
          {PRESETS.map((p) => (
            <button key={p.value} type="button" className="chip" disabled={app.tab.cells.length === 0 || (p.value === "from_groups" && app.known.size === 0)} onClick={() => app.presetSegments(p.value)}>
              {p.label}
            </button>
          ))}
        </div>
      </Section>
      <Section
        title="Участки"
        action={<Button tone="quiet" disabled={app.picked.length === 0} onClick={app.addSegment}>Добавить выделенное</Button>}
      >
        {segments.length === 0 && <p className="empty-note">Участок – это ферма или ряд со своим направлением. Свет пройдёт их по очереди.</p>}
        <ol className="segments">
          {segments.map((s, i) => (
            <li key={s.id} aria-current={app.activeSegment === s.id || undefined} style={{ "--seg": `#${(s.color ?? 0x5cc8e0).toString(16).padStart(6, "0")}` } as React.CSSProperties}>
              <button
                type="button"
                className="segment-name"
                onClick={() => {
                  app.setActiveSegment(s.id);
                  app.setSelection(s.cellKeys);
                }}
              >
                {s.name}
              </button>
              <SegmentGroup key={s.groupId ?? 0} app={app} segment={s} />
              <Button tone="quiet" icon={<span aria-hidden="true">↑</span>} aria-label="Раньше" disabled={i === 0} onClick={() => move(i, -1)} />
              <Button tone="quiet" icon={<span aria-hidden="true">↓</span>} aria-label="Позже" disabled={i === segments.length - 1} onClick={() => move(i, 1)} />
              <Button tone="quiet" className="rec-ink" icon={<IconRecord />} aria-label={`Записать «${s.name}» в группу`} title="Записать в группу MagicQ" onClick={() => app.recordSegments([s.id])} />
              <Button tone="quiet" icon={<IconTrash />} aria-label={`Удалить «${s.name}»`} onClick={() => setSegments("Удалить участок", (l) => l.filter((x) => x.id !== s.id))} />
              <Segmented
                wide
                label={`Направление, ${s.name}`}
                value={s.direction}
                options={DIRECTIONS}
                onChange={(direction) => setSegments("Направление", (l) => l.map((x) => (x.id === s.id ? { ...x, direction } : x)))}
              />
            </li>
          ))}
        </ol>
        {segments.length > 1 && (
          <div className="row">
            <Button tone="rec" icon={<IconRecord />} onClick={() => app.recordSegments()}>Записать все участки</Button>
            <Button tone="quiet" onClick={() => setSegments("Убрать участки", () => [])}>Убрать все</Button>
          </div>
        )}
      </Section>
    </>
  );
};
