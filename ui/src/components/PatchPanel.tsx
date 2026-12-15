import React, { useMemo, useRef, useState } from "react";
import { GridCell, PatchHead, PlacementMode } from "../types";
import { getModelColorCss, getModelKey } from "../utils/fixtureColors";
import { ToggleSwitch } from "./UiControls";
import { IconClose, IconZap } from "./Icons";

interface PatchPanelProps {
  patch: PatchHead[];
  cells: GridCell[];
  selectedHeadKeys: string[];
  onChangeSelectedHeadKeys: (keys: string[]) => void;
  placementMode: PlacementMode | null;
  onStartPlacement: (heads: PatchHead[], orientation: "horizontal" | "vertical", reverse: boolean) => void;
  onPlaceImmediateAtCursor: (
    heads: PatchHead[],
    orientation: "horizontal" | "vertical",
    reverse: boolean
  ) => void;
  onCancelPlacement: () => void;
  focusedGridCoord: { x: number; y: number } | null;
  onFetchHttp: () => void;
  onOpenSettings: () => void;
  onSelectHeadsInMagicQ: (headNos: number[], label: string) => void;
  onBeginDragHeads: (heads: PatchHead[]) => void;
  onEndDragHeads: () => void;
  busy: boolean;
}

export function headIdentity(h: Pick<PatchHead, "dmx" | "headNo">): string {
  return h.dmx ? `${h.dmx}#${h.headNo}` : `H#${h.headNo}`;
}

export const PatchPanel: React.FC<PatchPanelProps> = ({
  patch,
  cells,
  selectedHeadKeys,
  onChangeSelectedHeadKeys,
  placementMode,
  onStartPlacement,
  onPlaceImmediateAtCursor,
  onCancelPlacement,
  focusedGridCoord,
  onFetchHttp,
  onOpenSettings,
  onSelectHeadsInMagicQ,
  onBeginDragHeads,
  onEndDragHeads,
  busy,
}) => {
  const [modelFilter, setModelFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [reverseOrder, setReverseOrder] = useState(false);
  const anchorKeyRef = useRef<string | null>(null);

  const placedByIdentity = useMemo(() => {
    const map = new Map<string, GridCell>();
    for (const c of cells) {
      if (c.dmx) map.set(`${c.dmx}#${c.headNo}`, c);
      map.set(`H#${c.headNo}`, c);
    }
    return map;
  }, [cells]);

  const getPlacedCell = (h: PatchHead): GridCell | undefined =>
    placedByIdentity.get(headIdentity(h)) ?? placedByIdentity.get(`H#${h.headNo}`);

  const modelNames = useMemo(() => {
    const counts = new Map<string, number>();
    for (const h of patch) {
      const key = getModelKey(h.name, h.type);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return Array.from(counts.entries()).map(([name, count]) => ({ name, count }));
  }, [patch]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return patch.filter((h) => {
      const mKey = getModelKey(h.name, h.type);
      if (modelFilter !== "all" && mKey !== modelFilter) return false;
      if (!q) return true;
      return (
        String(h.headNo).includes(q) ||
        h.dmx.toLowerCase().includes(q) ||
        h.name.toLowerCase().includes(q) ||
        h.type.toLowerCase().includes(q)
      );
    });
  }, [patch, modelFilter, search]);

  const grouped = useMemo(() => {
    const map = new Map<string, PatchHead[]>();
    for (const h of filtered) {
      const key = getModelKey(h.name, h.type);
      const arr = map.get(key);
      if (arr) arr.push(h);
      else map.set(key, [h]);
    }
    return Array.from(map.entries()).map(([model, heads]) => ({
      model,
      color: getModelColorCss(model),
      heads,
      placedCount: heads.filter((h) => Boolean(getPlacedCell(h))).length,
    }));
  }, [filtered, placedByIdentity]);

  const visibleOrderKeys = useMemo(
    () =>
      grouped.flatMap((g) => (collapsed[g.model] ? [] : g.heads.map((h) => headIdentity(h)))),
    [grouped, collapsed]
  );

  const selectedRank = useMemo(() => {
    const map = new Map<string, number>();
    selectedHeadKeys.forEach((k, i) => map.set(k, i + 1));
    return map;
  }, [selectedHeadKeys]);

  const selectedHeads = useMemo(() => {
    const byKey = new Map(patch.map((h) => [headIdentity(h), h]));
    return selectedHeadKeys.map((k) => byKey.get(k)).filter((h): h is PatchHead => Boolean(h));
  }, [patch, selectedHeadKeys]);

  const handleRowClick = (e: React.MouseEvent, h: PatchHead) => {
    const key = headIdentity(h);
    if (e.shiftKey && anchorKeyRef.current) {
      const a = visibleOrderKeys.indexOf(anchorKeyRef.current);
      const b = visibleOrderKeys.indexOf(key);
      if (a >= 0 && b >= 0) {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        const range = visibleOrderKeys.slice(lo, hi + 1);
        const merged = [...selectedHeadKeys];
        for (const rk of range) if (!merged.includes(rk)) merged.push(rk);
        onChangeSelectedHeadKeys(merged);
        return;
      }
    }

    // Direct toggle on click (no checkboxes, no Ctrl required)
    anchorKeyRef.current = key;
    if (selectedRank.has(key)) {
      onChangeSelectedHeadKeys(selectedHeadKeys.filter((k) => k !== key));
    } else {
      onChangeSelectedHeadKeys([...selectedHeadKeys, key]);
    }
  };

  const selectGroupHeads = (heads: PatchHead[], onlyUnplaced: boolean) => {
    const targets = (onlyUnplaced ? heads.filter((h) => !getPlacedCell(h)) : heads).map((h) =>
      headIdentity(h)
    );
    if (targets.length === 0) return;
    anchorKeyRef.current = targets[0];
    onChangeSelectedHeadKeys(targets);
  };

  const duplicateCount = useMemo(() => patch.filter((h) => h.duplicateHeadNo).length, [patch]);

  return (
    <aside className="panel panel-left">
      <div className="panel-head">
        <h3>Приборы</h3>
        <span className="badge">{cells.length}/{patch.length}</span>
      </div>

      <div className="section">
        <div className="row">
          <input
            className="input input-sm flex-1"
            placeholder="Поиск #Head, DMX, модель..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {patch.length === 0 && (
            <button className="btn btn-primary btn-sm" onClick={onFetchHttp} disabled={busy}>
              Загрузить
            </button>
          )}
        </div>

        {modelNames.length > 0 && (
          <div className="model-pills mt-6">
            <button
              className={`chip-btn ${modelFilter === "all" ? "active" : ""}`}
              onClick={() => setModelFilter("all")}
            >
              Все ({patch.length})
            </button>
            {modelNames.map((m) => (
              <button
                key={m.name}
                className={`chip-btn ${modelFilter === m.name ? "active" : ""}`}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "copy";
                  e.dataTransfer.setData("text/plain", `model:${m.name}`);
                  const modelHeads = patch.filter((h) => getModelKey(h.name, h.type) === m.name);
                  const unplaced = modelHeads.filter((h) => !getPlacedCell(h));
                  onBeginDragHeads(unplaced.length > 0 ? unplaced : modelHeads);
                }}
                onDragEnd={onEndDragHeads}
                onClick={() => setModelFilter(modelFilter === m.name ? "all" : m.name)}
                title="Клик — фильтр; потащи на сетку чтобы разместить всю группу"
              >
                <span className="dot" style={{ background: getModelColorCss(m.name) }} />
                {m.name} ({m.count})
              </button>
            ))}
          </div>
        )}
      </div>

      {duplicateCount > 0 && (
        <div className="warn-box">
          В патче {duplicateCount} приборов с повторяющимся Head No. На сетке дубли запрещены.
        </div>
      )}

      <div className="list-scroll">
        {grouped.map((g) => {
          const isCollapsed = Boolean(collapsed[g.model]);
          return (
            <div key={g.model} className="model-group">
              <div
                className="model-group-head"
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "copy";
                  e.dataTransfer.setData("text/plain", `group:${g.model}`);
                  const unplaced = g.heads.filter((h) => !getPlacedCell(h));
                  onBeginDragHeads(unplaced.length > 0 ? unplaced : g.heads);
                }}
                onDragEnd={onEndDragHeads}
                title="Потащи на сетку (Shift — вертикально) или кликни чтобы свернуть"
              >
                <button
                  type="button"
                  className="model-group-toggle"
                  onClick={() => setCollapsed((c) => ({ ...c, [g.model]: !c[g.model] }))}
                >
                  <span className="caret">{isCollapsed ? "▸" : "▾"}</span>
                  <span className="dot" style={{ background: g.color }} />
                  <span className="model-group-title" title={g.model}>
                    {g.model}
                  </span>
                  <span className="model-group-count">
                    {g.placedCount}/{g.heads.length}
                  </span>
                </button>
                <button
                  type="button"
                  className="mini-action"
                  onClick={() => selectGroupHeads(g.heads, false)}
                  title="Выбрать всю группу"
                >
                  Все
                </button>
                <button
                  type="button"
                  className="mini-action"
                  onClick={() => selectGroupHeads(g.heads, true)}
                  title="Выбрать неразмещённые"
                >
                  Своб.
                </button>
              </div>

              {!isCollapsed && (
                <div className="model-group-items">
                  {g.heads.map((h) => {
                    const key = headIdentity(h);
                    const order = selectedRank.get(key);
                    const isSel = order !== undefined;
                    const placed = getPlacedCell(h);
                    return (
                      <button
                        type="button"
                        key={key}
                        className={`head-row ${isSel ? "selected" : ""} ${placed ? "placed" : ""}`}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.effectAllowed = "copy";
                          e.dataTransfer.setData("text/plain", key);
                          const dragHeads =
                            isSel && selectedHeads.length > 0 ? selectedHeads : [h];
                          onBeginDragHeads(reverseOrder ? [...dragHeads].reverse() : dragHeads);
                        }}
                        onDragEnd={onEndDragHeads}
                        onClick={(e) => handleRowClick(e, h)}
                      >
                        {isSel ? (
                          <span className="sel-num">{order}</span>
                        ) : (
                          <span className="sel-dot" />
                        )}
                        <span className="head-no">#{h.headNo}</span>
                        <span className="head-dmx">{h.dmx}</span>
                        <span className="spacer" />
                        {placed ? (
                          <span className="coord-pill">
                            {placed.x},{placed.y}
                          </span>
                        ) : (
                          <span className="free-pill">своб.</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        {patch.length === 0 && (
          <div className="empty-hint">
            Патч не загружен.<br />
            Нажми <b>Загрузить из MagicQ</b> сверху или открой{" "}
            <button className="link-btn" onClick={onOpenSettings}>
              Импорт / Настройки
            </button>{" "}
            для Patch CSV.
          </div>
        )}
      </div>

      <div className="batch-bar">
        {selectedHeads.length > 0 ? (
          <>
            <div className="row">
              <span className="batch-title">
                Выбрано: <b>{selectedHeads.length}</b> приб.
              </span>
              <div className="spacer" />
              <ToggleSwitch
                checked={reverseOrder}
                onChange={(nextRev) => {
                  setReverseOrder(nextRev);
                  if (placementMode) {
                    onStartPlacement(selectedHeads, placementMode.orientation, nextRev);
                  }
                }}
                label="Обратно"
              />
              <button
                type="button"
                className="icon-btn"
                onClick={() => {
                  onChangeSelectedHeadKeys([]);
                  onCancelPlacement();
                }}
                title="Снять выбор"
                aria-label="Снять выбор"
              >
                <IconClose size={12} />
              </button>
            </div>

            <div className="row mt-6">
              <button
                type="button"
                className="btn btn-sm btn-accent-outline w-full"
                disabled={busy}
                onClick={() =>
                  onSelectHeadsInMagicQ(
                    (reverseOrder ? [...selectedHeads].reverse() : selectedHeads).map((h) => h.headNo),
                    `панель (${selectedHeads.length} приб.)`
                  )
                }
              >
                <IconZap /> Выделить в MagicQ ({selectedHeads.length} приб.)
              </button>
            </div>

            <div className="row mt-6">
              <button
                type="button"
                className={`btn flex-1 ${placementMode?.orientation === "horizontal" ? "btn-primary" : ""}`}
                onClick={() => onStartPlacement(selectedHeads, "horizontal", reverseOrder)}
              >
                → Горизонтально
              </button>
              <button
                type="button"
                className={`btn flex-1 ${placementMode?.orientation === "vertical" ? "btn-primary" : ""}`}
                onClick={() => onStartPlacement(selectedHeads, "vertical", reverseOrder)}
              >
                ↓ Вертикально
              </button>
            </div>

            {focusedGridCoord && (
              <div className="row mt-6">
                <button
                  type="button"
                  className="btn btn-sm flex-1"
                  onClick={() =>
                    onPlaceImmediateAtCursor(selectedHeads, "horizontal", reverseOrder)
                  }
                >
                  В ({focusedGridCoord.x},{focusedGridCoord.y}) →
                </button>
                <button
                  type="button"
                  className="btn btn-sm flex-1"
                  onClick={() =>
                    onPlaceImmediateAtCursor(selectedHeads, "vertical", reverseOrder)
                  }
                >
                  В ({focusedGridCoord.x},{focusedGridCoord.y}) ↓
                </button>
              </div>
            )}

            {placementMode && (
              <div className="place-hint mt-6">
                Кликни клетку на сетке (<b>R</b> поворот, <b>F</b> реверс, <b>Esc</b> отмена)
              </div>
            )}
          </>
        ) : (
          <div className="hint">
            Кликай по приборам чтобы собрать пачку (<b>Shift+клик</b> — диапазон)
          </div>
        )}
      </div>
    </aside>
  );
};
