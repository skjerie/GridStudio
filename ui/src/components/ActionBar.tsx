import React, { useState } from "react";
import type { AppModel } from "../state/useApp";
import { getOrderModeLabel } from "../utils/geometryOrder";
import { elementsWord, headsWord, plural } from "../utils/plural";
import { Button, Segmented, Stepper, WholeChoice } from "./controls";
import { IconPlus, IconRecord, IconTrash } from "./Icons";
import { AnimatePresence, m } from "./motion";
import { ShowAsk } from "./ShowsDialog";

/** The one place for "what can I do right now": placing, recording, a clash with the console, or the selection. */
export const ActionBar: React.FC<{ app: AppModel; panelOpen: boolean; onOpenPanel: () => void; onPull: () => void; more: boolean; onMore: (on: boolean) => void }> = ({ app, panelOpen, onOpenPanel, onPull, more, onMore }) => {
  const { recorder, link } = app;
  const kind = recorder.job ? "record" : app.hand ? "place" : app.shows.asks ? "show" : link.conflict ? "conflict" : link.unclear ? "unclear" : app.picked.length > 0 || app.route ? "select" : app.offerSections ? "sections" : null;
  return (
    <div className="action-dock">
      <AnimatePresence mode="popLayout" initial={false}>
        {kind && (
          <m.div
            key={kind}
            className={`action-bar is-${kind}`}
            role="region"
            aria-label="Действия"
            initial={{ y: 16, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 10, opacity: 0, transition: { duration: 0.1 } }}
            transition={{ type: "spring", stiffness: 520, damping: 38 }}
          >
            {kind === "record" && <Recording app={app} />}
            {kind === "place" && <Placing app={app} />}
            {kind === "show" && <ShowAsk app={app} />}
            {kind === "conflict" && (
              <>
                <p>
                  {link.conflictIsOther
                    ? "На пульте открыта другая сетка. В живой есть твои правки, их не будет."
                    : "Сетку поменяли и здесь, и на пульте. Какую оставить?"}
                </p>
                <Button tone="lamp" onClick={() => link.resolveConflict("console")}>{link.conflictIsOther ? "Показать с пульта" : "Из MagicQ"}</Button>
                <Button onClick={() => link.resolveConflict("mine")}>{link.conflictIsOther ? "Оставить мою" : "Мою"}</Button>
              </>
            )}
            {kind === "unclear" && (
              <>
                <p>На пульте другая сетка, а под ней выделенные приборы.</p>
                <Button tone="lamp" title="Выделение на пульте снимется" onClick={onPull}>Взять сетку</Button>
              </>
            )}
            {kind === "sections" && (
              <>
                <p>
                  {app.multi.folded.length} {plural(app.multi.folded.length, "мультиприбор стоит", "мультиприбора стоят", "мультиприборов стоят")} одной клеткой.
                  Разложить на секции?
                </p>
                <Button tone={app.multi.better === "x" ? "lamp" : "key"} onClick={() => app.unfold("x")}>Лёжа</Button>
                <Button tone={app.multi.better === "y" ? "lamp" : "key"} onClick={() => app.unfold("y")}>Стоя</Button>
                <Button tone="quiet" title="Потом можно на вкладке «Раскладка»" onClick={app.keepFolded}>Не надо</Button>
              </>
            )}
            {kind === "select" && <Selected app={app} panelOpen={panelOpen} onOpenPanel={onOpenPanel} more={more} onMore={onMore} />}
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
};

const Selected: React.FC<{ app: AppModel; panelOpen: boolean; onOpenPanel: () => void; more: boolean; onMore: (on: boolean) => void }> = ({ app, panelOpen, onOpenPanel, more, onMore }) => {
  const elements = app.unit === "cell" && app.hasElements;
  const plan = app.groupPlan;
  const groups = app.byGroups && plan.ok ? plan.groups.length : 0;
  return (
    <>
      <p className="tally">
        <b>{groups || (elements ? app.outgoing.length : app.outgoingHeads)}</b>
        {groups
          ? plural(groups, "группа", "группы", "групп")
          : elements ? elementsWord(app.outgoing.length) : headsWord(app.outgoingHeads)}
      </p>
      {app.picked.length > 0 && (
        <Button on={more} icon={<IconPlus />} title="Обведи следующую часть, она добавится к этой. Щелчок по выбранному прибору убирает его" onClick={() => onMore(!more)}>
          {more ? "Обведи ещё" : "Ещё часть"}
        </Button>
      )}
      <Segmented
        label="Чем выделять в MagicQ"
        value={app.byGroups ? "groups" : "heads"}
        onChange={(v) => app.setByGroups(v === "groups")}
        options={[
          { value: "heads", label: "головами", title: "Каждый прибор по порядку номеров на сетке" },
          { value: "groups", label: "группами", title: plan.ok ? `Группы ${plan.groups.map((g) => g.id).join(", ")}. В эффекте заработает Within Groups` : plan.why },
        ]}
      />
      <Button tone="lamp" title="Enter" onClick={() => void app.selectInMagicQ()}>Выделить в MagicQ</Button>
      <Button tone="rec" icon={<IconRecord />} title="Записать группу: выделит приборы и включит запись на пульте" onClick={() => app.record()}>
        Записать
      </Button>
      {!panelOpen && (
        <Button
          title="Порядок приборов в выделении"
          onClick={() => {
            app.setPanel("order");
            onOpenPanel();
          }}
        >
          {app.route ? "Маршрут" : getOrderModeLabel(app.mode)}
        </Button>
      )}
      <Button tone="quiet" title="Снять выделение и порядок (Esc снимает только выделение)" onClick={app.resetSelection}>Сбросить</Button>
      {app.picked.length > 0 && (
        <Button tone="quiet" icon={<IconTrash />} title="Убрать с сетки (Delete)" aria-label="Убрать с сетки" onClick={app.remove} />
      )}
    </>
  );
};

const Placing: React.FC<{ app: AppModel }> = ({ app }) => {
  const { layout, setLayout, placeBy } = app;
  const hand = app.hand!;
  const sections = Math.max(...hand.map((h) => (h.elementNo ? 1 : h.elementCount ?? 1)));
  const multi = sections > 1 && !layout.whole;
  const byCell = placeBy === "cells";
  const tap = app.touch ? "коснись" : "щёлкни";
  return (
    <>
      <p className="tally" title="Занятые клетки пропускаются. Что не поместилось, останется в руке для следующего места">
        <b>{hand.length}</b>
        {byCell ? `${tap}: встанет следующий. Или веди по клеткам` : `${tap} по месту или веди по клеткам`}
      </p>
      {sections > 1 && <WholeChoice whole={layout.whole} sections={sections} onChange={(whole) => setLayout({ whole })} />}
      <Segmented
        label="Как ставить"
        value={byCell ? "cells" : layout.axis}
        onChange={(v) => {
          app.setPlaceBy(v === "cells" ? "cells" : "line");
          if (v !== "cells") setLayout({ axis: v });
        }}
        options={[
          { value: "horizontal", label: "в ряд", title: "Клавиша R меняет ряд и столбец" },
          { value: "vertical", label: "в столбец", title: "Клавиша R меняет ряд и столбец" },
          { value: "cells", label: "по клеткам", title: "Каждый щелчок ставит следующий прибор" },
        ]}
      />
      {!byCell && (
        <label className="inline">
          по <Stepper label="Приборов в линии" zero="все" value={layout.perLine} max={128} onChange={(perLine) => setLayout({ perLine })} />
        </label>
      )}
      {multi && (
        <Segmented
          label="Секции"
          value={layout.elementAxis}
          onChange={(elementAxis) => setLayout({ elementAxis })}
          options={[
            { value: "horizontal", label: "лёжа" },
            { value: "vertical", label: "стоя" },
          ]}
        />
      )}
      {multi && (
        <label className="inline">
          секций <Stepper label="Секций в линии" zero="все" value={layout.elementsPerLine} max={64} onChange={(elementsPerLine) => setLayout({ elementsPerLine })} />
        </label>
      )}
      {!byCell && layout.perLine > 0 && <Button on={layout.snake} title="Каждая вторая линия идёт обратно" onClick={() => setLayout({ snake: !layout.snake })}>Змейка</Button>}
      <Button on={layout.reverse} title="Клавиша F" onClick={() => setLayout({ reverse: !layout.reverse })}>С конца</Button>
      {!byCell && <Button title="Без прицеливания, под тем, что уже стоит" onClick={app.placeBelow}>Вниз</Button>}
      {app.strokes > 0 && <Button title="Вернуть последние в руку (Ctrl+Z)" onClick={app.undo}>Назад</Button>}
      <Button tone="quiet" title="Esc" onClick={app.cancelPlacing}>{app.strokes > 0 ? "Хватит" : "Отмена"}</Button>
    </>
  );
};

const Recording: React.FC<{ app: AppModel }> = ({ app }) => {
  const { recorder } = app;
  const [slot, setSlot] = useState("");
  const { index, total } = recorder.position!;
  return (
    <>
      <span className="rec-lamp" aria-hidden="true" />
      <p>
        Нажми слот в окне GROUP на пульте
        <small>{recorder.job!.label}{total > 1 && ` (${index} из ${total})`}</small>
      </p>
      <form
        className="inline"
        onSubmit={(e) => {
          e.preventDefault();
          const n = parseInt(slot, 10);
          if (n > 0) {
            recorder.bindTo(n);
            setSlot("");
          }
        }}
      >
        <input className="input slot" inputMode="numeric" placeholder="или номер" aria-label="Номер записанной группы" value={slot} onChange={(e) => setSlot(e.target.value.replace(/\D/g, ""))} />
        {slot && <Button type="submit">Привязать</Button>}
      </form>
      {total > 1 && <Button onClick={recorder.skip}>Пропустить</Button>}
      <Button tone="quiet" onClick={recorder.cancel}>Закончить</Button>
    </>
  );
};
