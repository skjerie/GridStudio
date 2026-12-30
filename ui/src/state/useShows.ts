import { useCallback, useEffect, useRef, useState } from "react";
import { bindShow, createShow, deleteShow, fetchShows, loadSession, openShow, renameShow, type StoredShow } from "../api";
import type { GridProject } from "../types";
import { matchShow, type ShowInfo } from "../utils/shows";
import { DEFAULT_GRID, DEFAULT_PROJECT, newId, openStudio, type Studio } from "./studio";
import type { Session } from "./useSession";

/** Asks our own program, which reads the name from MagicQ only when something there has changed. */
const SHOW_MS = 4000;
type Notify = (text: string, tone?: "info" | "ok" | "error") => void;

/**
 * The user's shows, and which of them the console has open. While the console has another one, nothing may flow between
 * it and the grids here: `mustMatch` is asked before every such exchange.
 */
export function useShows(
  studio: Studio,
  { adopt, flush }: Session,
  ready: boolean,
  notify: Notify,
  /** Clears what belongs to the previous show; throws when it cannot be left now. */
  leave: () => void
) {
  const now = useRef(studio);
  now.current = studio;
  const leaving = useRef(leave);
  leaving.current = leave;

  const [list, setList] = useState<ShowInfo[]>([]);
  /** Name of the show on the console: null while it is not known. */
  const [consoleShow, setConsoleShow] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState("");
  const lastSeen = useRef<string | null>(null);
  const turn = useRef(0);

  const showId = studio.project.showId ?? "";
  const open = list.find((s) => s.id === showId);
  const match = consoleShow === null ? null : matchShow(consoleShow, showId, list);
  const foreign = match?.kind === "other" || match?.kind === "new";

  const change = useCallback(async (next: () => Promise<StoredShow>) => {
    if (turn.current % 2 === 1) throw new Error("Шоу уже открывается.");
    leaving.current();
    turn.current += 1;
    // Answers to questions asked about the previous show are of no use from here on.
    try {
      if (now.current.project.showId) await flush();
      const { project, rev } = await next();
      adopt(project, rev);
      setDismissed("");
    } finally {
      turn.current += 1;
    }
  }, [adopt, flush]);

  const switchTo = useCallback(
    (id: string) => change(async () => {
        const { project, rev } = await openShow(id);
        return { project: { ...DEFAULT_PROJECT, ...(project ?? {}), showId: id }, rev };
      }),
    [change]
  );

  /** Whether the console has the open show right now. Throws when the console does not answer. */
  const check = useCallback(async (fresh = false): Promise<boolean> => {
    const started = turn.current;
    const { project } = now.current;
    const s = await fetchShows(project.magicQUrl, fresh);
    if (turn.current !== started || turn.current % 2 === 1) return false;
    setList(s.shows);
    if (project.showId && s.current !== project.showId) {
      // Another device opened another show.
      await change(async () => {
        const there = await loadSession();
        if (!there) throw new Error("Шоу не открылось.");
        return { ...there, project: { ...DEFAULT_PROJECT, ...there.project } };
      });
      return false;
    }
    if (s.consoleShow === null) throw new Error("MagicQ не отвечает.");
    setConsoleShow(s.consoleShow);
    const before = lastSeen.current;
    lastSeen.current = s.consoleShow;
    const m = matchShow(s.consoleShow, project.showId ?? "", s.shows);
    if (m.kind === "claim") {
      setList(await bindShow(project.showId!, s.consoleShow));
      return true;
    }
    if (m.kind === "other" && before !== null && before !== s.consoleShow) {
      // The show was changed on the console just now: its grids follow.
      await switchTo(m.show.id);
      notify(`На пульте открыли «${s.consoleShow}». Здесь теперь шоу «${m.show.name}».`, "ok");
      return false;
    }
    return m.kind === "mine";
  }, [change, switchTo, notify]);

  useEffect(() => {
    if (!ready) return;
    let stopped = false;
    let timer = 0;
    const tick = async () => {
      if (!document.hidden) {
        await check().catch((e) => {
          // A lost connection is shown by the lamp next to "MagicQ"; a show that cannot be left now is tried again.
          if (e instanceof Error && e.name === "ShowBusy") lastSeen.current = "";
        });
      }
      if (!stopped) timer = window.setTimeout(tick, SHOW_MS);
    };
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [ready, check, studio.project.magicQUrl]);

  /** Stops with a clear message unless the console has the open show. */
  const mustMatch = useCallback(async () => {
    if (!(await check())) throw new Error("На пульте открыто другое шоу, поэтому ничего не сделано.");
  }, [check]);

  const create = (name: string, copy: boolean) =>
    change(async () => {
      const { project } = now.current;
      const grid = { ...DEFAULT_GRID, id: newId("grid") };
      const blank = { ...DEFAULT_PROJECT, magicQUrl: project.magicQUrl, osc: project.osc, grids: [grid], activeGridId: grid.id };
      return createShow(name, copy ? project : blank, match?.kind === "new" ? consoleShow! : "");
    });

  return {
    list, open, consoleShow, match, foreign, check, mustMatch, switchTo, create,
    /** A project from a file becomes a show of its own, so the open one is not lost. */
    add: (name: string, project: GridProject) => change(() => createShow(name, openStudio(project).project, "")),
    claim: async () => setList(await bindShow(showId, consoleShow!)),
    rename: async (id: string, name: string) => setList(await renameShow(id, name)),
    remove: async (id: string) => setList(await deleteShow(id)),
    refresh: () => check(true).catch(() => false),
    asks: foreign && dismissed !== `${showId}|${consoleShow}`,
    dismiss: () => setDismissed(`${showId}|${consoleShow}`),
  };
}

export type Shows = ReturnType<typeof useShows>;
