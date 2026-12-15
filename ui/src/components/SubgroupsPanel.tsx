import React, { useEffect, useMemo, useState } from "react";
import {
  GridCell,
  OccupiedGroup,
  OrderMode,
  OscConfig,
  OscLogEntry,
  PaletteEntry,
  PaletteKind,
  SubgroupDef,
  cellKey,
} from "../types";
import { SlicePreset, buildSlicesFromCells, orderCells } from "../utils/subgroupOrder";
import { CustomSelect, NumberStepper } from "./UiControls";
import { IconClose, IconRecord, IconRefresh, IconZap } from "./Icons";

interface SubgroupsPanelProps {
  cells: GridCell[];
  selectedKeys: string[];
  subgroups: SubgroupDef[];
  activeSubgroupId: string | null;
  onSelectSubgroup: (id: string | null) => void;
  onAddSubgroups: (items: SubgroupDef[]) => void;
  onUpdateSubgroup: (id: string, patch: Partial<SubgroupDef>) => void;
  onDeleteSubgroup: (id: string) => void;
  oscConfig: OscConfig;
  onChangeOscConfig: (patch: Partial<OscConfig>) => void;
  onSelectHeadsInMagicQ: (headNos: number[], label: string) => void;
  onRecordHeadsInMagicQ: (headNos: number[], label: string, subgroupId?: string) => void;
  touchMode?: boolean;
  multiGroupMode?: boolean;
  onToggleMultiGroupMode?: () => void;
  selectedGroupIds?: number[];
  onClickSubgroupItem?: (sg: SubgroupDef) => void;
  onVisualizeSubgroup?: (sg: SubgroupDef) => void;
  liveGroups: OccupiedGroup[];
  onRefreshLiveGroups: () => void;
  onClickLiveGroup: (group: OccupiedGroup) => void;
  onRecordGroupsWindow: () => void;
  paletteKind: PaletteKind;
  onChangePaletteKind: (kind: PaletteKind) => void;
  livePalettes: PaletteEntry[];
  onRefreshPalettes: (kind?: PaletteKind) => void;
  onClickPalette: (palette: PaletteEntry) => void;
  onSetDimmer: (level: number) => void;
  onRecordPaletteWindow: (kind: PaletteKind) => void;
  onUpdateMagicQ: () => void;
  onStopOsc: () => void;
  oscLogs: OscLogEntry[];
  onClearLogs: () => void;
  oscRunning: boolean;
  busy: boolean;
}

const ORDER_LABELS: { value: OrderMode; label: string }[] = [
  { value: "selection", label: "Ручной порядок" },
  { value: "x_asc", label: "L → R (X↑)" },
  { value: "x_desc", label: "R → L (X↓)" },
  { value: "y_asc", label: "T → B (Y↑)" },
  { value: "y_desc", label: "B → T (Y↓)" },
  { value: "center_out_portal", label: "Центр → Края (От верха)" },
  { value: "center_in_portal", label: "Края → Центр (К верху)" },
  { value: "center_out_x", label: "Центр → Края (X)" },
  { value: "center_out_y", label: "Центр → Края (Y)" },
  { value: "center_out", label: "Центр → Края (2D)" },
  { value: "center_in_x", label: "Края → Центр (X)" },
  { value: "center_in_y", label: "Края → Центр (Y)" },
  { value: "radial_out", label: "◎ Круг (Из центра)" },
  { value: "radial_in", label: "◎ Круг (К центру)" },
  { value: "edges_in", label: "Края → Центр (2D)" },
  { value: "odd_even", label: "Чёт / Нечёт" },
  { value: "snake_x", label: "Змейка (строки)" },
  { value: "snake_y", label: "Змейка (столбцы)" },
  { value: "clock_cw", label: "↻ По часовой" },
  { value: "clock_ccw", label: "↺ Против часовой" },
  { value: "spiral_out", label: "Спираль (из центра)" },
  { value: "spiral_in", label: "Спираль (к центру)" },
  { value: "diag_tl_br", label: "↘ Диагональ ↖↘" },
  { value: "diag_tr_bl", label: "↙ Диагональ ↗↙" },
  { value: "diag_bl_tr", label: "↗ Диагональ ↙↗" },
  { value: "diag_br_tl", label: "↖ Диагональ ↘↖" },
  { value: "box_out", label: "Рамка (из центра)" },
  { value: "box_in", label: "Рамка (к центру)" },
  { value: "diamond_out", label: "Ромб (из центра)" },
  { value: "diamond_in", label: "Ромб (к центру)" },
  { value: "v_wave_down", label: "V-волна (вниз)" },
  { value: "v_wave_up", label: "V-волна (вверх)" },
  { value: "checkerboard", label: "Шахматы" },
  { value: "cross_x", label: "X-крест" },
  { value: "random_geo", label: "Случайный" },
];

export const SubgroupsPanel: React.FC<SubgroupsPanelProps> = ({
  cells,
  selectedKeys,
  subgroups,
  activeSubgroupId,
  onSelectSubgroup,
  onAddSubgroups,
  onUpdateSubgroup,
  onDeleteSubgroup,
  oscConfig,
  onChangeOscConfig,
  onSelectHeadsInMagicQ,
  onRecordHeadsInMagicQ,
  touchMode = false,
  multiGroupMode = false,
  onToggleMultiGroupMode,
  selectedGroupIds = [],
  onClickSubgroupItem,
  onVisualizeSubgroup,
  liveGroups,
  onRefreshLiveGroups,
  onClickLiveGroup,
  onRecordGroupsWindow,
  paletteKind,
  onChangePaletteKind,
  livePalettes,
  onRefreshPalettes,
  onClickPalette,
  onSetDimmer,
  onRecordPaletteWindow,
  onUpdateMagicQ,
  onStopOsc,
  oscLogs,
  onClearLogs,
  oscRunning,
  busy,
}) => {
  const [showLogs, setShowLogs] = useState(false);
  const [panelTab, setPanelTab] = useState<"slices" | "mq_groups" | "palettes">(
    touchMode ? "mq_groups" : "slices"
  );
  const [groupSearch, setGroupSearch] = useState("");
  const [paletteSearch, setPaletteSearch] = useState("");
  const [activeMqGroupId, setActiveMqGroupId] = useState<number | null>(null);

  useEffect(() => {
    if (touchMode) {
      setPanelTab("mq_groups");
    }
  }, [touchMode]);

  const filteredLiveGroups = useMemo(() => {
    const q = groupSearch.trim().toLowerCase();
    if (!q) return liveGroups;
    return liveGroups.filter(
      (g) => g.name.toLowerCase().includes(q) || `g${g.id}`.includes(q) || String(g.id) === q
    );
  }, [liveGroups, groupSearch]);

  const filteredPalettes = useMemo(() => {
    const q = paletteSearch.trim().toLowerCase();
    if (!q) return livePalettes;
    return livePalettes.filter(
      (p) => p.name.toLowerCase().includes(q) || String(p.id) === q
    );
  }, [livePalettes, paletteSearch]);

  const selectedCells = React.useMemo(() => {
    const map = new Map(cells.map((c) => [cellKey(c.x, c.y), c]));
    return selectedKeys.map((k) => map.get(k)).filter((c): c is GridCell => Boolean(c));
  }, [cells, selectedKeys]);

  const sourceCells = selectedCells.length > 0 ? selectedCells : cells;

  const createFromSelection = () => {
    if (sourceCells.length === 0) return;
    const ordered = orderCells(sourceCells, "selection", selectedKeys);
    const nextNo = subgroups.length + 1;
    const item: SubgroupDef = {
      id: Math.random().toString(36).slice(2, 10),
      name: `Выборка ${nextNo}`,
      groupNo: nextNo,
      orderMode: "selection",
      headNos: ordered.map((c) => c.headNo),
      dmxKeys: ordered.map((c) => c.dmx),
      enabled: true,
    };
    onAddSubgroups([item]);
    onSelectSubgroup(item.id);
  };

  const createPresetSlices = (preset: SlicePreset) => {
    const slices = buildSlicesFromCells(sourceCells, preset).filter((s) => s.cells.length > 0);
    if (slices.length === 0) return;
    const created: SubgroupDef[] = slices.map((sl, idx) => ({
      id: Math.random().toString(36).slice(2, 10) + idx,
      name: sl.name,
      groupNo: subgroups.length + idx + 1,
      orderMode: sl.orderMode,
      headNos: sl.cells.map((c) => c.headNo),
      dmxKeys: sl.cells.map((c) => c.dmx),
      enabled: true,
    }));
    onAddSubgroups(created);
    onSelectSubgroup(created[0].id);
  };

  const activeSub = subgroups.find((s) => s.id === activeSubgroupId) ?? null;

  const applyOrderToActive = (mode: OrderMode) => {
    if (!activeSub) return;
    const byHead = new Map<number, GridCell>();
    for (const c of cells) if (!byHead.has(c.headNo)) byHead.set(c.headNo, c);
    const subCells = activeSub.headNos
      .map((hn) => byHead.get(hn))
      .filter((c): c is GridCell => Boolean(c));
    const ordered = orderCells(subCells, mode);
    const remaining = activeSub.headNos.filter((hn) => !byHead.has(hn));
    onUpdateSubgroup(activeSub.id, {
      orderMode: mode,
      headNos: [...ordered.map((c) => c.headNo), ...remaining],
      dmxKeys: ordered.map((c) => c.dmx),
    });
  };

  const moveHeadInActive = (idx: number, dir: -1 | 1) => {
    if (!activeSub) return;
    const target = idx + dir;
    if (target < 0 || target >= activeSub.headNos.length) return;
    const next = [...activeSub.headNos];
    [next[idx], next[target]] = [next[target], next[idx]];
    onUpdateSubgroup(activeSub.id, { orderMode: "selection", headNos: next });
  };

  const removeHeadInActive = (idx: number) => {
    if (!activeSub) return;
    const next = activeSub.headNos.filter((_, i) => i !== idx);
    onUpdateSubgroup(activeSub.id, { headNos: next });
  };

  return (
    <aside className="panel panel-right">
      <div className="panel-head">
        <div className="panel-tabs">
          <button
            className={`panel-tab ${panelTab === "slices" ? "active" : ""}`}
            onClick={() => setPanelTab("slices")}
          >
            Выборки ({subgroups.length})
          </button>
          <button
            className={`panel-tab ${panelTab === "mq_groups" ? "active" : ""}`}
            onClick={() => {
              setPanelTab("mq_groups");
              if (liveGroups.length === 0) onRefreshLiveGroups();
            }}
          >
            Группы ({liveGroups.length})
          </button>
          <button
            className={`panel-tab ${panelTab === "palettes" ? "active" : ""}`}
            onClick={() => {
              setPanelTab("palettes");
              if (livePalettes.length === 0) onRefreshPalettes(paletteKind);
            }}
          >
            Палитры
          </button>
        </div>
      </div>

      {panelTab === "palettes" ? (
        <>
          <div className="section">
            <div className="palette-subtabs">
              {(
                [
                  ["intensity", "Int"],
                  ["position", "Pos"],
                  ["colour", "Col"],
                  ["beam", "Beam"],
                ] as [PaletteKind, string][]
              ).map(([kind, lbl]) => (
                <button
                  key={kind}
                  className={`panel-tab ${paletteKind === kind ? "active" : ""}`}
                  onClick={() => {
                    onChangePaletteKind(kind);
                    onRefreshPalettes(kind);
                  }}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <div className="row mt-6">
              <button className="btn btn-sm flex-1" onClick={() => onSetDimmer(0)}>Dim 0%</button>
              <button className="btn btn-sm flex-1" onClick={() => onSetDimmer(50)}>50%</button>
              <button className="btn btn-sm flex-1" onClick={() => onSetDimmer(100)}>100%</button>
              {!touchMode && (
                <>
                  <button
                    className="btn btn-sm btn-accent-outline"
                    onClick={onUpdateMagicQ}
                    title="MagicQ Update (/UPD) — обновить активные палитры/cue"
                  >
                    UPD
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-rec"
                    onClick={() => onRecordPaletteWindow(paletteKind)}
                    title="Открыть окно палитры в MagicQ и включить REC для записи/перезаписи слота"
                  >
                    <IconRecord /> REC
                  </button>
                </>
              )}
            </div>

            <div className="row mt-6">
              <input
                className="input input-sm flex-1"
                value={paletteSearch}
                onChange={(e) => setPaletteSearch(e.target.value)}
                placeholder="Поиск палитры..."
              />
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onRefreshPalettes(paletteKind)}
                disabled={busy}
                title="Обновить список палитр из MagicQ"
                aria-label="Обновить палитры"
              >
                <IconRefresh />
              </button>
            </div>
          </div>

          <div className="palette-grid">
            {filteredPalettes.map((pal) => {
              const prefix =
                paletteKind === "intensity" ? "I" : paletteKind === "position" ? "P" : paletteKind === "colour" ? "C" : "B";
              return (
                <button
                  key={`${paletteKind}-${pal.id}`}
                  className="palette-tile"
                  onClick={() => onClickPalette(pal)}
                  title={`${prefix}${pal.id} ${pal.name} — Include / применить в MagicQ`}
                >
                  <span className="palette-id">{prefix}{pal.id}</span>
                  <span className="palette-name">{pal.name}</span>
                </button>
              );
            })}
            {filteredPalettes.length === 0 && (
              <div className="empty-hint" style={{ gridColumn: "1 / -1" }}>
                Палитры не найдены. Нажми «↻», чтобы загрузить из MagicQ Web UI.
              </div>
            )}
          </div>
        </>
      ) : panelTab === "mq_groups" ? (
        <>
          <div className="section">
            <div className="row">
              <input
                className="input input-sm flex-1"
                value={groupSearch}
                onChange={(e) => setGroupSearch(e.target.value)}
                placeholder="Поиск G15, Sharpy, RIGHT..."
              />
              {onToggleMultiGroupMode && (
                <button
                  className={`btn btn-sm ${multiGroupMode ? "btn-auto active" : ""}`}
                  onClick={onToggleMultiGroupMode}
                  title="Мультивыбор групп (FX Within Groups — без Clear между группами)"
                >
                  + Within
                </button>
              )}
              {!touchMode && (
                <button
                  type="button"
                  className="btn btn-sm btn-rec"
                  onClick={onRecordGroupsWindow}
                  disabled={busy || oscRunning}
                  title="Выделить приборы (с сетки/выделения) + открыть GROUP + нажать REC"
                >
                  <IconRecord /> REC
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm"
                onClick={onRefreshLiveGroups}
                disabled={busy}
                title="Обновить список групп из MagicQ group.html + шоу"
                aria-label="Обновить группы"
              >
                <IconRefresh />
              </button>
            </div>
          </div>

          <div className="mq-group-list">
            {filteredLiveGroups.map((g) => {
              const isSelected = selectedGroupIds.includes(g.id) || (!multiGroupMode && activeMqGroupId === g.id);
              return (
                <button
                  type="button"
                  key={g.id}
                  className={`mq-group-card ${isSelected ? "active" : ""}`}
                  onClick={() => {
                    setActiveMqGroupId(g.id);
                    onClickLiveGroup(g);
                  }}
                  title={
                    multiGroupMode
                      ? `Добавить/убрать G${g.id} в набор Within Groups`
                      : `Выделить G${g.id} в MagicQ и подсветить на сетке`
                  }
                >
                  <span className="mq-g-id">G{g.id}</span>
                  <span className="mq-g-name">{g.name}</span>
                  <span className="sub-count">{g.count} гол.</span>
                </button>
              );
            })}
            {filteredLiveGroups.length === 0 && (
              <div className="empty-hint">
                Нажми «↻ Обновить», чтобы подтянуть живые группы из MagicQ (`group.html`).
              </div>
            )}
          </div>
        </>
      ) : (
        <>
      {!touchMode && (
        <div className="section">
          <button
            className="btn btn-primary w-full"
            onClick={createFromSelection}
            disabled={sourceCells.length === 0}
          >
            + Сохранить выборку ({selectedCells.length > 0 ? `из выделения: ${selectedCells.length}` : `вся сетка: ${cells.length}`})
          </button>

          <div className="slice-grid mt-6">
            <button className="btn btn-sm" disabled={sourceCells.length === 0} onClick={() => createPresetSlices("top_half")}>Верх</button>
            <button className="btn btn-sm" disabled={sourceCells.length === 0} onClick={() => createPresetSlices("bottom_half")}>Низ</button>
            <button className="btn btn-sm" disabled={sourceCells.length === 0} onClick={() => createPresetSlices("edges_in")}>Края→Центр</button>
            <button className="btn btn-sm" disabled={sourceCells.length === 0} onClick={() => createPresetSlices("left_half")}>Лево</button>
            <button className="btn btn-sm" disabled={sourceCells.length === 0} onClick={() => createPresetSlices("right_half")}>Право</button>
            <button className="btn btn-sm" disabled={sourceCells.length === 0} onClick={() => createPresetSlices("rows")}>Строки</button>
            <button className="btn btn-sm" disabled={sourceCells.length === 0} onClick={() => createPresetSlices("even")}>Чёт</button>
            <button className="btn btn-sm" disabled={sourceCells.length === 0} onClick={() => createPresetSlices("odd")}>Нечёт</button>
            <button className="btn btn-sm" disabled={sourceCells.length === 0} onClick={() => createPresetSlices("cols")}>Колонки</button>
          </div>
        </div>
      )}

      <div className="sub-list" style={touchMode ? { maxHeight: "none", flex: 1 } : undefined}>
        {subgroups.map((sg) => {
          const isPicked =
            sg.id === activeSubgroupId ||
            (sg.groupNo > 0 && selectedGroupIds.includes(sg.groupNo));
          return (
            <div
              key={sg.id}
              className={`sub-card ${isPicked ? "active" : ""}`}
            >
              <button
                type="button"
                className="sub-card-main"
                onClick={() => (onClickSubgroupItem ? onClickSubgroupItem(sg) : onSelectSubgroup(sg.id))}
              >
                {sg.groupNo > 0 && <span className="mq-g-id">G{sg.groupNo}</span>}
                <span className="sub-name">{sg.name}</span>
                <span className="sub-count">{sg.headNos.length} гол.</span>
              </button>
              {!touchMode && (
                <div className="sub-card-actions">
                  <button
                    type="button"
                    className="btn btn-sm btn-accent-outline"
                    disabled={oscRunning || busy || sg.headNos.length === 0}
                    onClick={() => {
                      onSelectSubgroup(sg.id);
                      onVisualizeSubgroup?.(sg);
                      onSelectHeadsInMagicQ(sg.headNos, sg.name);
                    }}
                    title="Выделить головы на сетке и в MagicQ по порядку"
                    aria-label="Выделить выборку в MagicQ"
                  >
                    <IconZap size={12} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-rec"
                    disabled={oscRunning || busy || sg.headNos.length === 0}
                    onClick={() => {
                      onSelectSubgroup(sg.id);
                      onRecordHeadsInMagicQ(sg.headNos, sg.name, sg.id);
                    }}
                    title="Выделить головы + открыть GROUP + нажать REC в MagicQ (и запомнить G#)"
                  >
                    <IconRecord size={11} /> REC
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => onDeleteSubgroup(sg.id)}
                    title="Удалить"
                    aria-label="Удалить выборку"
                  >
                    <IconClose size={11} />
                  </button>
                </div>
              )}
            </div>
          );
        })}
        {subgroups.length === 0 && (
          <div className="empty-hint">
            {touchMode
              ? "Нет сохранённых выборок: открой вкладку «Группы» или выдели приборы на сетке."
              : "Выдели приборы на сетке и нажми «+ Сохранить выборку» или одну из кнопок нарезки, затем нажми «REC» и выбери слот в MagicQ."}
          </div>
        )}
      </div>

      {!touchMode && activeSub && (
        <div className="section">
          <div className="row">
            <label className="inline-lbl" title="Номер группы в MagicQ для режима Groups (0 = не привязано)">G#</label>
            <NumberStepper
              value={activeSub.groupNo || 0}
              min={0}
              max={5000}
              width={38}
              onChange={(val) => onUpdateSubgroup(activeSub.id, { groupNo: val })}
            />
            <input
              className="input input-sm flex-1"
              value={activeSub.name}
              onChange={(e) => onUpdateSubgroup(activeSub.id, { name: e.target.value })}
              placeholder="Название выборки"
            />
            <CustomSelect
              value={activeSub.orderMode}
              options={ORDER_LABELS}
              onChange={(mode) => applyOrderToActive(mode)}
              width={142}
            />
          </div>

          <div className="order-chips mt-6">
            {activeSub.headNos.map((hn, idx) => (
              <span key={`${hn}-${idx}`} className="order-chip">
                <b>{idx + 1}.</b> H{hn}
                <button onClick={() => moveHeadInActive(idx, -1)} title="Раньше">‹</button>
                <button onClick={() => moveHeadInActive(idx, 1)} title="Позже">›</button>
                <button onClick={() => removeHeadInActive(idx)} title="Убрать">×</button>
              </span>
            ))}
          </div>

          <div className="row mt-8">
            <button
              type="button"
              className="btn btn-primary flex-1"
              disabled={oscRunning || busy || activeSub.headNos.length === 0}
              onClick={() => {
                onVisualizeSubgroup?.(activeSub);
                onSelectHeadsInMagicQ(activeSub.headNos, activeSub.name);
              }}
            >
              <IconZap /> Выделить ({activeSub.headNos.length})
            </button>
            <button
              type="button"
              className="btn btn-rec"
              disabled={oscRunning || busy || activeSub.headNos.length === 0}
              onClick={() => onRecordHeadsInMagicQ(activeSub.headNos, activeSub.name, activeSub.id)}
            >
              <IconRecord /> REC Group
            </button>
            {oscRunning && (
              <button className="btn btn-danger btn-sm" onClick={onStopOsc}>
                Стоп
              </button>
            )}
          </div>
        </div>
      )}
        </>
      )}

      <div className="spacer" />

      {!touchMode && (
        <div className="section osc-footer">
        <div className="row">
          <label className="inline-lbl">IP</label>
          <input
            className="input input-sm flex-1"
            value={oscConfig.host}
            onChange={(e) => onChangeOscConfig({ host: e.target.value })}
            placeholder="auto"
          />
          <NumberStepper
            value={oscConfig.transport === "crep_udp" ? oscConfig.crepPort : oscConfig.oscPort}
            min={1025}
            max={65535}
            step={1}
            width={44}
            onChange={(val) =>
              oscConfig.transport === "crep_udp"
                ? onChangeOscConfig({ crepPort: val })
                : onChangeOscConfig({ oscPort: val })
            }
          />
          <NumberStepper
            value={oscConfig.cmdDelayMs}
            min={0}
            max={1000}
            step={5}
            width={30}
            suffix="мс"
            onChange={(val) => onChangeOscConfig({ cmdDelayMs: val })}
          />
        </div>
        <div className="row mt-6">
          <button className="btn btn-sm flex-1" onClick={() => setShowLogs((v) => !v)}>
            {showLogs ? "Скрыть лог" : `Показать лог (${oscLogs.length})`}
          </button>
          {showLogs && oscLogs.length > 0 && (
            <button className="btn btn-sm" onClick={onClearLogs}>
              Очистить
            </button>
          )}
        </div>
        {showLogs && (
          <div className="log-body-inline mt-6">
            {oscLogs.slice(-40).map((l) => (
              <div key={l.seq} className={`log-line log-${l.level}`}>
                <span>{l.timestamp}</span> {l.message}
              </div>
            ))}
          </div>
        )}
        </div>
      )}
    </aside>
  );
};
