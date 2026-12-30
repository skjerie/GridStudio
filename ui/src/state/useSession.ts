import { useCallback, useEffect, useRef } from "react";
import { fetchRevision, loadSession, saveSession } from "../api";
import type { GridProject } from "../types";
import { normalizeProject, openStudio, type Studio } from "./studio";
import { isDirty, takeRemote } from "./sync";
import { errorText } from "./useConsole";

const SAVE_MS = 500;
/** Asks only our own program on the PC; MagicQ has no part in it. */
const LOOK_MS = 1500;

/** Keeps the open show saved on the PC and the same on every device that has it open. */
export function useSession(
  studio: Studio,
  setStudio: React.Dispatch<React.SetStateAction<Studio>>,
  ready: boolean,
  notify: (text: string, tone?: "info" | "ok" | "error") => void
) {
  const now = useRef(studio);
  now.current = studio;
  const base = useRef(studio.project);
  const revision = useRef(0);
  const running = useRef<Promise<void> | null>(null);
  const failed = useRef(false);

  /** Opens a project as it is on the PC. */
  const adopt = useCallback((raw: GridProject, rev: number) => {
    const next = openStudio(raw);
    base.current = next.project;
    revision.current = rev;
    now.current = next;
    setStudio(next);
  }, [setStudio]);

  const receive = useCallback((raw: GridProject, rev: number) => {
    const theirs = normalizeProject(raw);
    const before = now.current;
    const old = base.current;
    const out = takeRemote(before, old, theirs);
    base.current = out.base;
    revision.current = rev;
    if (out.studio === before) return;
    now.current = out.studio;
    setStudio((cur) => (cur === before ? out.studio : takeRemote(cur, old, theirs).studio));
  }, [setStudio]);

  const exchange = useCallback(async () => {
    const isOpen = (id?: string) => !now.current.project.showId || now.current.project.showId === id;
    for (let i = 0; i < 4; i++) {
      const mine = now.current.project;
      if (isDirty(base.current, mine)) {
        const r = await saveSession(mine, revision.current);
        if (now.current.project.showId !== mine.showId) return;
        if (!r.project) {
          base.current = mine;
          revision.current = r.rev;
          return;
        }
        receive(r.project, r.rev); // Someone else saved in between: put the two together, then save that.
      } else {
        if (i > 0) return;
        const there = await fetchRevision();
        if (!isOpen(there.showId) || there.rev === revision.current) return;
        const s = await loadSession();
        if (!s || !isOpen(s.project.showId)) return;
        receive(s.project, s.rev);
      }
    }
  }, [receive]);

  const sync = useCallback(
    () =>
      (running.current ??= exchange()
        .then(() => void (failed.current = false))
        .finally(() => (running.current = null))),
    [exchange]
  );

  /** Everything done here is on the PC when this ends. */
  const flush = useCallback(async () => {
    await running.current?.catch(() => {});
    await sync();
  }, [sync]);

  const quietly = useCallback(
    () =>
      sync().catch((e) => {
        // Said once; the work stays here and is saved as soon as the PC answers again.
        if (!failed.current && isDirty(base.current, now.current.project)) {
          failed.current = true;
          notify(`Сеанс не сохранён. ${errorText(e)}`, "error");
        }
      }),
    [sync, notify]
  );

  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(quietly, SAVE_MS);
    return () => clearTimeout(t);
  }, [studio.project, ready, quietly]);

  useEffect(() => {
    if (!ready) return;
    const timer = setInterval(() => !document.hidden && void quietly(), LOOK_MS);
    // A tablet that is put aside stops all timers: save on the way out, catch up on the way in.
    const turn = () => void quietly();
    document.addEventListener("visibilitychange", turn);
    window.addEventListener("pageshow", turn);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", turn);
      window.removeEventListener("pageshow", turn);
    };
  }, [ready, quietly]);

  return { adopt, flush };
}

export type Session = ReturnType<typeof useSession>;
