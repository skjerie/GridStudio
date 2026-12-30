import React, { useState } from "react";
import type { AppModel } from "../state/useApp";
import { MAX_GRID } from "../utils/gridOps";
import { pushTargetOf } from "../utils/liveLink";
import { headsWord } from "../utils/plural";
import { SHAPE_OPTIONS } from "../utils/shapeLayouts";
import { Button, Field, Section, Segmented, Stepper, Toggle } from "./controls";
import { ShapeGlyph } from "./Glyphs";

/** How heads are laid in rows. The same settings drive the preview under the pointer while placing. */
export const LayoutFields: React.FC<{ app: AppModel }> = ({ app }) => {
  const { layout, setLayout } = app;
  return (
    <>
      <Field label="Заполнять">
        <Segmented
          label="Заполнять"
          value={layout.axis}
          onChange={(axis) => setLayout({ axis })}
          options={[
            { value: "horizontal", label: "рядами" },
            { value: "vertical", label: "столбцами" },
          ]}
        />
      </Field>
      <Field label={layout.axis === "horizontal" ? "Приборов в ряду" : "Приборов в столбце"}>
        <Stepper label="Приборов в линии" zero="авто" value={layout.perLine} max={128} onChange={(perLine) => setLayout({ perLine })} />
      </Field>
      <Field label="Пусто между приборами">
        <Stepper label="Пусто между приборами" value={layout.itemGap} max={20} onChange={(itemGap) => setLayout({ itemGap })} />
      </Field>
      <Field label="Пусто между линиями">
        <Stepper label="Пусто между линиями" value={layout.lineGap} max={20} onChange={(lineGap) => setLayout({ lineGap })} />
      </Field>
      <div className="row">
        <Toggle checked={layout.snake} onChange={(snake) => setLayout({ snake })} label="Змейкой" />
        <Toggle checked={layout.reverse} onChange={(reverse) => setLayout({ reverse })} label="С конца" />
      </div>
    </>
  );
};

export const ElementFields: React.FC<{ app: AppModel }> = ({ app }) => {
  const { layout, setLayout } = app;
  return (
    <>
      <Field label="Секции прибора стоят">
        <Segmented
          label="Секции прибора стоят"
          value={layout.elementAxis}
          onChange={(elementAxis) => setLayout({ elementAxis })}
          options={[
            { value: "horizontal", label: "лёжа" },
            { value: "vertical", label: "стоя" },
          ]}
        />
      </Field>
      <Field label="Секций в линии" hint="12 секций по 6 дадут блок 6×2">
        <Stepper label="Секций в линии" zero="все" value={layout.elementsPerLine} max={64} onChange={(elementsPerLine) => setLayout({ elementsPerLine })} />
      </Field>
    </>
  );
};

export const LayoutPanel: React.FC<{ app: AppModel; onPull: () => void }> = ({ app, onPull }) => {
  const { tab, picked } = app;
  const none = picked.length === 0;
  const target = pushTargetOf(tab);
  const own = tab.groupNo ? "group" : "grid";
  const [bindAs, setBindAs] = useState<"group" | "grid">(own);
  // Rows and columns are inserted before the first selected head, or at the end.
  const col = none ? tab.width + 1 : Math.min(...picked.map((c) => c.x));
  const row = none ? tab.height + 1 : Math.min(...picked.map((c) => c.y));
  const emptyCols = Array.from({ length: tab.width }, (_, i) => i + 1).filter((x) => !tab.cells.some((c) => c.x === x));
  const emptyRows = Array.from({ length: tab.height }, (_, i) => i + 1).filter((y) => !tab.cells.some((c) => c.y === y));

  return (
    <>
      <Section title="Место в MagicQ">
        <Field label="Это сетка">
          <Segmented
            label="Это сетка"
            value={bindAs}
            onChange={setBindAs}
            options={[
              { value: "group", label: "группы" },
              { value: "grid", label: "отдельная" },
            ]}
          />
        </Field>
        <Field label={bindAs === "group" ? "Номер группы" : "Номер сетки"}>
          <Stepper
            key={bindAs}
            label={bindAs === "group" ? "Номер группы" : "Номер сетки"}
            zero="нет"
            max={bindAs === "group" ? 5000 : 99}
            value={bindAs === "group" ? (tab.groupNo ?? 0) : tab.groupNo ? 0 : target}
            onChange={(n) => app.grids.bind(bindAs, n)}
          />
        </Field>
        {bindAs === "group" && tab.groupNo ? (
          <p className="empty-note">Состав группы {tab.groupNo} берётся с этой сетки: её плитка подсветит приборы.</p>
        ) : null}
        <Button disabled={app.busy} title="Откроется в живой вкладке, эта не изменится. На пульте окно Outputs перейдёт в вид Plan" onClick={onPull}>Взять сетку с пульта</Button>
      </Section>

      <Section title="Поправить выделенное">
        <div className="chips">
          <button type="button" className="chip" disabled={none} onClick={app.rotate}>Повернуть на 90°</button>
          <button type="button" className="chip" disabled={none} onClick={() => app.mirror("x")}>Отразить влево-вправо</button>
          <button type="button" className="chip" disabled={none} onClick={() => app.mirror("y")}>Отразить вверх-вниз</button>
          <button type="button" className="chip" disabled={none} onClick={app.transpose}>Ряды в столбцы</button>
          <button type="button" className="chip" disabled={none} onClick={app.reverse}>Номера наоборот</button>
          <button type="button" className="chip" disabled={none} onClick={() => app.align("y")}>В один ряд</button>
          <button type="button" className="chip" disabled={none} onClick={() => app.align("x")}>В один столбец</button>
          <button type="button" className="chip" disabled={none} onClick={app.close}>Сдвинуть вплотную</button>
        </div>
        <Field label="Раздвинуть вбок">
          <div className="row">
            <Button disabled={none} aria-label="Сдвинуть вбок" icon={<span aria-hidden="true">−</span>} onClick={() => app.space("x", -1)} />
            <Button disabled={none} aria-label="Раздвинуть вбок" icon={<span aria-hidden="true">+</span>} onClick={() => app.space("x", 1)} />
          </div>
        </Field>
        <Field label="Раздвинуть вверх и вниз">
          <div className="row">
            <Button disabled={none} aria-label="Сдвинуть по высоте" icon={<span aria-hidden="true">−</span>} onClick={() => app.space("y", -1)} />
            <Button disabled={none} aria-label="Раздвинуть по высоте" icon={<span aria-hidden="true">+</span>} onClick={() => app.space("y", 1)} />
          </div>
        </Field>
      </Section>

      {app.multi.heads.length > 0 && (
        <Section title="Мультиприборы">
          <p className="empty-note">
            {app.multi.folded.length > 0
              ? `Одной клеткой: ${app.multi.folded.length} ${headsWord(app.multi.folded.length)}, секций в каждом ${app.multi.sections.join(" или ")}.`
              : `Разложены на секции: ${app.multi.heads.length} ${headsWord(app.multi.heads.length)}.`}
            {none ? " Действует на всю сетку." : " Действует на выделенные."}
          </p>
          <div className="chips">
            <button type="button" className="chip" onClick={() => app.unfold("x")}>Секции лёжа</button>
            <button type="button" className="chip" onClick={() => app.unfold("y")}>Секции стоя</button>
            <button type="button" className="chip" disabled={app.multi.folded.length === app.multi.heads.length} onClick={app.fold}>Одной клеткой</button>
          </div>
        </Section>
      )}

      <Section title="Выложить рядами">
        <LayoutFields app={app} />
        {app.hasElements && app.unit === "head" && <ElementFields app={app} />}
        <Button tone="lamp" disabled={none} onClick={app.arrange}>
          {none ? "Выдели приборы" : `Выложить ${app.pickedHeads} ${headsWord(app.pickedHeads)}`}
        </Button>
      </Section>

      <Section title="Выложить фигурой">
        <div className="mode-grid">
          {SHAPE_OPTIONS.map((s) => (
            <button key={s.value} type="button" className="mode-tile" disabled={none} title={s.title} onClick={() => app.shape(s.value)}>
              <ShapeGlyph shape={s.value} />
              <span>{s.label}</span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="Размер сетки">
        <Field label="Ширина"><Stepper label="Ширина" min={1} max={MAX_GRID} value={tab.width} onChange={(w) => app.resize(w, tab.height)} /></Field>
        <Field label="Высота"><Stepper label="Высота" min={1} max={MAX_GRID} value={tab.height} onChange={(h) => app.resize(tab.width, h)} /></Field>
        <div className="chips">
          <button type="button" className="chip" title={none ? "В конец" : "Перед выделенным"} onClick={() => app.insertLine("x", col)}>Вставить столбец</button>
          <button type="button" className="chip" title={none ? "В конец" : "Перед выделенным"} onClick={() => app.insertLine("y", row)}>Вставить ряд</button>
          <button type="button" className="chip" disabled={emptyCols.length === 0 || tab.width < 2} onClick={() => app.removeLine("x", emptyCols[emptyCols.length - 1])}>Убрать пустой столбец</button>
          <button type="button" className="chip" disabled={emptyRows.length === 0 || tab.height < 2} onClick={() => app.removeLine("y", emptyRows[emptyRows.length - 1])}>Убрать пустой ряд</button>
          <button type="button" className="chip" disabled={tab.cells.length === 0} onClick={app.trim}>Обрезать поля</button>
        </div>
      </Section>
    </>
  );
};
