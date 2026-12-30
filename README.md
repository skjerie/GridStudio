# Grid Studio

Unofficial 2D Grid, Geometric Selection Order & OSC Companion for **ChamSys MagicQ**.

Grid Studio lets lighting programmers build 2D fixture grids on a fast canvas, follow and edit the grid that is open on the console, work out selection orders, record groups through MagicQ's own REC, and control selections from a tablet on the same network.

> **Trademark Disclaimer:** Grid Studio is an independent, unofficial community tool. It is **not** affiliated with, endorsed by, or sponsored by ChamSys Ltd. *MagicQ* is a registered trademark of ChamSys Ltd.

---

## Key Features

- **Live grid, nothing to import.**
  - *Следить*: the grid shown in MagicQ's **Outputs → Plan** appears in its own tab and keeps up with the console.
  - *Отправлять*: press it once, say which grid or group on the console becomes this one, and every edit goes there within about a second. The program writes `gridN.csv` into the MagicQ show folder and asks MagicQ to reload that one grid. The first press asks for the folder; the previous file is kept as a backup. A green dot on the key means the change was read back from the Outputs window; a ring means it was sent, but another grid is open there.
  - If the grid was changed on both sides, you choose which one stays.
- **Grid editor.**
  - Drag fixtures from the patch, or pick them and click; the preview shows exactly where they will land. Rows, columns, gaps, serpentine, reverse; lines wrap at the edge of the grid.
  - Pick heads in the list and choose *В ряд*, *В столбец* or *По клеткам*. A click puts the whole line down (*По клеткам*: the next head). Or draw over the cells: the heads land along the stroke in order, taken cells are stepped over, and what is left stays in hand for the next stroke, so the legs of a truss go down one after the other. *Назад* returns the last stroke to the hand.
  - *Ещё часть* in the selection bar: frame one leg, then the other, without what stands between them. The order follows the parts.
  - Heads that are in the way step aside, nothing is overwritten. Undo and redo for everything.
  - Rotate, mirror, align, spread, eight shapes, insert and remove rows and columns, select whole rows by their number.
- **Multi-element fixtures.** A bar is one body: it moves, turns and gets ordered as a whole. Switch to *Секция* to pick single elements. Lay a 12-element head out as 12×1, 6×2 or upright. The number of elements comes from the console's patch; where the patch does not tell it, set it once per model in the fixture list. Heads that stand as one cell are laid out into their elements, and folded back, on the *Раскладка* tab. Single elements are selected on the console too, as long as every selected head uses the same ones: MagicQ keeps one element mask for the whole selection. If they differ, the program says so and leaves the console alone.
- **Selection order.** 39 geometric modes drawn as thumbnails, routes made of stretches with their own direction, blocks / groups / wings stepping, playback of the order on the canvas.
- **Groups.** Live tiles from the console with a strip in fixture colours, several groups at once, *головами / группами* next to the send key decides whether heads or recorded groups go to the console, the groups in the order of the route, for FX **Within Groups**. Recording arms REC on the console and notices by itself which slot you pressed.
- **Shows.** Every show has its own grids, selections, patch and console settings, saved by itself. The program reads the name of the show open on the console: open another one there and its grids open here; for one it has not met it offers a new show, or takes it as another name of the same one. The console's home page, the only place that tells the name, is read once per connection and again only when the groups or the patch change: MagicQ PC can crash when it is asked for it all the time. While the console has a different show open, no grid is sent and no patch is taken over.
- **Levels and palettes.** Head intensities from the Outputs window on the grid; position, colour and beam palettes.
- **Tablet.** Scan the QR code and work from a tablet or phone; the PC passes the commands on. The same show can be open on the PC and on a tablet at once: edits appear on the other screen within a second or two, each screen keeps its own open grid and its own undo, and a tablet that was asleep catches up when it wakes. If both change the same grid within that second, the later one stays. In Safari, *Share → Add to Home Screen* opens it without the browser bars.

### Keys

| Key | Action |
| --- | --- |
| `Ctrl+Z` / `Ctrl+Y` | undo / redo |
| `Ctrl+A`, `Esc` | select all, clear the selection |
| Arrows, `Shift`+arrows | move by 1 or 5 |
| `R`, `F` | rotate, reverse the numbers (while placing: rows/columns, from the end) |
| `Delete` | take off the grid |
| `Enter` | select in MagicQ |
| `Ctrl`+click, `Alt`+drag | add, take away |
| `Space`+drag, right button, wheel | pan, zoom |
| `Home` | show everything |

### Touch

| Gesture | Action |
| --- | --- |
| Tap a head | add it to the selection or take it out |
| Swipe from a head that is not picked | pick everything the finger crosses |
| Drag a picked head | move the selection (not while *Замок* is on) |
| Drag from an empty cell | frame |
| Tap an empty cell | clear the selection |
| Tap or swipe the axis numbers | whole rows and columns |
| Heads in hand: tap, or draw over the cells | put down the line, or lay the heads along the stroke |
| Two fingers | pan and zoom |
| Two taps on a grid tab | rename it |
| Pencil | works like a finger |
| Fixture list: swipe sideways, then anywhere | pick a run of fixtures; vertical swipes scroll |
| Fixture list: drag a picked fixture onto the grid | put them down |

### What it does not do

Grid Studio never opens show files. Everything it knows comes from MagicQ's web pages, and those give only the name and the size of a group. The heads of a group are known once you record it from here or tie a grid to it.

---

## Requirements

- **OS:** Windows 10 / 11 (x64) with Microsoft Edge WebView2 Runtime
- **Dev Build Requirements:**
  - [.NET 9 SDK](https://dotnet.microsoft.com/) (Desktop / Windows target)
  - [Node.js 20+](https://nodejs.org/)

---

## Build & Test from Source

### 1. Build UI & Run Unit Tests
```powershell
cd ui
npm install
npm test
npm run build
```

To work on the UI against a second copy of the program, set `GRIDSTUDIO_DATA` (its own data folder) and `GRIDSTUDIO_PORT` before starting both the program and `npm run dev`.

### 2. Run or Publish Windows Desktop App
```powershell
# Run in development
dotnet run

# Or publish single-file self-contained GridStudioWin.exe
dotnet publish -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:EnableCompressionInSingleFile=true -o publish
```

---

## MagicQ Setup Notes

In MagicQ: **Setup → View Settings → Network**:
1. Enable **Web Server** (port `8080`)
2. Enable **Remote Control** (`OSC` port `8000` or `CREP` port `6553`)

---

## License

Released under the [MIT License](LICENSE).
