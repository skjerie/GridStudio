import React, { useEffect, useState } from "react";
import type { AppModel } from "../state/useApp";
import { headsWord, plural } from "../utils/plural";
import type { ShowInfo } from "../utils/shows";
import { Button, Dialog, Field, Section, Segmented } from "./controls";
import { IconEdit, IconTrash } from "./Icons";

const savedAt = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const time = d.toLocaleTimeString("ru", { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? `сегодня в ${time}` : `${d.toLocaleDateString("ru", { day: "numeric", month: "long" })}, ${time}`;
};

const about = (s: ShowInfo) =>
  [`${s.grids} ${plural(s.grids, "сетка", "сетки", "сеток")}`, s.heads > 0 && `${s.heads} ${headsWord(s.heads)}`, savedAt(s.saved)].filter(Boolean).join(", ");

export const ShowsDialog: React.FC<{ app: AppModel; onClose: () => void }> = ({ app, onClose }) => {
  const { shows } = app;
  const fresh = shows.match?.kind === "new" ? shows.consoleShow! : "";
  const [name, setName] = useState(fresh);
  const [from, setFrom] = useState<"blank" | "copy">("blank");
  const [renaming, setRenaming] = useState("");
  const [removing, setRemoving] = useState("");
  useEffect(() => void shows.refresh(), []);
  const list = [...shows.list].sort((a, b) => b.saved.localeCompare(a.saved));

  const run = async (what: string, job: () => Promise<string | void>, close = false) => {
    if ((await app.attempt(what, job)) && close) onClose();
  };

  return (
    <Dialog title="Шоу" onClose={onClose}>
      <div className="settings">
        <p>У каждого шоу свои сетки, выборки, приборы и настройки пульта. Всё сохраняется само.</p>
        <ul className="shows">
          {list.map((s) => {
            const isOpen = s.id === shows.open?.id;
            const live = shows.consoleShow && s.consoleShows.some((n) => n.toLowerCase() === shows.consoleShow!.toLowerCase());
            if (removing === s.id) {
              return (
                <li key={s.id} className="show-ask">
                  <p>Удалить «{s.name}» со всеми сетками?</p>
                  <Button tone="rec" onClick={() => void run("Шоу не удалилось", async () => { await shows.remove(s.id); setRemoving(""); })}>Удалить</Button>
                  <Button tone="quiet" onClick={() => setRemoving("")}>Оставить</Button>
                </li>
              );
            }
            return (
              <li key={s.id} className={isOpen ? "is-open" : ""}>
                {renaming === s.id ? (
                  <input
                    className="input"
                    autoFocus
                    aria-label="Имя шоу"
                    maxLength={80}
                    defaultValue={s.name}
                    onFocus={(e) => e.target.select()}
                    onBlur={(e) => {
                      const next = e.target.value.trim();
                      setRenaming("");
                      if (next && next !== s.name) void run("Имя не сохранилось", () => shows.rename(s.id, next));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                      if (e.key === "Escape") {
                        e.preventDefault();
                        e.currentTarget.value = s.name;
                        e.currentTarget.blur();
                      }
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    className="show-main"
                    aria-current={isOpen || undefined}
                    disabled={app.busy}
                    title={s.consoleShows.length > 0 ? `На пульте: ${s.consoleShows.join(", ")}` : "Ещё не открывалось вместе с пультом"}
                    onClick={() => (isOpen ? onClose() : void run("Шоу не открылось", async () => { await shows.switchTo(s.id); return `Открыто шоу «${s.name}».`; }, true))}
                  >
                    <b>{s.name}</b>
                    <small>{about(s)}</small>
                    {live && <span className="show-live">на пульте</span>}
                  </button>
                )}
                <Button tone="quiet" icon={<IconEdit />} aria-label={`Переименовать «${s.name}»`} title="Переименовать" onClick={() => setRenaming(s.id)} />
                {!app.remote && (
                  <Button tone="quiet" icon={<IconTrash />} disabled={isOpen} aria-label={`Удалить «${s.name}»`} title={isOpen ? "Открытое шоу удалить нельзя" : "Удалить"} onClick={() => setRemoving(s.id)} />
                )}
              </li>
            );
          })}
        </ul>

        <Section title="Новое шоу">
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              void run("Шоу не создалось", async () => { await shows.create(name, from === "copy"); return `Создано шоу «${name.trim()}».`; }, true);
            }}
          >
            <input className="input" aria-label="Имя нового шоу" placeholder="Имя" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
            <Button tone="lamp" type="submit" disabled={app.busy || !name.trim()}>Создать</Button>
          </form>
          <Field label="Сетки">
            <Segmented
              label="Сетки нового шоу"
              value={from}
              onChange={setFrom}
              options={[{ value: "blank", label: "Пустые" }, { value: "copy", label: "Копия открытых" }]}
            />
          </Field>
          <p className="empty-note">
            {fresh
              ? `Будет привязано к шоу «${fresh}», которое сейчас открыто на пульте.`
              : "Открой потом нужное шоу на пульте, и программа запомнит, что они вместе."}
          </p>
        </Section>
      </div>
    </Dialog>
  );
};

/** The console has another show open: what to do with the grids here. */
export const ShowAsk: React.FC<{ app: AppModel }> = ({ app }) => {
  const { shows } = app;
  const name = shows.consoleShow!;
  const owner = shows.match?.kind === "other" ? shows.match.show : null;
  const waiting = owner && shows.open?.consoleShows.length === 0;
  return (
    <>
      <p>
        {waiting
          ? `На пульте пока «${name}». Открой там новое шоу, приборы придут сами.`
          : owner ? `На пульте открыто «${name}», а здесь «${shows.open?.name}».` : `На пульте «${name}», здесь такого шоу ещё нет.`}
      </p>
      {owner ? (
        <Button tone={waiting ? "key" : "lamp"} disabled={app.busy} onClick={() => void app.attempt("Шоу не открылось", () => shows.switchTo(owner.id))}>
          Открыть «{owner.name}»
        </Button>
      ) : (
        <Button tone="lamp" disabled={app.busy} onClick={() => void app.attempt("Шоу не создалось", async () => { await shows.create(name, false); return `Создано шоу «${name}».`; })}>
          Новое шоу
        </Button>
      )}
      <Button
        disabled={app.busy}
        title={`Шоу «${name}» на пульте будет открывать здесь «${shows.open?.name}»`}
        onClick={() => void app.attempt("Не получилось", async () => { await shows.claim(); return `«${name}» теперь вместе с «${shows.open?.name}».`; })}
      >
        Это оно же
      </Button>
      <Button tone="quiet" onClick={shows.dismiss}>Скрыть</Button>
    </>
  );
};
