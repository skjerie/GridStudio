export type FixtureRole = "beam" | "wash" | "scena" | "fx" | "other";

export type OrderMode =
  | "selection"
  | "x_asc"
  | "x_desc"
  | "y_asc"
  | "y_desc"
  | "edges_in"
  | "center_out"
  | "center_out_portal"
  | "center_in_portal"
  | "center_out_x"
  | "center_out_y"
  | "center_in_x"
  | "center_in_y"
  | "radial_out"
  | "radial_in"
  | "odd_even"
  | "snake_x"
  | "snake_y"
  | "clock_cw"
  | "clock_ccw"
  | "spiral_out"
  | "spiral_in"
  | "diag_tl_br"
  | "diag_tr_bl"
  | "diag_bl_tr"
  | "diag_br_tl"
  | "box_out"
  | "box_in"
  | "diamond_out"
  | "diamond_in"
  | "v_wave_down"
  | "v_wave_up"
  | "checkerboard"
  | "cross_x"
  | "random_geo";

export type SegmentDirection =
  | "lr"
  | "rl"
  | "tb"
  | "bt"
  | "center_out"
  | "center_in";

export type SegmentPresetKind =
  | "contour_lr"
  | "contour_rl"
  | "portal_center_out"
  | "portal_center_in"
  | "legs_alt"
  | "from_groups";

export interface SegmentDef {
  id: string;
  name: string;
  cellKeys: string[];
  direction: SegmentDirection;
  groupId?: number;
  color?: number;
}

export interface PatchHead {
  headNo: number;
  dmx: string;
  name: string;
  type: string;
  role: FixtureRole | string;
  duplicateHeadNo: boolean;
  missing: boolean;
}

export interface GridCell {
  x: number;
  y: number;
  headNo: number;
  elementNo: number;
  dmx: string;
  label: string;
  modelName?: string;
  role: string;
  duplicateHeadNo: boolean;
  missing: boolean;
}

export interface PlacementMode {
  heads: PatchHead[];
  orientation: "horizontal" | "vertical";
  reverse: boolean;
}

export interface SubgroupDef {
  id: string;
  name: string;
  groupNo: number;
  orderMode: OrderMode;
  headNos: number[];
  dmxKeys: string[];
  enabled: boolean;
}

export interface OscConfig {
  host: string;
  oscPort: number;
  crepPort: number;
  transport: "osc_rpc" | "crep_udp";
  clearCommand: string;
  selectHeadTemplate: string;
  recordGroupTemplate: string;
  cmdDelayMs: number;
  groupDelayMs: number;
  protectedMin: number;
  protectedMax: number;
  allowOverwriteOccupied: boolean;
}

export interface GridTab {
  id: string;
  name: string;
  width: number;
  height: number;
  csvFileName: string;
  groupNo?: number;
  cells: GridCell[];
  subgroups: SubgroupDef[];
  segments?: SegmentDef[];
}

export interface GridProject {
  version: number;
  width: number;
  height: number;
  magicQUrl: string;
  showDir: string;
  csvFileName: string;
  showFilePath: string;
  patch: PatchHead[];
  cells: GridCell[];
  subgroups: SubgroupDef[];
  grids?: GridTab[];
  activeGridId?: string;
  osc: OscConfig;
}

export interface OccupiedGroup {
  id: number;
  name: string;
  count: number;
  dmxList?: string[];
}

export type PaletteKind = "intensity" | "position" | "colour" | "beam";

export interface PaletteEntry {
  id: number;
  kind: PaletteKind | string;
  name: string;
}

export interface LivePlanResult {
  width: number;
  height: number;
  cells: GridCell[];
  intensities: Record<string, number>;
}

export interface OscLogEntry {
  seq: number;
  timestamp: string;
  level: string;
  transport: string;
  target: string;
  message: string;
}

export interface CsvExportResult {
  path: string;
  backupPath?: string;
  width: number;
  height: number;
  nonEmptyCells: number;
}

export interface PatchSyncResult {
  project: GridProject;
  addedCount: number;
  missingCount: number;
  duplicateHeadNoCount: number;
  missingHeadNos: number[];
}

export function cellKey(x: number, y: number): string {
  return `${x},${y}`;
}
