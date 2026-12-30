import React, { useEffect, useRef, useState } from "react";
import type { AppModel } from "../state/useApp";
import { pushTargetOf } from "../utils/liveLink";
import { Button } from "./controls";
import { IconClose, IconCopy, IconPlus, IconSettings, IconTablet } from "./Icons";
import { IconRedo, IconUndo } from "./Icons";

export const TopBar: React.FC<{ app: AppModel; onShows: () => void; onSettings: () => void; onSend: () => void; onTablet: () => void }> = ({
  app, onShows, onSettings, onSend, onTablet,
}) => {
  const { link, project, tab } = app;
  const target = pushTargetOf(tab);
  const host = project.magicQUrl.replace(/^https?:\/\//, "");
  const stateText = { online: "на связи", offline: "нет связи", unknown: "ищу" }[link.state];
  const where = tab.groupNo ? `сетка группы ${tab.groupNo}` : `сетка ${target}`;
  const pushHint = !link.push
    ? "Правки отсюда сразу видны на пульте"
    : link.arrived === "seen"
      ? `На пульте обновлена ${where}`
      : link.arrived === "sent"
        ? `Отправлена ${where}. На пульте открыта другая`
        : `Каждая правка уходит на пульт, ${where}`;

  return (
    <header className="topbar">
      <button type="button" className="console-state" data-state={link.state} title={`${host}\nНажми, чтобы изменить`} onClick={onSettings}>
        <i aria-hidden="true" />
        <b>MagicQ</b>
        <span>{stateText}</span>
      </button>
      <div className="live-keys" role="group" aria-label="Живая связь">
        <Button
          on={link.follow}
          title="Сетка из окна Outputs повторяется здесь сама, пока на пульте открыт вид Plan"
          onClick={() => link.setFollow(!link.follow)}
        >
          Следить
        </Button>
        <Button
          on={link.push}
          className={link.pushing ? "is-busy" : link.push && link.arrived ? `is-${link.arrived}` : ""}
          title={pushHint}
          onClick={() => (link.push ? link.setPush(false) : onSend())}
        >
          Отправлять
        </Button>
      </div>
      <Button
        className={`show-key ${app.shows.foreign ? "is-foreign" : ""}`}
        title={app.shows.foreign ? `Шоу «${app.shows.open?.name}». На пульте открыто другое: «${app.shows.consoleShow}»` : "Шоу: открыть другое или создать новое"}
        onClick={onShows}
      >
        {app.shows.open?.name ?? "Шоу"}
      </Button>
      <Tabs app={app} />
      <div className="top-tools">
        <Button tone="quiet" icon={<IconUndo />} disabled={!app.canUndo} aria-label="Отменить" title={app.canUndo ? `Отменить: ${app.canUndo} (Ctrl+Z)` : "Отменять нечего"} onClick={app.undo} />
        <Button tone="quiet" icon={<IconRedo />} disabled={!app.canRedo} aria-label="Вернуть" title={app.canRedo ? `Вернуть: ${app.canRedo} (Ctrl+Y)` : "Возвращать нечего"} onClick={app.redo} />
        {!app.remote && <Button tone="quiet" icon={<IconTablet />} aria-label="Открыть на планшете" title="Открыть на планшете" onClick={onTablet} />}
        <Button tone="quiet" icon={<IconSettings />} aria-label="Настройки" title="Настройки" onClick={onSettings} />
      </div>
    </header>
  );
};

const Tabs: React.FC<{ app: AppModel }> = ({ app }) => {
  const { project, tab, grids } = app;
  const [editing, setEditing] = useState<string | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const show = () => strip.current?.querySelector(".is-open")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    show();
    window.addEventListener("resize", show); // A tablet was turned.
    return () => window.removeEventListener("resize", show);
  }, [tab.id, project.grids!.length]);
  // Counted by hand: Safari on a tablet does not always make a double click of two taps.
  const tapped = useRef({ id: "", at: 0 });
  const tap = (id: string) => {
    const now = performance.now();
    if (tapped.current.id === id && now - tapped.current.at < 400) setEditing(id);
    else grids.open(id);
    tapped.current = { id, at: now };
  };
  return (
    <nav className="tabs" aria-label="Сетки">
      <div className="tab-strip" ref={strip}>
      {project.grids!.map((g) =>
        editing === g.id ? (
          <input
            key={g.id}
            className="input tab-name"
            autoFocus
            aria-label="Имя сетки"
            defaultValue={g.name}
            onFocus={(e) => e.target.select()}
            onBlur={(e) => {
              if (e.target.value.trim() !== g.name) grids.rename(g.id, e.target.value);
              setEditing(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") setEditing(null);
            }}
          />
        ) : (
          <div key={g.id} className={`tab ${g.id === tab.id ? "is-open" : ""}`}>
            <button
              type="button"
              className="tab-main"
              aria-current={g.id === tab.id || undefined}
              title={`${g.name}: ${g.cells.length} яч.\nДвойной щелчок меняет имя.`}
              onClick={() => tap(g.id)}
            >
              {g.mirror && <i className="live-dot" title="Повторяет сетку из MagicQ" />}
              {g.groupNo ? <b>{g.groupNo}</b> : null}
              <span>{g.name}</span>
            </button>
            {g.id === tab.id && (
              <>
                <button type="button" className="tab-act" aria-label={`Копия «${g.name}»`} title="Сделать копию" onClick={() => grids.duplicate(g.id)}><IconCopy size={12} /></button>
                <button
                  type="button"
                  className="tab-act"
                  aria-label={`Закрыть «${g.name}»`}
                  title="Удалить сетку"
                  onClick={() => {
                    grids.remove(g.id);
                    if (g.cells.length > 0) app.notify(`Сетка «${g.name}» удалена. Вернуть можно ${app.touch ? "стрелкой наверху" : "через Ctrl+Z"}.`);
                  }}
                >
                  <IconClose size={11} />
                </button>
              </>
            )}
          </div>
        )
      )}
      </div>
      <Button tone="quiet" icon={<IconPlus />} aria-label="Новая сетка" title="Новая сетка" onClick={grids.add} />
    </nav>
  );
};
