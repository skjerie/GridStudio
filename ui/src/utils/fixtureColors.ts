/** Gel colours of fixture models. None of them is close to the selection (tungsten) or the order (cyan). */
const GELS = [
  "#7b86f2",
  "#e066b4",
  "#5cc07f",
  "#d98650",
  "#4fa3dc",
  "#b18cf2",
  "#a7c54c",
  "#3db3a4",
  "#ee92a8",
  "#8fa7b8",
  "#c65f7a",
  "#6f9a4f",
];

const assigned = new Map<string, string>();

export function getModelKey(name?: string, type?: string): string {
  const n = (name ?? "").trim();
  if (n) return n;
  const t = (type ?? "").trim();
  return t || "Без имени";
}

function hash(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Gives every model of the rig its own gel. The first choice depends on the name only, so a model keeps its
 * colour between sessions; a clash takes the next free gel. Repeats start only after all gels are used.
 */
export function assignModelColors(models: Iterable<string>): void {
  assigned.clear();
  const used = new Set<string>();
  for (const model of [...new Set([...models].map((m) => m.toLowerCase()))].sort()) {
    const start = hash(model) % GELS.length;
    let gel = GELS[start];
    if (used.size < GELS.length) {
      for (let i = 0; used.has(gel); i++) gel = GELS[(start + i) % GELS.length];
    }
    used.add(gel);
    assigned.set(model, gel);
  }
}

export function getModelColorCss(modelKey: string): string {
  const key = modelKey.toLowerCase();
  return assigned.get(key) ?? GELS[hash(key) % GELS.length];
}

export function getModelColorNumber(modelKey: string): number {
  return parseInt(getModelColorCss(modelKey).slice(1), 16);
}

export function modelOfCell(cell: { modelName?: string; label: string }): string {
  return cell.modelName || cell.label.replace(/^[\d.]+\s+/, "") || "Без имени";
}

/** Shares of each model in a set of cells, largest first: the colour strip on a group tile. */
export function modelShares(cells: readonly { modelName?: string; label: string; headNo: number }[]) {
  const heads = new Map<number, string>();
  for (const c of cells) if (!heads.has(c.headNo)) heads.set(c.headNo, modelOfCell(c));
  const counts = new Map<string, number>();
  for (const m of heads.values()) counts.set(m, (counts.get(m) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([model, count]) => ({ model, count, color: getModelColorCss(model) }));
}
