# Grid Studio

Unofficial 2D Grid, Geometric Selection Order & OSC Companion for **ChamSys MagicQ**.

Grid Studio lets lighting programmers visually build, edit, and organize 2D fixture grids in a standalone WebView2 + PixiJS canvas, compute directional & multi-segment selection orders, record groups straight into MagicQ via OSC/CREP, monitor live Art-Net intensities, and control selections wirelessly from an iPad/tablet over LAN.

> **Trademark Disclaimer:** Grid Studio is an independent, unofficial community tool. It is **not** affiliated with, endorsed by, or sponsored by ChamSys Ltd. *MagicQ* is a registered trademark of ChamSys Ltd.

---

## Key Features

- **2D PixiJS Grid Editor:**
  - Drag-and-drop fixture groups or batches from the MagicQ patch tree onto the grid (horizontal, vertical, or reversed), multi-grid tabs, multi-box/additive lasso selection (`+Рамки`), align, rotate 90°, transpose, mirror, compact gaps, and 2D shape presets (circle, rectangle, matrix, triangle, semicircle, horseshoe, arch, polygon).
- **Geometric Wave & Segment Order Composer (`Порядок`):**
  - **33 Geometric Modes:** L→R, R→L, T→B, B→T, Portal Center Out/In, X/Y/2D Center Out/In, Radial, Clockwise/CCW, Spiral, Diagonals, Box, Diamond, V-Wave, Checkerboard, Cross-X, Odd/Even, Snake X/Y, and Seeded Random.
  - **Segment Composer (`Сегменты`):** Auto-detect stage portals/trusses/legs (`Контур L→R`, `Портал Out/In`, `Стойки ±`, or from MagicQ groups), set per-segment directions (`L→R`, `R→L`, `T→B`, `B→T`, `C-Out`, `C-In`), save all segments to Subgroups in one click, or use the **Guided Sequential Recorder (`REC все`)** + **`Within (G)`** for instant `FX Within Groups`.
  - **MAtricks:** Blocks / Groups / Wings stepping directly on grid selections.
- **Live Console Integration (HTTP + OSC/CREP + Art-Net):**
  - Pull live patch, groups, palettes, and active Plan view from local or remote console IP (`127.0.0.1` or hardware console on LAN).
  - Live intensity overlay via Art-Net (UDP `6454`, 60 FPS) with automatic HTTP fallback.
- **MagicQ CSV Compatibility:**
  - Bidirectional **Import / Export Grid CSV** (`grid1.csv`, `grid101.csv`, etc.) directly to your show folder or USB drive, plus offline Patch CSV import.
- **iPad / Tablet LAN Relay (PWA):**
  - Built-in QR code & local HTTP/WebSocket relay (`:8790`) — connect iPad/Safari ("Add to Home Screen" fullscreen) to Grid Studio on PC, while the PC relays OSC/CREP commands to MagicQ.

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
