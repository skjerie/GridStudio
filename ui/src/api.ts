import {
  GridCell,
  GridProject,
  LiveOutputsResult,
  LivePlanResult,
  OccupiedGroup,
  OscConfig,
  OscLogEntry,
  PaletteEntry,
  PaletteKind,
  PatchHead,
  SubgroupDef,
  CsvExportResult,
} from "./types";
import type { ShowInfo } from "./utils/shows";

async function postJson<T>(url: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Grid Studio на компьютере не отвечает. Проверь, что программа запущена.");
  }
  const data = await res.json();
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || data.message || `HTTP ${res.status}`);
  }
  return data as T;
}

/** Reads the patch. `passive` only looks and returns null when the console shows another patch view. */
export async function fetchPatchHttp(url: string, passive = false): Promise<PatchHead[] | null> {
  const data = await postJson<{ heads: PatchHead[] | null }>("/api/patch/http", { url, passive });
  return data.heads;
}

export async function openFileDialog(opts: {
  title?: string;
  filter?: string;
  initialDir?: string;
}): Promise<string | null> {
  const data = await postJson<{ path: string | null }>("/api/dialog/open-file", opts);
  return data.path ?? null;
}

export async function pickFolderDialog(opts: {
  title?: string;
  initialDir?: string;
}): Promise<string | null> {
  const data = await postJson<{ path: string | null }>("/api/dialog/pick-folder", opts);
  return data.path ?? null;
}

export async function fetchPatchCsv(path: string): Promise<PatchHead[]> {
  const data = await postJson<{ heads: PatchHead[] }>("/api/patch/csv", { path });
  return data.heads;
}

export async function importGridCsv(
  path: string,
  patch: PatchHead[]
): Promise<{ width: number; height: number; path: string; cells: GridCell[] }> {
  const data = await postJson<{
    result: { width: number; height: number; path: string; cells: GridCell[] };
  }>("/api/grid/import", { path, patch });
  return data.result;
}

export async function exportGridCsv(
  fullPath: string,
  width: number,
  height: number,
  cells: GridCell[],
  createBackup = true
): Promise<CsvExportResult> {
  const data = await postJson<{ result: CsvExportResult }>("/api/grid/export", {
    fullPath,
    width,
    height,
    cells,
    createBackup,
  });
  return data.result;
}

export async function exportSubgroupCsvs(
  showDir: string,
  width: number,
  height: number,
  cells: GridCell[],
  subgroups: SubgroupDef[],
  createBackup = true
): Promise<CsvExportResult[]> {
  const data = await postJson<{ results: CsvExportResult[] }>("/api/grid/export-subgroups", {
    showDir,
    width,
    height,
    cells,
    subgroups,
    createBackup,
  });
  return data.results;
}

export async function saveProjectJson(path: string, project: GridProject): Promise<void> {
  await postJson("/api/project/save", { path, project });
}

export async function loadProjectJson(path: string): Promise<GridProject> {
  const data = await postJson<{ project: GridProject }>("/api/project/load", { path });
  return data.project;
}

export async function selectHeadsOsc(
  config: OscConfig,
  headNos: number[],
  label: string,
  headTokens?: string[],
  magicQUrl?: string
): Promise<{ message: string; logs: OscLogEntry[] }> {
  return postJson("/api/osc/select", { config, headNos, label, headTokens, magicQUrl });
}

export async function fetchLivePlan(
  url: string,
  patch?: PatchHead[]
): Promise<LivePlanResult> {
  const data = await postJson<{ result: LivePlanResult }>("/api/plan/live", { url, patch });
  return data.result;
}

export async function fetchLiveGroups(url: string): Promise<OccupiedGroup[]> {
  const data = await postJson<{ groups: OccupiedGroup[] }>("/api/groups/live", { url });
  return data.groups;
}

export async function selectMagicQGroupOsc(
  config: OscConfig,
  groupNo: number,
  label: string
): Promise<{ message: string; logs: OscLogEntry[] }> {
  return postJson("/api/osc/select-group", { config, groupNo, label });
}

export async function selectMagicQGroupsOsc(
  config: OscConfig,
  groupNos: number[],
  label: string,
  magicQUrl: string
): Promise<{ message: string; logs: OscLogEntry[] }> {
  return postJson("/api/osc/select-groups", { config, groupNos, label, magicQUrl });
}

export async function sendConsoleActionOsc(
  config: OscConfig,
  action:
    | "record_group"
    | "record_palette"
    | "update"
    | "locate"
    | "highlight"
    | "clear"
    | "deselect"
    | "group_window"
    | "int_window"
    | "pos_window"
    | "col_window"
    | "beam_window",
  headNos?: number[],
  label?: string,
  headTokens?: string[],
  magicQUrl?: string
): Promise<{ message: string; logs: OscLogEntry[] }> {
  return postJson("/api/osc/action", { config, action, headNos, label, headTokens, magicQUrl });
}

export async function fetchLiveOutputs(url: string): Promise<LiveOutputsResult> {
  const data = await postJson<Partial<LiveOutputsResult>>("/api/outputs/live", { url });
  return { intensities: data.intensities ?? {}, view: data.view ?? 0, plan: data.plan ?? null };
}

export interface HealthInfo {
  documentsDir: string;
  linkFolder: string;
}

export async function fetchHealth(): Promise<HealthInfo> {
  const res = await fetch("/api/health");
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return { documentsDir: data.documentsDir ?? "", linkFolder: data.linkFolder ?? "" };
}

/** Opens a folder dialog on the PC. The folder never comes from the page itself. */
export async function pickLinkFolder(): Promise<{ folder: string; picked: boolean }> {
  return postJson("/api/link/pick-folder", {});
}

export async function forgetLinkFolder(): Promise<void> {
  await postJson("/api/link/forget", {});
}

export async function pushGrid(
  config: OscConfig,
  gridId: number,
  width: number,
  height: number,
  cells: GridCell[]
): Promise<{ message: string; logs: OscLogEntry[] }> {
  return postJson("/api/grid/push", { config, gridId, width, height, cells });
}

/** A show as it is on the PC. The number changes with every save, whoever made it. */
export interface StoredShow {
  project: GridProject;
  rev: number;
}

export async function loadSession(): Promise<StoredShow | null> {
  const res = await fetch("/api/session");
  if (!res.ok) return null;
  const data = await res.json();
  return { project: { ...(data.project ?? {}), showId: data.showId }, rev: data.rev };
}

export async function fetchRevision(): Promise<{ showId: string; rev: number }> {
  const res = await fetch("/api/session/rev");
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export interface ShowsState {
  shows: ShowInfo[];
  current: string;
  /** Null: the console does not answer. Empty: it does not tell the name of its show. */
  consoleShow: string | null;
}

export const fetchShows = (url: string, fresh = false) => postJson<ShowsState>("/api/shows/state", { url, fresh });

export const openShow = (id: string) => postJson<{ project: GridProject | null; rev: number }>("/api/shows/open", { id });

export const createShow = (name: string, project: GridProject, consoleShow: string) =>
  postJson<StoredShow>("/api/shows/create", { name, project, consoleShow });

const changeShow = async (what: string, body: object) => (await postJson<{ shows: ShowInfo[] }>(`/api/shows/${what}`, body)).shows;
export const renameShow = (id: string, name: string) => changeShow("rename", { id, name });
export const bindShow = (id: string, consoleShow: string) => changeShow("bind", { id, consoleShow });
export const deleteShow = (id: string) => changeShow("delete", { id });

/** `rev` is the save this work started from. If there was another one since, nothing is written and that one comes back. */
export const saveSession = (project: GridProject, rev: number) =>
  postJson<{ rev: number; project?: GridProject | null }>(`/api/session?rev=${rev}`, project);

export async function fetchLivePalettes(url: string, kind: PaletteKind): Promise<PaletteEntry[]> {
  const data = await postJson<{ palettes: PaletteEntry[] }>("/api/palettes/live", { url, kind });
  return data.palettes || [];
}

export async function includePaletteOsc(
  config: OscConfig,
  kind: PaletteKind,
  id: number,
  name: string
): Promise<{ message: string; logs: OscLogEntry[] }> {
  return postJson("/api/osc/include-palette", { config, kind, id, name });
}

export async function setDimmerOsc(
  config: OscConfig,
  level: number
): Promise<{ message: string; logs: OscLogEntry[] }> {
  return postJson("/api/osc/dimmer", { config, level });
}

export async function stopOscBatch(): Promise<void> {
  await postJson("/api/osc/stop", {});
}

export async function fetchOscLogs(
  since = 0
): Promise<{ running: boolean; logs: OscLogEntry[] }> {
  const res = await fetch(`/api/osc/logs?since=${since}`);
  return res.json();
}

export async function clearOscLogs(): Promise<void> {
  await postJson("/api/osc/clear-logs", {});
}

export interface LanAdapter {
  name: string;
  ip: string;
  kind: string;
  label: string;
}

export interface LanInfoResponse {
  ok: boolean;
  port: number;
  lanIp: string;
  lanUrl: string;
  adapters: LanAdapter[];
  qrSvg: string;
}

export async function fetchLanInfo(ip?: string): Promise<LanInfoResponse> {
  const qs = ip ? `?ip=${encodeURIComponent(ip)}` : "";
  const res = await fetch(`/api/lan-info${qs}`);
  const data = await res.json();
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data as LanInfoResponse;
}

export interface ConsoleTestResult {
  ok: boolean;
  host: string;
  httpUrl: string;
  httpOk: boolean;
  latencyMs: number;
  httpMessage: string;
  isLocal: boolean;
  oscTarget: string;
}

export async function testConsoleConnection(opts: {
  host: string;
  httpPort?: number;
  oscPort?: number;
  crepPort?: number;
  transport?: "osc_rpc" | "crep_udp";
}): Promise<ConsoleTestResult> {
  return postJson<ConsoleTestResult>("/api/console/test", opts);
}
