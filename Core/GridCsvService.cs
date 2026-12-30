using System.Globalization;
using System.IO;
using System.Text;

namespace GridStudioWin;

/// <summary>
/// Reads and writes MagicQ Grid CSV files (e.g. grid1.csv, grid101.csv) and
/// reads MagicQ Patch Export CSV files (e.g. "patch_export.csv").
/// </summary>
public static class GridCsvService
{
    private static readonly UTF8Encoding Utf8NoBom = new(encoderShouldEmitUTF8Identifier: false);

    public static CsvImportResult ParseGridCsv(string path, IReadOnlyList<PatchHead>? patch = null)
    {
        if (string.IsNullOrWhiteSpace(path) || !File.Exists(path))
            throw new FileNotFoundException("Файл Grid CSV не найден", path);

        var lines = File.ReadAllLines(path, Encoding.UTF8)
            .Where(l => !string.IsNullOrWhiteSpace(l))
            .ToList();
        if (lines.Count == 0)
            throw new InvalidDataException("Файл Grid CSV пуст.");

        var byHead = (patch ?? [])
            .GroupBy(h => h.HeadNo)
            .ToDictionary(g => g.Key, g => g.First());

        var rows = new List<string[]>();
        int maxCols = 0;
        foreach (var raw in lines)
        {
            var sep = raw.Contains(';') && !raw.Contains(',') ? ';' : ',';
            var cols = raw.Split(sep);
            if (cols.Length > maxCols) maxCols = cols.Length;
            rows.Add(cols);
        }

        var cells = new List<GridCell>();
        var seenTokens = new HashSet<string>(StringComparer.Ordinal);
        for (int y = 0; y < rows.Count; y++)
        {
            var cols = rows[y];
            for (int x = 0; x < cols.Length; x++)
            {
                var tok = cols[x].Trim();
                if (string.IsNullOrEmpty(tok) || tok == "0") continue;

                int headNo;
                int elemNo = 0;
                var dot = tok.IndexOf('.');
                if (dot > 0)
                {
                    if (!int.TryParse(tok[..dot], NumberStyles.Integer, CultureInfo.InvariantCulture, out headNo) ||
                        !int.TryParse(tok[(dot + 1)..], NumberStyles.Integer, CultureInfo.InvariantCulture, out elemNo))
                    {
                        continue;
                    }
                }
                else if (!int.TryParse(tok, NumberStyles.Integer, CultureInfo.InvariantCulture, out headNo))
                {
                    continue;
                }

                if (headNo <= 0) continue;
                var normTok = elemNo > 0 ? $"{headNo}.{elemNo}" : headNo.ToString(CultureInfo.InvariantCulture);
                if (!seenTokens.Add(normTok)) continue;

                byHead.TryGetValue(headNo, out var meta);
                cells.Add(new GridCell
                {
                    X = x + 1,
                    Y = y + 1,
                    HeadNo = headNo,
                    ElementNo = elemNo,
                    Dmx = meta?.Dmx ?? "",
                    Label = meta != null ? $"{headNo} {meta.Name}".Trim() : $"H{headNo}",
                    Role = meta?.Role ?? "other",
                    DuplicateHeadNo = meta?.DuplicateHeadNo ?? false,
                    Missing = patch is { Count: > 0 } && meta == null
                });
            }
        }

        return new CsvImportResult
        {
            Width = Math.Max(1, maxCols),
            Height = Math.Max(1, rows.Count),
            Path = path,
            Cells = cells
        };
    }

    /// <summary>Cells of one subgroup. When the subgroup lists elements ("12.3"), only those elements are taken.</summary>
    public static List<GridCell> CellsOfSubgroup(IEnumerable<GridCell> cells, SubgroupDef sg)
    {
        if (sg.HeadTokens.Count == 0)
        {
            var heads = sg.HeadNos.ToHashSet();
            return cells.Where(c => heads.Contains(c.HeadNo)).ToList();
        }
        var tokens = sg.HeadTokens.ToHashSet(StringComparer.Ordinal);
        return cells
            .Where(c => tokens.Contains(c.FormatCsvToken()) ||
                        tokens.Contains(c.HeadNo.ToString(CultureInfo.InvariantCulture)))
            .ToList();
    }

    public static CsvExportResult ExportGridCsv(
        string fullPath,
        int width,
        int height,
        IEnumerable<GridCell> cells,
        bool createBackup)
    {
        if (string.IsNullOrWhiteSpace(fullPath))
            throw new ArgumentException("Не указан путь для экспорта Grid CSV.");
        fullPath = fullPath.Trim();
        if (!fullPath.EndsWith(".csv", StringComparison.OrdinalIgnoreCase))
            fullPath += ".csv";
        if (width <= 0 || height <= 0 || width > 512 || height > 512)
            throw new ArgumentOutOfRangeException(nameof(width), "Размер сетки должен быть от 1x1 до 512x512.");

        var dir = Path.GetDirectoryName(fullPath);
        if (!string.IsNullOrWhiteSpace(dir))
            Directory.CreateDirectory(dir);

        string? backupPath = null;
        if (createBackup && File.Exists(fullPath))
        {
            backupPath = $"{fullPath}.{DateTime.Now:yyyyMMdd_HHmmss}.bak";
            File.Copy(fullPath, backupPath, overwrite: true);
        }

        var matrix = new string[height, width];
        for (int y = 0; y < height; y++)
            for (int x = 0; x < width; x++)
                matrix[y, x] = "0";

        int nonEmpty = 0;
        foreach (var cell in cells)
        {
            if (cell.X < 1 || cell.X > width || cell.Y < 1 || cell.Y > height) continue;
            if (cell.HeadNo <= 0) continue;
            matrix[cell.Y - 1, cell.X - 1] = cell.FormatCsvToken();
            nonEmpty++;
        }

        var sb = new StringBuilder();
        for (int y = 0; y < height; y++)
        {
            for (int x = 0; x < width; x++)
            {
                if (x > 0) sb.Append(',');
                sb.Append(matrix[y, x]);
            }
            sb.Append("\r\n");
        }

        var tmp = fullPath + ".tmp";
        File.WriteAllText(tmp, sb.ToString(), Utf8NoBom);
        File.Move(tmp, fullPath, overwrite: true);

        return new CsvExportResult
        {
            Path = fullPath,
            BackupPath = backupPath,
            Width = width,
            Height = height,
            NonEmptyCells = nonEmpty
        };
    }

    /// <summary>
    /// Parses MagicQ Patch Export CSV (e.g. "patch_export.csv") where line 1 is
    /// "version,num_types,num_heads_hex,", next num_types lines describe fixture types,
    /// and remaining lines list heads with hex HeadNo, type_id, and hex abs DMX offset (0-based).
    /// </summary>
    public static List<PatchHead> ParsePatchCsv(string path)
    {
        if (string.IsNullOrWhiteSpace(path) || !File.Exists(path))
            throw new FileNotFoundException("Файл Patch CSV не найден", path);

        var lines = File.ReadAllLines(path, Encoding.UTF8)
            .Select(l => l.Trim())
            .Where(l => l.Length > 0)
            .ToList();
        if (lines.Count < 2)
            throw new InvalidDataException("Файл слишком короткий для MagicQ Patch CSV.");

        var headerParts = lines[0].Split(',', StringSplitOptions.RemoveEmptyEntries);
        if (headerParts.Length < 3 ||
            !int.TryParse(headerParts[1], NumberStyles.Integer, CultureInfo.InvariantCulture, out int numTypes))
        {
            throw new InvalidDataException(
                "Непохоже на MagicQ Patch CSV (ожидалась строка вида '1,5,3f,' в начале). Если это Grid CSV — используй Import Grid CSV.");
        }

        var typeMap = new Dictionary<int, (string Name, string Type)>();
        int idx = 1;
        for (int t = 0; t < numTypes && idx < lines.Count; t++, idx++)
        {
            var p = lines[idx].Split(',');
            if (p.Length >= 4 && int.TryParse(p[0], NumberStyles.HexNumber, CultureInfo.InvariantCulture, out int typeId))
            {
                var vendor = p[1].Trim();
                var model = p[2].Trim();
                var mode = p[3].Trim();
                typeMap[typeId] = (model.Length > 0 ? model : vendor, $"{vendor} {model} {mode}".Trim());
            }
        }

        var heads = new List<PatchHead>();
        for (; idx < lines.Count; idx++)
        {
            var p = lines[idx].Split(',');
            if (p.Length < 3) continue;
            if (!int.TryParse(p[0], NumberStyles.HexNumber, CultureInfo.InvariantCulture, out int headNo)) continue;
            int.TryParse(p[1], NumberStyles.HexNumber, CultureInfo.InvariantCulture, out int typeId);
            if (!int.TryParse(p[2], NumberStyles.HexNumber, CultureInfo.InvariantCulture, out int absZeroBased)) continue;

            int uni = absZeroBased / 512 + 1;
            int ch = absZeroBased % 512 + 1;
            string dmx = $"{uni}-{ch:D3}";

            typeMap.TryGetValue(typeId, out var tInfo);
            var name = tInfo.Name ?? $"Type {typeId}";
            var fullType = tInfo.Type ?? name;

            heads.Add(new PatchHead
            {
                HeadNo = headNo,
                Dmx = dmx,
                Name = name,
                Type = fullType,
                Role = MagicQPatchService.ClassifyRole(fullType, name)
            });
        }

        MagicQPatchService.MarkDuplicates(heads);
        return heads;
    }
}
