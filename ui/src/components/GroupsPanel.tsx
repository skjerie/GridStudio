import React, { useMemo, useState } from "react";
import type { AppModel } from "../state/useApp";
import type { SubgroupDef } from "../types";
import { modelShares } from "../utils/fixtureColors";
import { cellsOfGroup } from "../utils/groupMatch";
import { cellsOfTokens } from "../utils/multiElement";
import { elementsWord, headsWord } from "../utils/plural";
import type { SlicePreset } from "../utils/subgroupOrder";
import { Button, Section, Segmented, Stepper, Toggle } from "./controls";
import { IconRecord, IconTrash } from "./Icons";

const SLICES: { value: SlicePreset; label: string }[] = [
  { value: "rows", label: "Ряды" },
  { value: "cols", label: "Столбцы" },
  { value: "odd", label: "Нечётные" },
  { value: "even", label: "Чётные" },
  { value: "left_half", label: "Левая половина" },
  { value: "right_half", label: "Правая половина" },
  { value: "top_half", label: "Верх" },
  { value: "bottom_half", label: "Низ" },
];

const Strip: React.FC<{ shares: ReturnType<typeof modelShares> }> = ({ shares }) => (
  <span className="strip" title={shares.map((s) => `${s.model}: ${s.count}`).join("\n") || undefined}>
    {shares.map((s) => (
      <i key={s.model} style={{ flexGrow: s.count, background: s.color }} />
    ))}
  </span>
);

export const GroupsPanel: React.FC<{ app: AppModel }> = ({ app }) => {
  const { link, known, tab, project, groupIds } = app;
  const [multi, setMulti] = useState(false);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [size, setSize] = useState(8);
  const [cut, setCut] = useState<"head" | "zones">("head");

  // Colours of a group come from everything the project knows about its heads, on any of its grids.
  const allCells = useMemo(() => project.grids!.flatMap((g) => g.cells), [project.grids]);
  const tiles = useMemo(() => {
    const q = query.trim().toLowerCase();
    return link.groups
      .filter((g) => !q || String(g.id).startsWith(q) || g.name.toLowerCase().includes(q))
      .map((g) => {
        const members = known.get(g.id);
        const heads = members ? new Set(members.headNos) : null;
        return {
          ...g,
          shares: heads ? modelShares(allCells.filter((c) => heads.has(c.headNo))) : [],
          here: members ? cellsOfGroup(tab.cells, members).length > 0 : false,
        };
      });
  }, [link.groups, known, allCells, tab.cells, query]);

  return (
    <>
      <Section
        title="Группы MagicQ"
        action={
          <Toggle checked={multi} onChange={setMulti} label="Несколько" />
        }
      >
        {link.groups.length > 12 && (
          <input
            className="input"
            type="search"
            placeholder="Номер или имя группы"
            aria-label="Поиск группы"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        )}
        {tiles.length > 0 ? (
          <div className="group-grid">
            {tiles.map((g) => (
              <button
                key={g.id}
                type="button"
                className="group-tile"
                aria-pressed={groupIds.includes(g.id)}
                title={g.here ? g.name : `${g.name}\nСостав неизвестен: запиши группу отсюда или привяжи к ней сетку, и приборы подсветятся на сетке.`}
                onClick={(e) => void app.pickGroup(g.id, multi || e.ctrlKey || e.shiftKey)}
              >
                <b>{g.id}</b>
                <em>{g.count}</em>
                <span className="group-name">{g.name || "Без имени"}</span>
                <Strip shares={g.shares} />
              </button>
            ))}
          </div>
        ) : (
          <p className="empty-note">
            {query
              ? "Такой группы нет."
              : link.state === "offline"
                ? "MagicQ не отвечает. Проверь адрес пульта в настройках."
                : "На пульте пока нет групп. Выдели приборы и нажми «Записать»."}
          </p>
        )}
        <Toggle
          checked={app.byGroups}
          onChange={app.setByGroups}
          label="Отправлять группами, а не головами"
          hint="Тогда в эффекте работает Within Groups"
        />
      </Section>

      <Section
        title="Мои выборки"
        action={
          <Button tone="quiet" disabled={tab.cells.length === 0} onClick={app.saveSelection}>
            Сохранить текущую
          </Button>
        }
      >
        {tab.subgroups.length === 0 ? (
          <p className="empty-note">Сохрани выделение вместе с порядком или нарежь сетку на части ниже.</p>
        ) : (
          <ul className="saved">
            {tab.subgroups.map((s) => (
              <Saved
                key={s.id}
                s={s}
                app={app}
                editing={editing === s.id}
                onEdit={(on) => setEditing(on ? s.id : null)}
              />
            ))}
          </ul>
        )}
        {tab.subgroups.some((s) => s.groupNo === 0) && tab.subgroups.length > 1 && (
          <Button
            tone="rec"
            icon={<IconRecord />}
            onClick={() =>
              app.record(
                tab.subgroups
                  .filter((s) => s.groupNo === 0)
                  .map((s) => ({
                    label: s.name,
                    cells: app.cellsOfSaved(s),
                    unit: s.headTokens ? "cell" : "head",
                    subgroupId: s.id,
                  }))
              )
            }
          >
            Записать все без номера
          </Button>
        )}
      </Section>

      <Section title={app.picked.length > 1 ? "Нарезать выделенное" : "Нарезать сетку"}>
        <div className="chips">
          {SLICES.map((s) => (
            <button key={s.value} type="button" className="chip" disabled={tab.cells.length === 0} onClick={() => app.slice(s.value)}>
              {s.label}
            </button>
          ))}
        </div>
        <div className="row">
          <Stepper label="Размер пачки" value={size} min={1} max={256} onChange={setSize} />
          <Segmented
            label="Что считать"
            value={cut}
            onChange={setCut}
            options={[
              { value: "head", label: "приборов" },
              { value: "zones", label: "секций", title: "Одинаковые секции всех мультиприборов: 1–6, 7–12 и так далее" },
            ]}
          />
          <Button
            disabled={tab.cells.length === 0 || (cut === "zones" && !app.hasElements)}
            onClick={() => {
              if (cut === "zones") app.setUnit("cell");
              app.chunk(cut === "head" ? { size, unit: "head", axis: "horizontal" } : { size, unit: "cell", axis: "zones" });
            }}
          >
            Нарезать
          </Button>
        </div>
      </Section>
    </>
  );
};

const Saved: React.FC<{ s: SubgroupDef; app: AppModel; editing: boolean; onEdit: (on: boolean) => void }> = ({
  s, app, editing, onEdit,
}) => {
  const cells = useMemo(() => cellsOfTokens(app.tab.cells, s.headNos, s.headTokens), [app.tab.cells, s]);
  const heads = new Set(s.headNos).size;
  return (
    <li>
      {editing ? (
        <input
          className="input"
          autoFocus
          aria-label="Имя выборки"
          defaultValue={s.name}
          onBlur={(e) => {
            const name = e.target.value.trim();
            if (name && name !== s.name) app.patchSaved(s.id, { name });
            onEdit(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") onEdit(false);
          }}
        />
      ) : (
        <button
          type="button"
          className="saved-main"
          title="Нажми, чтобы выделить. Двойной щелчок меняет имя."
          onClick={() => void app.openSaved(s)}
          onDoubleClick={() => onEdit(true)}
        >
          <b>{s.groupNo > 0 ? s.groupNo : "–"}</b>
          <span>
            {s.name}
            <small>{s.headTokens?.length ? `${s.headTokens.length} ${elementsWord(s.headTokens.length)}, ` : ""}{heads} {headsWord(heads)}</small>
          </span>
          <Strip shares={modelShares(cells)} />
        </button>
      )}
      <Button tone="quiet" className="rec-ink" aria-label={`Записать «${s.name}» в группу MagicQ`} title="Записать в группу MagicQ" icon={<IconRecord />} onClick={() => app.recordSaved(s)} />
      <Button tone="quiet" aria-label={`Удалить «${s.name}»`} title="Удалить" icon={<IconTrash />} onClick={() => app.deleteSaved(s.id)} />
    </li>
  );
};
