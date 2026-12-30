import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ActionBar } from "./components/ActionBar";
import { Button } from "./components/controls";
import { GroupsPanel } from "./components/GroupsPanel";
import {
  IconBulb, IconElement, IconFixture, IconHand, IconLink, IconLock, IconMaximize, IconPanelLeft, IconPanelRight, IconPlus,
  IconPointer,
} from "./components/Icons";
import { LayoutPanel } from "./components/LayoutPanel";
import { AnimatePresence, m } from "./components/motion";
import { OrderPanel } from "./components/OrderPanel";
import { PalettesPanel } from "./components/PalettesPanel";
import { PatchDrawer } from "./components/PatchDrawer";
import { SendDialog } from "./components/SendDialog";
import { SettingsDialog, TabletDialog } from "./components/SettingsDialog";
import { ShowsDialog } from "./components/ShowsDialog";
import { Stage, type StageHandle, type StageTool } from "./components/Stage";
import { TopBar } from "./components/TopBar";
import { useApp, type PanelId } from "./state/useApp";

const PANELS: { id: PanelId; label: string }[] = [
  { id: "groups", label: "Группы" },
  { id: "order", label: "Порядок" },
  { id: "layout", label: "Раскладка" },
  { id: "palettes", label: "Палитры" },
];

export const App: React.FC = () => {
  const app = useApp();
  const { touch, link, tab } = app;
  const stage = useRef<StageHandle>(null);
  const [tool, setTool] = useState<StageTool>("select");
  const [additive, setAdditive] = useState(false);
  /** Parts are being picked one after another; ends together with the selection. */
  const [more, setMore] = useState(false);
  useEffect(() => {
    if (app.picked.length === 0 || app.hand) setMore(false);
  }, [app.picked.length === 0, app.hand]);
  const [locked, setLocked] = useState(touch);
  const [zoom, setZoom] = useState(1);
  /** On a narrow screen the side panels lie over the grid, so only one is open at a time. */
  const floating = useMediaQuery("(max-width: 900px)");
  const [drawer, setDrawerOpen] = useState(!touch && !floating);
  const [inspector, setInspectorOpen] = useState(!floating);
  const setDrawer = (on: boolean) => {
    setDrawerOpen(on);
    if (on && floating) setInspectorOpen(false);
  };
  const setInspector = (on: boolean) => {
    setInspectorOpen(on);
    if (on && floating) setDrawerOpen(false);
  };
  // The window became narrow: both panels would now lie on top of the grid.
  useEffect(() => {
    if (!floating) return;
    setDrawerOpen(false);
    setInspectorOpen(false);
  }, [floating]);
  const [dialog, setDialog] = useState<"settings" | "send" | "tablet" | "shows" | null>(null);

  const loadPatch = () =>
    app.attempt("Патч не загрузился", async () => {
      const n = await link.loadPatch();
      return n > 0 ? `Загружено приборов: ${n}.` : "MagicQ ответил, но патч пустой.";
    });
  const pullPlan = () =>
    app.attempt("Сетка не загрузилась", async () => {
      const { cells, tabId, folded } = await link.pullPlan();
      app.grids.open(tabId);
      link.setFollow(true);
      if (folded > 0) return `Сетка с пульта: ${cells} яч. Мультиприборы стоят одной клеткой: ${folded}. Разложить их можно на вкладке «Раскладка».`;
      return `Сетка с пульта: ${cells} яч. Изменения на пульте теперь видны здесь сразу.`;
    });

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    const t = e.target as HTMLElement | null;
    const typing = Boolean(t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)));
    if (typing || dialog) return;
    const mod = e.ctrlKey || e.metaKey;
    const onButton = t?.tagName === "BUTTON";
    const step = e.shiftKey ? 5 : 1;
    const arrows: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step],
    };
    const run = (fn: () => void) => {
      e.preventDefault();
      fn();
    };
    if (mod && e.code === "KeyZ") return run(e.shiftKey ? app.redo : app.undo);
    if (mod && e.code === "KeyY") return run(app.redo);
    if (mod && e.code === "KeyA") return run(app.selectAll);
    if (mod) return;
    if (app.placing) {
      if (e.key === "Escape") return run(app.cancelPlacing);
      if (e.code === "KeyR") return run(() => {
        app.setPlaceBy("line");
        app.setLayout({ axis: app.layout.axis === "horizontal" ? "vertical" : "horizontal" });
      });
      if (e.code === "KeyF") return run(() => app.setLayout({ reverse: !app.layout.reverse }));
      return;
    }
    if (e.key === "Escape") return run(() => (app.recorder.job ? app.recorder.cancel() : app.setSelection([])));
    if (e.code === "Home") return run(() => stage.current?.fit());
    if (app.picked.length === 0) return;
    if (e.key === "Enter" && !onButton) return run(() => void app.selectInMagicQ());
    if (locked) return;
    if (arrows[e.key]) return run(() => app.nudge(...arrows[e.key]));
    if (e.key === "Delete" || e.key === "Backspace") return run(app.remove);
    if (e.code === "KeyR") return run(app.rotate);
    if (e.code === "KeyF") return run(app.reverse);
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  return (
    <div className={`shell ${touch ? "is-touch" : ""}`}>
      <TopBar app={app} onShows={() => setDialog("shows")} onSettings={() => setDialog("settings")} onSend={() => setDialog("send")} onTablet={() => setDialog("tablet")} />
      <div className="workspace">
        <nav className="rail" aria-label="Инструменты">
          <RailKey icon={<IconPanelLeft size={16} />} label="Приборы" on={drawer} onClick={() => setDrawer(!drawer)} />
          {floating && <RailKey icon={<IconPanelRight size={16} />} label="Панель" title="Группы, порядок, раскладка, палитры" on={inspector} onClick={() => setInspector(!inspector)} />}
          <hr />
          <RailKey icon={<IconPointer />} label="Выбор" on={tool === "select"} onClick={() => setTool("select")} />
          <RailKey icon={<IconHand size={16} />} label="Двигать" title="Двигать полотно. То же самое: пробел или правая кнопка мыши" on={tool === "pan"} onClick={() => setTool("pan")} />
          <RailKey icon={<IconPlus size={16} />} label="Добавлять" title="Каждый щелчок добавляет к выделению. То же самое: Ctrl" on={additive} onClick={() => setAdditive(!additive)} />
          <RailKey icon={<IconLock />} label="Замок" title="Приборы можно выделять, но нельзя сдвинуть" on={locked} onClick={() => setLocked(!locked)} />
          <hr />
          <RailKey
            icon={app.unit === "head" ? <IconFixture /> : <IconElement />}
            label={app.unit === "head" ? "Прибор" : "Секция"}
            title={app.unit === "head" ? "Мультиприбор выделяется целиком. Нажми, чтобы выбирать отдельные секции" : "Выделяются отдельные секции. Нажми, чтобы выбирать приборы целиком"}
            on={app.unit === "cell"}
            onClick={() => app.setUnit(app.unit === "head" ? "cell" : "head")}
          />
          <hr />
          <RailKey icon={<IconLink size={16} />} label="Сразу" title="Всё, что выделено здесь, сразу выделяется в MagicQ" on={app.auto} onClick={() => app.setAuto(!app.auto)} />
          <RailKey icon={<IconBulb />} label="Свет" title="Показывать яркость приборов с пульта" on={link.levelsOn} onClick={() => link.setLevelsOn(!link.levelsOn)} />
        </nav>

        {drawer && (
          <PatchDrawer
            patch={app.project.patch}
            cells={tab.cells}
            selected={app.selection}
            busy={app.busy}
            onLoad={() => void loadPatch()}
            onFind={(heads) => {
              const set = new Set(heads);
              app.setSelection(tab.cells.filter((c) => set.has(c.headNo)).map((c) => `${c.x},${c.y}`));
            }}
            onPlace={(...args) => {
              app.startPlacing(...args);
              if (floating) setDrawerOpen(false);
            }}
            onCarry={(x, y) => stage.current?.carryOver(x, y)}
            onDrop={(x, y) => stage.current?.drop(x, y) ?? false}
            onDragEnd={app.cancelPlacing}
            onElementCount={app.setElementCount}
            whole={app.layout.whole}
            onWhole={(whole) => app.setLayout({ whole })}
          />
        )}

        <main className="canvas">
          <Stage
            ref={stage}
            gridId={`${app.project.showId ?? ""}|${tab.id}`}
            refit={app.refit}
            width={tab.width}
            height={tab.height}
            cells={tab.cells}
            selection={app.selection}
            widen={app.widen}
            order={app.shownOrder}
            levels={link.levels}
            tool={tool}
            additive={additive || more}
            locked={locked}
            placing={app.placing}
            onSelect={app.setSelection}
            onMove={app.move}
            onPlace={app.placeAt}
            stamp={app.stamp}
            onStamp={app.putDown}
            onZoom={setZoom}
          />
          {app.ready && tab.cells.length === 0 && app.project.patch.length === 0 && (
            <div className="empty-grid">
              <h2>Приборов ещё нет</h2>
              <p>Загрузи их из MagicQ и расставь здесь.</p>
              <Button tone="lamp" disabled={app.busy} onClick={() => void loadPatch()}>Загрузить приборы</Button>
            </div>
          )}
          {link.follow && tab.mirror && link.state === "online" && !link.planOpen && (
            <div className="follow-note">
              На пульте закрыт вид Plan, следить не за чем.
              <Button tone="quiet" disabled={app.busy} onClick={() => void pullPlan()}>Открыть Plan</Button>
            </div>
          )}
          <div className="zoom" role="group" aria-label="Масштаб">
            <Button tone="quiet" icon={<span aria-hidden="true">−</span>} aria-label="Дальше" onClick={() => stage.current?.zoomBy(0.8)} />
            <output>{Math.round(zoom * 100)}%</output>
            <Button tone="quiet" icon={<span aria-hidden="true">+</span>} aria-label="Ближе" onClick={() => stage.current?.zoomBy(1.25)} />
            <Button tone="quiet" icon={<IconMaximize />} aria-label="Показать всё" title="Показать всё (Home)" onClick={() => stage.current?.fit()} />
            {!floating && <Button tone="quiet" icon={<IconPanelRight />} on={inspector} aria-label="Панель справа" title="Панель справа" onClick={() => setInspector(!inspector)} />}
          </div>
          <ActionBar app={app} panelOpen={inspector} onOpenPanel={() => setInspector(true)} onPull={() => void pullPlan()} more={more} onMore={setMore} />
          <AnimatePresence>
            {app.toast && (
              <m.div
                key={app.toast.id}
                className="toast"
                data-tone={app.toast.tone}
                role={app.toast.tone === "error" ? "alert" : "status"}
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, transition: { duration: 0.12 } }}
                onClick={app.dismissToast}
              >
                {app.toast.text}
              </m.div>
            )}
          </AnimatePresence>
        </main>

        {inspector && (
          <aside className="inspector" aria-label="Панель">
            <div className="inspector-tabs" role="tablist">
              {PANELS.map((p) => (
                <button key={p.id} type="button" role="tab" aria-selected={app.panel === p.id} onClick={() => app.setPanel(p.id)}>
                  <span>{p.label}</span>
                </button>
              ))}
            </div>
            <div className="inspector-body" role="tabpanel" key={app.panel}>
              {app.panel === "groups" && <GroupsPanel app={app} />}
              {app.panel === "order" && <OrderPanel app={app} onPlay={() => stage.current?.playOrder()} />}
              {app.panel === "layout" && <LayoutPanel key={`${tab.id}|${tab.groupNo ?? 0}`} app={app} onPull={() => void pullPlan()} />}
              {app.panel === "palettes" && <PalettesPanel app={app} />}
            </div>
            <footer className="console-keys">
              <Button onClick={() => void app.consoleAction("locate")}>Locate</Button>
              <Button onClick={() => void app.consoleAction("highlight")}>Highlight</Button>
              <Button title="Очищает программер на пульте" onClick={() => void app.consoleAction("clear")}>Clear</Button>
            </footer>
          </aside>
        )}
      </div>
      {dialog === "settings" && <SettingsDialog app={app} onClose={() => setDialog(null)} />}
      {dialog === "shows" && <ShowsDialog app={app} onClose={() => setDialog(null)} />}
      {dialog === "send" && <SendDialog app={app} onClose={() => setDialog(null)} />}
      {dialog === "tablet" && <TabletDialog onClose={() => setDialog(null)} />}
    </div>
  );
};

function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (changed) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", changed);
      return () => list.removeEventListener("change", changed);
    },
    () => window.matchMedia(query).matches
  );
}

const RailKey: React.FC<{ icon: React.ReactNode; label: string; title?: string; on: boolean; onClick: () => void }> = ({
  icon, label, title, on, onClick,
}) => (
  <button type="button" className="rail-key" aria-pressed={on} title={title ?? label} onClick={onClick}>
    {icon}
    <span>{label}</span>
  </button>
);
