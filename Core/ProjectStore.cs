using System.IO;
using System.Text;
using System.Text.Json;

namespace GridStudioWin;

/// <summary>
/// Saves/loads GridStudio JSON projects and synchronizes geometry + subgroups when the MagicQ patch updates.
/// </summary>
public static class ProjectStore
{
    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        WriteIndented = true
    };

    public static void SaveProject(string path, GridProject project)
    {
        if (string.IsNullOrWhiteSpace(path))
            throw new ArgumentException("Не указан путь для сохранения проекта.");
        var dir = Path.GetDirectoryName(path);
        if (!string.IsNullOrWhiteSpace(dir))
            Directory.CreateDirectory(dir);
        File.WriteAllText(path, JsonSerializer.Serialize(project, JsonOpts), new UTF8Encoding(false));
    }

    public static GridProject LoadProject(string path)
    {
        if (string.IsNullOrWhiteSpace(path) || !File.Exists(path))
            throw new FileNotFoundException("Файл проекта JSON не найден", path);
        var json = File.ReadAllText(path, Encoding.UTF8);
        return JsonSerializer.Deserialize<GridProject>(json, JsonOpts) ?? new GridProject();
    }

    public static PatchSyncResult SyncPatch(GridProject project, List<PatchHead> newPatch)
    {
        var oldKeys = project.Patch
            .Select(h => string.IsNullOrEmpty(h.Dmx) ? $"H:{h.HeadNo}" : h.Dmx)
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        var byDmx = newPatch
            .Where(h => !string.IsNullOrEmpty(h.Dmx))
            .GroupBy(h => h.Dmx, StringComparer.OrdinalIgnoreCase)
            .ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);

        var byHead = newPatch
            .GroupBy(h => h.HeadNo)
            .ToDictionary(g => g.Key, g => g.First());

        int added = newPatch.Count(h => !oldKeys.Contains(string.IsNullOrEmpty(h.Dmx) ? $"H:{h.HeadNo}" : h.Dmx));
        var missingHeads = new HashSet<int>();

        void SyncCells(List<GridCell> cells)
        {
            foreach (var cell in cells)
            {
                PatchHead? match = null;
                if (!string.IsNullOrEmpty(cell.Dmx))
                    byDmx.TryGetValue(cell.Dmx, out match);
                match ??= byHead.TryGetValue(cell.HeadNo, out var byH) ? byH : null;

                if (match == null)
                {
                    cell.Missing = true;
                    if (cell.HeadNo > 0) missingHeads.Add(cell.HeadNo);
                }
                else
                {
                    cell.Missing = false;
                    cell.HeadNo = match.HeadNo;
                    cell.Dmx = match.Dmx;
                    cell.Label = $"{match.HeadNo} {match.Name}".Trim();
                    cell.Role = match.Role;
                    cell.DuplicateHeadNo = match.DuplicateHeadNo;
                }
            }
        }

        SyncCells(project.Cells);
        foreach (var tab in project.Grids)
            SyncCells(tab.Cells);

        project.Patch = newPatch;

        return new PatchSyncResult
        {
            Project = project,
            AddedCount = added,
            MissingCount = missingHeads.Count,
            DuplicateHeadNoCount = newPatch.Count(h => h.DuplicateHeadNo),
            MissingHeadNos = missingHeads.OrderBy(x => x).ToList()
        };
    }
}
