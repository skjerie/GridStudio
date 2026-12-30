import { useCallback, useEffect, useRef, useState } from "react";
import { sendConsoleActionOsc } from "../api";
import type { OccupiedGroup } from "../types";
import { pickHeads } from "../utils/multiElement";
import { DIFFERENT_SECTIONS, maskedTokens, sectionCounts } from "../utils/sections";
import { bindRecorded, findRecorded, groupsBaseline, type RecordJob } from "../utils/recordQueue";
import { editTab, newId, type Studio } from "./studio";
import { errorText, type ConsoleLink, type Notify } from "./useConsole";

const WATCH_MS = 1300;
const NEXT_MS = 350;

/**
 * Recording groups: selects the heads, arms REC on the console and waits for the operator to tap a slot in
 * the GROUP window. The slot is recognised by itself; a list of jobs goes one after another.
 */
export function useRecorder(
  studio: Studio,
  setStudio: React.Dispatch<React.SetStateAction<Studio>>,
  link: ConsoleLink,
  notify: Notify
) {
  const now = useRef({ studio, link });
  now.current = { studio, link };
  const [queue, setQueue] = useState<{ jobs: RecordJob[]; index: number } | null>(null);
  const before = useRef(new Map<number, string>());

  const job = queue ? queue.jobs[queue.index] : null;

  const next = useCallback(() => {
    setQueue((q) => (q && q.index + 1 < q.jobs.length ? { ...q, index: q.index + 1 } : null));
  }, []);

  const bind = useCallback(
    (group: OccupiedGroup) => {
      if (!job || !queue) return;
      setStudio((s) =>
        editTab(s, "Запись группы", Date.now(), (tab) => ({
          tab: {
            ...tab,
            subgroups: bindRecorded(tab.subgroups, job, group, newId("sel")),
            segments: job.segmentId
              ? tab.segments?.map((g) => (g.id === job.segmentId ? { ...g, groupId: group.id } : g))
              : tab.segments,
          },
        }))
      );
      const left = queue.jobs.length - queue.index - 1;
      notify(
        left > 0 ? `Записана группа ${group.id}. Осталось ${left}.` : `Записана группа ${group.id} «${group.name || job.label}».`,
        "ok"
      );
      next();
    },
    [job, queue, next, notify, setStudio]
  );
  const bindRef = useRef(bind);
  bindRef.current = bind;

  useEffect(() => {
    if (!job) return;
    let stopped = false;
    let timer = 0;
    // The canvas shows what is being recorded right now.
    setStudio((s) => ({ ...s, selection: job.cells.map((c) => `${c.x},${c.y}`) }));
    const headCount = new Set(job.cells.map((c) => c.headNo)).size;

    const watch = async () => {
      if (stopped) return;
      try {
        const hit = findRecorded(before.current, await now.current.link.readGroups(), headCount);
        if (stopped) return;
        if (hit) {
          bindRef.current(hit);
          return;
        }
      } catch {
        // The console is busy or away for a moment: keep waiting.
      }
      timer = window.setTimeout(watch, WATCH_MS);
    };

    timer = window.setTimeout(async () => {
      const { studio: s, link: l } = now.current;
      try {
        before.current = groupsBaseline(await l.readGroups());
        if (stopped) return;
        const { headNos, headTokens } = pickHeads(job.cells, job.unit);
        const tokens = headTokens && maskedTokens(headTokens, sectionCounts(s.project.patch, job.cells));
        if (tokens === null) throw new Error(DIFFERENT_SECTIONS);
        const res = await sendConsoleActionOsc(
          s.project.osc, "record_group", headNos, job.label, tokens, s.project.magicQUrl
        );
        l.setLogs(res.logs);
        timer = window.setTimeout(watch, WATCH_MS);
      } catch (e) {
        if (stopped) return;
        setQueue(null);
        notify(`Не удалось начать запись. ${errorText(e)}`, "error");
      }
    }, queue!.index > 0 ? NEXT_MS : 0);

    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [job]);

  return {
    job,
    position: queue ? { index: queue.index + 1, total: queue.jobs.length } : null,
    record: useCallback((jobs: RecordJob[]) => {
      const list = jobs.filter((j) => j.cells.length > 0);
      if (list.length > 0) setQueue({ jobs: list, index: 0 });
    }, []),
    /** The operator says the slot number when the console gives no sign of a change. */
    bindTo: (groupNo: number) => {
      const known = now.current.link.groups.find((g) => g.id === groupNo);
      bind(known ?? { id: groupNo, name: "", count: 0 });
    },
    skip: next,
    cancel: () => setQueue(null),
  };
}

export type Recorder = ReturnType<typeof useRecorder>;
