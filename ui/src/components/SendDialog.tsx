import React, { useState } from "react";
import { errorText } from "../state/useConsole";
import type { AppModel } from "../state/useApp";
import { pushTargetOf } from "../utils/liveLink";
import { headsWord } from "../utils/plural";
import { Button, Dialog, Field, Segmented, Stepper } from "./controls";

/** One question before the grid starts to live on the console: which grid there becomes this one. */
export const SendDialog: React.FC<{ app: AppModel; onClose: () => void }> = ({ app, onClose }) => {
  const { link, tab } = app;
  const [kind, setKind] = useState<"group" | "grid">(tab.groupNo ? "group" : "grid");
  const [no, setNo] = useState(tab.groupNo || (tab.groupNo ? 0 : pushTargetOf(tab)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [bound, setBound] = useState(false);
  const heads = new Set(tab.cells.map((c) => c.headNo)).size;
  const name = kind === "group" ? `Сетка группы ${no}` : `Сетка ${no}`;

  // The number has to be in the project before the grid is sent with it.
  React.useEffect(() => {
    if (!bound) return;
    setBound(false);
    link
      .startPush()
      .then(({ seen }) => {
        app.notify(
          seen
            ? `${name} на пульте обновлена. Дальше каждая правка уходит сама.`
            : `${name} отправлена. На пульте сейчас открыта другая, поэтому проверить не могу.`,
          seen ? "ok" : "info"
        );
        onClose();
      })
      .catch((e) => setError(errorText(e)))
      .finally(() => setBusy(false));
  }, [bound]);

  return (
    <Dialog title="Отправлять сетку в MagicQ" narrow onClose={onClose}>
      <div className="settings">
        {!link.linkFolder ? (
          <>
            <p>MagicQ берёт сетки из своей папки шоу. Покажи её один раз, дальше всё идёт само.</p>
            {app.remote ? (
              <p className="empty-note">Папку можно выбрать только на самом компьютере.</p>
            ) : (
              <Button tone="lamp" onClick={() => void link.chooseFolder().catch((e) => setError(errorText(e)))}>Выбрать папку</Button>
            )}
          </>
        ) : (
          <>
            <Field label="Куда">
              <Segmented
                label="Куда"
                value={kind}
                onChange={(k) => {
                  setKind(k);
                  setNo(0);
                }}
                options={[{ value: "grid", label: "Сетка" }, { value: "group", label: "Группа" }]}
              />
            </Field>
            <Field label={kind === "group" ? "Номер группы" : "Номер сетки"} hint={kind === "grid" ? "Виден в Outputs слева сверху: Grid 1" : undefined}>
              <Stepper key={kind} label="Номер" min={0} max={kind === "group" ? 5000 : 99} zero="нет" value={no} onChange={setNo} />
            </Field>
            {no > 0 && <p>{name} на пульте станет такой же, как здесь: {heads} {headsWord(heads)}. То, что в ней сейчас, заменится.</p>}
            <Button
              tone="lamp"
              disabled={no === 0 || busy || tab.cells.length === 0}
              onClick={() => {
                setError("");
                setBusy(true);
                app.grids.bind(kind, no);
                setBound(true);
              }}
            >
              {busy ? "Отправляю" : "Отправлять"}
            </Button>
          </>
        )}
        {error && <p className="note-bad">{error}</p>}
      </div>
    </Dialog>
  );
};
