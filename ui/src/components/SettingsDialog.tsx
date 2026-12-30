import React, { useEffect, useState } from "react";
import { clearOscLogs, fetchLanInfo, testConsoleConnection, type ConsoleTestResult, type LanInfoResponse } from "../api";
import type { AppModel } from "../state/useApp";
import { errorText } from "../state/useConsole";
import { patchProject } from "../state/studio";
import { Button, Dialog, Field, Section, Segmented, Stepper, Toggle } from "./controls";

const RECENT_KEY = "mq_recent_console_ips";

function recentHosts(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((x) => typeof x === "string" && x) : [];
  } catch {
    return [];
  }
}

export const SettingsDialog: React.FC<{ app: AppModel; onClose: () => void }> = ({ app, onClose }) => {
  const { project, link, files } = app;
  const { osc } = project;
  const url = (() => {
    try {
      return new URL(project.magicQUrl);
    } catch {
      return new URL("http://127.0.0.1:8080");
    }
  })();
  const [host, setHost] = useState(url.hostname);
  const [httpPort, setHttpPort] = useState(Number(url.port) || 80);
  const [recent, setRecent] = useState(recentHosts);
  const [test, setTest] = useState<ConsoleTestResult | string | null>(null);

  const setOsc = (change: Partial<typeof osc>) =>
    app.setStudio((s) => patchProject(s, (p) => ({ ...p, osc: { ...p.osc, ...change } })));

  const connect = () =>
    app.attempt("Адрес не принят", async () => {
      setTest(null);
      const r = await testConsoleConnection({
        host, httpPort, oscPort: osc.oscPort, crepPort: osc.crepPort, transport: osc.transport,
      });
      setTest(r);
      app.setStudio((s) =>
        patchProject(s, (p) => ({
          ...p,
          magicQUrl: r.httpUrl,
          // On this PC the program finds the right listener itself; a console on the network has one address.
          osc: { ...p.osc, host: r.isLocal ? (p.osc.host === "127.0.0.1" ? p.osc.host : "auto") : r.host },
        }))
      );
      link.setState(r.httpOk ? "online" : "offline");
      if (r.httpOk) {
        const next = [r.host, ...recent.filter((x) => x !== r.host)].slice(0, 5);
        setRecent(next);
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      }
    });

  return (
    <Dialog title="Настройки" onClose={onClose}>
      <div className="settings">
        <Section title="Связь с MagicQ">
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              void connect();
            }}
          >
            <input className="input" aria-label="Адрес пульта" placeholder="127.0.0.1" value={host} onChange={(e) => setHost(e.target.value)} />
            <Stepper label="Порт веб-сервера" min={1} max={65535} value={httpPort} onChange={setHttpPort} />
            <Button tone="lamp" type="submit" disabled={app.busy}>Подключить</Button>
          </form>
          {recent.length > 1 && (
            <div className="chips">
              {recent.map((ip) => (
                <button key={ip} type="button" className="chip" onClick={() => setHost(ip)}>{ip}</button>
              ))}
            </div>
          )}
          {test && typeof test !== "string" && (
            <p className={test.httpOk ? "note-ok" : "note-bad"}>
              {test.httpOk ? `Отвечает за ${test.latencyMs} мс. Команды идут на ${test.oscTarget}.` : test.httpMessage}
            </p>
          )}
          <Field label="Команды идут через">
            <Segmented
              label="Команды идут через"
              value={osc.transport}
              onChange={(transport) => setOsc({ transport })}
              options={[
                { value: "osc_rpc", label: "OSC" },
                { value: "crep_udp", label: "Remote (UDP)" },
              ]}
            />
          </Field>
          <Field label={osc.transport === "osc_rpc" ? "Порт OSC на приём" : "Порт Remote"}>
            <Stepper
              label="Порт команд"
              min={1}
              max={65535}
              value={osc.transport === "osc_rpc" ? osc.oscPort : osc.crepPort}
              onChange={(n) => setOsc(osc.transport === "osc_rpc" ? { oscPort: n } : { crepPort: n })}
            />
          </Field>
          <Field label="Пауза между командами, мс" hint="Больше, если пульт теряет приборы">
            <Stepper label="Пауза между командами" min={0} max={500} value={osc.cmdDelayMs} onChange={(cmdDelayMs) => setOsc({ cmdDelayMs })} />
          </Field>
        </Section>

        <Section title="Отправка сетки в MagicQ">
          <p>
            Программа кладёт файл сетки в папку, из которой его читает MagicQ, и просит пульт перечитать только
            эту сетку. Обычно это папка show. Другие файлы программа не открывает и не меняет.
          </p>
          <p className="note-bad">
            Сетка на пульте с тем же номером заменится целиком. Прежний файл сетки сохранится рядом с пометкой bak.
          </p>
          <div className="row">
            <Button tone={link.linkFolder ? "key" : "lamp"} disabled={app.remote} onClick={() => void app.attempt("Папка не выбрана", async () => void (await link.chooseFolder()))}>
              {link.linkFolder ? "Сменить папку" : "Выбрать папку"}
            </Button>
            {link.linkFolder && !app.remote && <Button tone="quiet" onClick={() => void app.attempt("Не получилось", link.forgetFolder)}>Отключить</Button>}
          </div>
          {link.linkFolder && <p className="path">{link.linkFolder}</p>}
          {app.remote && <p className="empty-note">Папку можно выбрать только на самом компьютере.</p>}
        </Section>

        {!app.remote && (
          <Section title="Файлы">
            <div className="chips">
              <button type="button" className="chip" onClick={() => void files.importGrid()}>Открыть сетку CSV</button>
              <button type="button" className="chip" onClick={() => void files.exportGrid()}>Сохранить сетку CSV</button>
              <button type="button" className="chip" onClick={() => void files.importPatch()}>Открыть патч CSV</button>
              <button type="button" className="chip" onClick={() => void files.openProject()}>Открыть проект</button>
              <button type="button" className="chip" onClick={() => void files.saveProject()}>Сохранить проект</button>
            </div>
            <p className="empty-note">Текущая работа сохраняется сама. Проект нужен, чтобы перенести её на другой компьютер.</p>
          </Section>
        )}

        <Section title="Экран">
          <Toggle
            checked={app.touch}
            onChange={app.setTouch}
            label="Крупные кнопки для пальцев"
            hint="Включаются сами после первого касания экрана"
          />
        </Section>

        <Section
          title="Журнал команд"
          action={link.logs.length > 0 && (
            <Button tone="quiet" onClick={() => { void clearOscLogs(); link.setLogs([]); }}>Очистить</Button>
          )}
        >
          {link.logs.length === 0 ? (
            <p className="empty-note">Здесь видно всё, что ушло на пульт.</p>
          ) : (
            <ol className="log">
              {[...link.logs].slice(-120).reverse().map((l) => (
                <li key={l.seq} data-level={l.level}>
                  <time>{l.timestamp}</time>
                  <span>{l.message}</span>
                </li>
              ))}
            </ol>
          )}
        </Section>
      </div>
    </Dialog>
  );
};

export const TabletDialog: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [info, setInfo] = useState<LanInfoResponse | null>(null);
  const [error, setError] = useState("");
  const load = (ip?: string) => fetchLanInfo(ip).then(setInfo).catch((e) => setError(errorText(e)));
  useEffect(() => {
    void load();
  }, []);
  return (
    <Dialog title="Открыть на планшете" narrow onClose={onClose}>
      {error && <p className="note-bad">{error}</p>}
      {info && (
        <div className="tablet">
          <div className="qr" dangerouslySetInnerHTML={{ __html: info.qrSvg }} />
          <p>Наведи камеру планшета или телефона. Он должен быть в той же сети, что и компьютер.</p>
          <p className="path">{info.lanUrl}</p>
          {info.adapters.length > 1 && (
            <div className="chips">
              {info.adapters.map((a) => (
                <button key={a.ip} type="button" className="chip" aria-pressed={a.ip === info.lanIp} title={a.name} onClick={() => void load(a.ip)}>
                  {a.kind} {a.ip}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
};
