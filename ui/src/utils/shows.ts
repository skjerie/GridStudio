export interface ShowInfo {
  id: string;
  name: string;
  /** Names of the show files on the console that belong to this show. */
  consoleShows: string[];
  grids: number;
  heads: number;
  saved: string;
}

/**
 * How the show on the console relates to the one open here.
 * "mine": the same, or the console does not tell. "claim": the open show has not met any yet, so this one is taken as its own.
 * "other": it belongs to another show here. "new": nobody here knows it.
 */
export type ShowMatch = { kind: "mine" | "claim" | "new" } | { kind: "other"; show: ShowInfo };

export function matchShow(consoleShow: string, openId: string, shows: readonly ShowInfo[]): ShowMatch {
  if (!consoleShow) return { kind: "mine" };
  const name = consoleShow.toLowerCase();
  const owner = shows.find((s) => s.consoleShows.some((n) => n.toLowerCase() === name));
  if (owner) return owner.id === openId ? { kind: "mine" } : { kind: "other", show: owner };
  const open = shows.find((s) => s.id === openId);
  return { kind: open && open.consoleShows.length === 0 ? "claim" : "new" };
}
