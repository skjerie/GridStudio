import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchHealth,
  fetchLiveGroups,
  fetchLiveOutputs,
  fetchLivePlan,
  fetchPatchHttp,
  forgetLinkFolder,
  pickLinkFolder,
  pushGrid,
  sendConsoleActionOsc,
} from "../api";
import type { GridCell, GridTab, LivePlanResult, OccupiedGroup, OscLogEntry, PatchHead } from "../types";
import { dressPlanCells, layoutSignature, maybeSpares, mergePatch, pushTargetOf, sameHeads, samePatch, withoutSpares } from "../utils/liveLink";
import { foldedHeads, sectionCounts } from "../utils/sections";
import type { Shows } from "./useShows";
import { activeTab, followPlan, keepLocal, patchProject, signatureOf, type Studio } from "./studio";

export type ConsoleState = "unknown" | "online" | "offline";
export type Notify = (text: string, tone?: "info" | "ok" | "error") => void;
type SetStudio = React.Dispatch<React.SetStateAction<Studio>>;

const GROUPS_MS = 6000;
const OFFLINE_MS = 12000;
const FOLLOW_KEY = "gridstudio_follow";
const PATCH_MS = 60000;
const FOLLOW_MS = 2000;
const LEVELS_MS = 700;
const PUSH_DELAY_MS = 300;
const PLAN_VIEW = 5;

const differs = (a: GridCell, b: GridCell) =>
  a.dmx !== b.dmx || a.modelName !== b.modelName || a.label !== b.label || a.role !== b.role || Boolean(a.missing) !== Boolean(b.missing);

/** MagicQ takes a grid without answering, so the only proof is its own Outputs window, when that grid is open there. */
async function seenOnConsole(url: string, tab: GridTab): Promise<boolean> {
  const sig = signatureOf(tab);
  for (let i = 0; i < 3; i++) {
    await new Promise((r) => setTimeout(r, 350));
    const out = await fetchLiveOutputs(url).catch(() => null);
    if (!out || out.view !== PLAN_VIEW || !out.plan) return false;
    const plan = withoutSpares(out.plan, tab);
    if (layoutSignature(plan.cells, plan.width, plan.height) === sig) return true;
  }
  return false;
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Runs `task` again and again, each time `delay()` after the previous run ended. Sleeps in a hidden window. */
function useLoop(task: () => Promise<number>, active: boolean, key: string) {
  const latest = useRef(task);
  latest.current = task;
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let timer = 0;
    const tick = async () => {
      const next = document.hidden ? 1500 : await latest.current();
      if (!stopped) timer = window.setTimeout(tick, next);
    };
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [active, key]);
}

/**
 * Everything that flows between the project and MagicQ on its own. Background reads only look at the
 * console's web pages; soft buttons (which switch the console's windows) are pressed only by the user's click.
 */
export function useConsole(studio: Studio, setStudio: SetStudio, ready: boolean, notify: Notify, shows: Shows) {
  const { check, mustMatch, foreign } = shows;
  const showId = studio.project.showId ?? "";
  const now = useRef(studio);
  now.current = studio;
  const url = studio.project.magicQUrl;

  const [state, setState] = useState<ConsoleState>("unknown");
  const [groups, setGroups] = useState<OccupiedGroup[]>([]);
  const [logs, setLogs] = useState<OscLogEntry[]>([]);
  const [levels, setLevels] = useState<Record<number, number>>({});
  const [levelsOn, setLevelsOn] = useState(false);
  const [follow, setFollowState] = useState(() => localStorage.getItem(FOLLOW_KEY) === "1");
  const setFollow = useCallback((on: boolean) => {
    setFollowState(on);
    localStorage.setItem(FOLLOW_KEY, on ? "1" : "0");
  }, []);
  const [view, setView] = useState(0);
  /** Both sides changed. `other` means a different grid is open there, not another version of this one. */
  const [conflict, setConflict] = useState<LivePlanResult | null>(null);
  /** Another grid is open on the console and heads selected there hang under it, so its size cannot be told. */
  const [unclear, setUnclear] = useState(false);
  const [linkFolder, setLinkFolder] = useState("");
  const [documentsDir, setDocumentsDir] = useState("");
  const [push, setPush] = useState(false);
  const [pushing, setPushing] = useState(false);
  /** What became of the last grid that was sent: seen on the console, or only sent because another one is open there. */
  const [arrived, setArrived] = useState<"seen" | "sent" | null>(null);
  const pushed = useRef(new Map<string, string>());
  const pushOn = useRef(false);
  pushOn.current = push;

  useEffect(() => {
    fetchHealth()
      .then((h) => {
        setLinkFolder(h.linkFolder);
        setDocumentsDir(h.documentsDir);
      })
      .catch(() => {});
  }, []);

  // ---- Patch and groups -----------------------------------------------------------------------

  const takePatch = useCallback(
    (heads: PatchHead[], elementCounts?: Record<string, number>) => {
      setStudio((s) =>
        patchProject(s, (p) => {
          const patch = mergePatch(
            heads.filter((h) => h.name.trim().toLowerCase() !== "vdim"),
            p.patch,
            elementCounts
          );
          // Saved tabs remember the model and the address of every head; after a repatch those are out of date.
          const stale = (p.grids ?? []).map((g) => {
            const cells = patch.length > 0 ? dressPlanCells(g.cells, patch) : g.cells;
            return cells.some((c, i) => differs(c, g.cells[i])) ? { ...g, cells } : g;
          });
          const grids = stale.some((g, i) => g !== p.grids![i]) ? stale : p.grids;
          return samePatch(patch, p.patch) && grids === p.grids ? p : { ...p, patch, grids };
        })
      );
    },
    [setStudio]
  );

  const readGroups = useCallback(async (): Promise<OccupiedGroup[]> => {
    const list = await fetchLiveGroups(now.current.project.magicQUrl);
    setGroups((prev) => (JSON.stringify(prev) === JSON.stringify(list) ? prev : list));
    setState("online");
    return list;
  }, []);

  useLoop(
    async () => {
      try {
        await readGroups();
        return GROUPS_MS;
      } catch {
        setState("offline");
        return OFFLINE_MS;
      }
    },
    ready,
    url
  );

  useLoop(
    async () => {
      try {
        const heads = await fetchPatchHttp(now.current.project.magicQUrl, true);
        if (heads && heads.length > 0) {
          // Asked after the page was read: the patch of another show must not get into this one.
          await readGroups();
          if (await check()) takePatch(heads);
        }
      } catch {
        // The groups loop reports the lost connection.
      }
      return PATCH_MS;
    },
    ready && !foreign,
    `${url}|${showId}`
  );

  /** The user asked for the patch: the console may switch its Patch window to the list of heads. */
  const loadPatch = useCallback(async () => {
    await readGroups();
    await mustMatch();
    const heads = await fetchPatchHttp(now.current.project.magicQUrl);
    takePatch(heads ?? []);
    setState("online");
    return heads?.length ?? 0;
  }, [takePatch, mustMatch, readGroups]);

  // ---- Following the grid on the console ------------------------------------------------------

  const takePlan = useCallback(
    (raw: LivePlanResult, force = false) => {
      const s = now.current;
      const known = s.project.grids!.find((g) => g.mirror);
      const plan = force ? raw : withoutSpares(raw, known);
      const doubt = !force && maybeSpares(plan, known);
      setUnclear(doubt);
      if (plan.cells.length === 0 || doubt) return;
      if (plan.elementCounts) takePatch(s.project.patch, plan.elementCounts);
      const dressed = { ...plan, cells: dressPlanCells(plan.cells, s.project.patch) };
      const { studio: next, outcome } = followPlan(s, dressed, force);
      setConflict(outcome === "conflict" ? dressed : null);
      if (next !== s) {
        const mine = next.project.grids!.find((g) => g.mirror)!;
        const before = s.project.grids!.find((g) => g.id === mine.id);
        if (pushOn.current && before && pushTargetOf(mine) > 0) {
          // What came from the console must not travel back, least of all into another grid.
          pushed.current.set(mine.id, `${pushTargetOf(mine)}|${signatureOf(mine)}`);
          if (!sameHeads(before.cells, mine.cells)) {
            setPush(false);
            notify("На пульте открыли другую сетку. Отправка выключена, чтобы не записать её поверх.", "error");
          }
        }
        now.current = next;
        setStudio((cur) => followPlan(cur, dressed, force).studio);
      }
      return outcome;
    },
    [setStudio, takePatch, notify]
  );

  const lastPlan = useRef("");
  useEffect(() => {
    lastPlan.current = "";
    setConflict(null);
    setUnclear(false);
    if (foreign && pushOn.current) {
      togglePush(false);
      notify("На пульте открыли другое шоу. Отправка выключена.", "error");
    }
  }, [showId, foreign]);

  const fails = useRef(0);
  useLoop(
    async () => {
      try {
        const out = await fetchLiveOutputs(now.current.project.magicQUrl);
        fails.current = 0;
        setView(out.view);
        if (levelsOn) {
          setLevels(Object.fromEntries(Object.entries(out.intensities).map(([h, v]) => [Number(h), v])));
        }
        if (follow && !foreign && out.view === PLAN_VIEW && out.plan) {
          const sig = layoutSignature(out.plan.cells, out.plan.width, out.plan.height);
          // A new picture may come from another show. The groups give that away.
          if (sig !== lastPlan.current) await readGroups();
          if (sig === lastPlan.current || (await check())) {
            takePlan(out.plan);
            lastPlan.current = sig;
          }
        }
      } catch {
        fails.current += 1;
        setLevels({});
        return Math.min(OFFLINE_MS, FOLLOW_MS * fails.current);
      }
      return levelsOn ? LEVELS_MS : FOLLOW_MS;
    },
    ready && (follow || levelsOn),
    `${url}|${levelsOn}|${follow}|${showId}`
  );

  useEffect(() => {
    if (!levelsOn) setLevels({});
  }, [levelsOn]);

  /** The user asked for the grid: Outputs on the console switches to Plan. */
  const pullPlan = useCallback(async () => {
    await readGroups();
    await mustMatch();
    const { project } = now.current;
    const read = () => fetchLivePlan(project.magicQUrl, project.patch);
    let plan = await read();
    if (maybeSpares(plan, project.grids!.find((g) => g.mirror))) {
      // Selected heads may hang under the grid; without a selection only the grid is left.
      await sendConsoleActionOsc(project.osc, "deselect");
      await new Promise((r) => setTimeout(r, 400));
      plan = await read();
    }
    setState("online");
    setView(PLAN_VIEW);
    if (plan.cells.length === 0) throw new Error("Сетка на пульте пустая. Открой в Outputs нужную сетку.");
    takePlan(plan, true);
    const mirror = now.current.project.grids!.find((g) => g.mirror)!;
    const folded = foldedHeads(mirror.cells, sectionCounts(now.current.project.patch, mirror.cells)).length;
    return { cells: plan.cells.length, tabId: mirror.id, folded };
  }, [takePlan, mustMatch, readGroups]);

  const resolveConflict = useCallback(
    (side: "console" | "mine") => {
      if (!conflict) return;
      if (side === "console") takePlan(conflict, true);
      else setStudio((s) => keepLocal(s, conflict));
      setConflict(null);
    },
    [conflict, setStudio, takePlan]
  );

  // ---- Sending the grid to the console --------------------------------------------------------

  const sendGrid = useCallback(async () => {
    const { project } = now.current;
    const tab = activeTab(project);
    const target = pushTargetOf(tab);
    if (target === 0) throw new Error("Укажи номер группы или номер сетки MagicQ на вкладке «Раскладка».");
    if (tab.cells.length === 0) throw new Error("Сетка пустая, отправлять нечего.");
    setPushing(true);
    setArrived(null);
    try {
      await mustMatch();
      const res = await pushGrid(project.osc, target, tab.width, tab.height, tab.cells);
      pushed.current.set(tab.id, `${target}|${signatureOf(tab)}`);
      setLogs(res.logs);
      const seen = await seenOnConsole(project.magicQUrl, tab);
      setArrived(seen ? "seen" : "sent");
      return { target, seen };
    } finally {
      setPushing(false);
    }
  }, [mustMatch]);

  const tab = activeTab(studio.project);
  const pushSig = push ? `${pushTargetOf(tab)}|${signatureOf(tab)}` : "";
  useEffect(() => {
    if (!push || !linkFolder) return;
    if (pushTargetOf(tab) === 0 || tab.cells.length === 0) return;
    const known = pushed.current.get(tab.id);
    // Opening a tab is not an edit: only changes made after that go out.
    if (known === undefined) {
      pushed.current.set(tab.id, pushSig);
      return;
    }
    if (known === pushSig) return;
    const timer = setTimeout(() => {
      sendGrid().catch((e) => {
        setPush(false);
        notify(`Отправка в MagicQ остановлена. ${errorText(e)}`, "error");
      });
    }, PUSH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [push, linkFolder, tab.id, pushSig]);

  const chooseFolder = useCallback(async () => {
    const r = await pickLinkFolder();
    setLinkFolder(r.folder);
    return r.picked;
  }, []);

  const forgetFolder = useCallback(async () => {
    await forgetLinkFolder();
    setLinkFolder("");
    setPush(false);
  }, []);

  const togglePush = useCallback((on: boolean) => {
    pushed.current.clear();
    setArrived(null);
    setPush(on);
  }, []);

  /** Makes the console's grid the same as the one here, then keeps it so. */
  const startPush = useCallback(async () => {
    togglePush(false);
    await readGroups();
    const r = await sendGrid();
    setPush(true);
    return r;
  }, [sendGrid, togglePush, readGroups]);

  return {
    state, setState, groups, readGroups, logs, setLogs, documentsDir,
    levels, levelsOn, setLevelsOn,
    follow, setFollow, planOpen: view === PLAN_VIEW, unclear: unclear && follow && view === PLAN_VIEW, conflict,
    conflictIsOther: Boolean(conflict && !sameHeads(conflict.cells, studio.project.grids!.find((g) => g.mirror)?.cells ?? [])),
    resolveConflict, pullPlan, loadPatch,
    linkFolder, chooseFolder, forgetFolder, push, setPush: togglePush, startPush, pushing, arrived, sendGrid,
  };
}

export type ConsoleLink = ReturnType<typeof useConsole>;
