import {
  GridCell,
  GridProject,
  LivePlanResult,
  OccupiedGroup,
  OscConfig,
  OscLogEntry,
  PaletteEntry,
  PaletteKind,
  PatchHead,
  PatchSyncResult,
  SubgroupDef,
  CsvExportResult,
} from "./types";

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || data.message || `HTTP ${res.status}`);
  }
  return data as T;
}

export async function fetchPatchHttp(
  url: string,
  showDir?: string,
  showFilePath?: string
): Promise<{ heads: PatchHead[]; source: string }> {
  const data = await postJson<{ heads: PatchHead[]; source?: string }>("/api/patch/http", {
    url,
    showDir,
    showFilePath,
  });
  return { heads: data.heads, source: data.source || url };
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

export async function fetchOccupiedGroups(showPath: string): Promise<OccupiedGroup[]> {
  const data = await postJson<{ groups: OccupiedGroup[] }>("/api/groups/occupied", { showPath });
  return data.groups;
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

export async function syncProjectPatch(
  project: GridProject,
  patch: PatchHead[]
): Promise<PatchSyncResult> {
  const data = await postJson<{ result: PatchSyncResult }>("/api/project/sync-patch", {
    project,
    patch,
  });
  return data.result;
}

export async function sendOscBatch(
  config: OscConfig,
  subgroups: SubgroupDef[],
  occupiedGroups: OccupiedGroup[],
  dryRun: boolean
): Promise<{ message: string; logs: OscLogEntry[] }> {
  return postJson("/api/osc/send", { config, subgroups, occupiedGroups, dryRun });
}

export async function selectHeadsOsc(
  config: OscConfig,
  headNos: number[],
  label: string
): Promise<{ message: string; logs: OscLogEntry[] }> {
  return postJson("/api/osc/select", { config, headNos, label });
}

export async function fetchLivePlan(
  url: string,
  patch?: PatchHead[]
): Promise<LivePlanResult> {
  const data = await postJson<{ result: LivePlanResult }>("/api/plan/live", { url, patch });
  return data.result;
}

export async function fetchLiveGroups(
  url: string,
  showDir?: string,
  showFilePath?: string
): Promise<OccupiedGroup[]> {
  const data = await postJson<{ groups: OccupiedGroup[] }>("/api/groups/live", {
    url,
    showDir,
    showFilePath,
  });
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
  label: string
): Promise<{ message: string; logs: OscLogEntry[] }> {
  return postJson("/api/osc/select-groups", { config, groupNos, label });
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
    | "group_window"
    | "int_window"
    | "pos_window"
    | "col_window"
    | "beam_window",
  headNos?: number[],
  label?: string
): Promise<{ message: string; logs: OscLogEntry[] }> {
  return postJson("/api/osc/action", { config, action, headNos, label });
}

export async function fetchLiveActiveOutputs(
  url: string,
  showDir?: string,
  showFilePath?: string
): Promise<{ intensities: Record<string, number>; source: string }> {
  const data = await postJson<{ intensities: Record<string, number>; source?: string }>("/api/outputs/live", {
    url,
    showDir,
    showFilePath,
  });
  return { intensities: data.intensities || {}, source: data.source || "http" };
}

export async function loadSession(): Promise<GridProject | null> {
  const res = await fetch("/api/session");
  if (!res.ok) return null;
  const data = await res.json();
  return data.project ?? null;
}

export async function saveSession(project: GridProject): Promise<void> {
  await postJson("/api/session", project);
}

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
  artNetActive: boolean;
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
