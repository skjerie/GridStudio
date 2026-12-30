import { BitmapFont } from "pixi.js";

/**
 * Bitmap fonts for the grid. Cell labels used to be Pixi `Text` (one canvas rasterisation and
 * GPU upload per label on every redraw: 540 cells = ~1500 labels = 50 ms frame hitches).
 * `BitmapText` only positions glyph quads from a pre-baked atlas, so a redraw costs almost nothing.
 *
 * Fonts are white and `dynamicFill`, so colour is chosen per label through `style.fill`.
 */
export const FONT_NUM = "GS Num";
export const FONT_SMALL = "GS Small";

let installing: Promise<void> | null = null;

export function installCanvasFonts(): Promise<void> {
  installing ??= (async () => {
    try {
      await Promise.all([
        document.fonts.load('700 32px "Sofia Sans Semi Condensed Variable"'),
        document.fonts.load('600 32px "Sofia Sans Semi Condensed Variable"'),
      ]);
    } catch {
      // Fall back to the system faces named in the font stack below.
    }
    const chars: (string | string[])[] = [[" ", "~"], ["А", "я"], "Ёё№"];
    const resolution = Math.min(3, Math.max(2, (window.devicePixelRatio || 1) * 1.5));
    BitmapFont.install({
      name: FONT_NUM,
      chars,
      resolution,
      padding: 4,
      skipKerning: false,
      dynamicFill: true,
      style: { fontFamily: '"Sofia Sans Semi Condensed Variable", "Segoe UI", sans-serif', fontSize: 32, fontWeight: "700", fill: 0xffffff },
    });
    BitmapFont.install({
      name: FONT_SMALL,
      chars,
      resolution,
      padding: 4,
      skipKerning: true,
      dynamicFill: true,
      style: { fontFamily: '"Sofia Sans Semi Condensed Variable", "Segoe UI", sans-serif', fontSize: 32, fontWeight: "600", fill: 0xffffff },
    });
  })();
  return installing;
}
