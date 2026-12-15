const PALETTE = [
  "#3dc7d6", // cyan
  "#a855f7", // purple
  "#38c172", // emerald
  "#f59e0b", // amber
  "#60a5fa", // blue
  "#f43f5e", // rose
  "#14b8a6", // teal
  "#ec4899", // pink
  "#84cc16", // lime
  "#818cf8", // indigo
];

export function getModelKey(name?: string, type?: string): string {
  const n = (name ?? "").trim();
  if (n) return n;
  const t = (type ?? "").trim();
  return t || "Other";
}

function hashModel(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % PALETTE.length;
}

export function getModelColorCss(modelKey: string): string {
  return PALETTE[hashModel(modelKey.toLowerCase())];
}

export function getModelColorNumber(modelKey: string): number {
  const hex = getModelColorCss(modelKey).slice(1);
  return parseInt(hex, 16);
}
