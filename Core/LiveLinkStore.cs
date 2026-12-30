using System.IO;
using System.Text;
using System.Text.Json;

namespace GridStudioWin;

/// <summary>
/// The live link to MagicQ: writes gridN.csv into the folder the user picked and nothing else.
/// Off until a folder is picked in the dialog on this PC. The file name is built here from the grid number,
/// so a request can never point at a show file.
/// </summary>
public sealed class LiveLinkStore
{
    public const int MaxGridId = 5100;

    private readonly string _settingsPath;
    private readonly HashSet<string> _backedUp = new(StringComparer.OrdinalIgnoreCase);
    private readonly object _gate = new();

    public string Folder { get; private set; } = "";

    public LiveLinkStore(string? settingsPath = null)
    {
        _settingsPath = settingsPath ?? Path.Combine(AppPaths.DataDir, "livelink.json");
        try
        {
            if (!File.Exists(_settingsPath)) return;
            using var doc = JsonDocument.Parse(File.ReadAllText(_settingsPath, Encoding.UTF8));
            if (doc.RootElement.TryGetProperty("folder", out var f)) Folder = f.GetString() ?? "";
        }
        catch (Exception ex) when (ex is IOException or JsonException or UnauthorizedAccessException)
        {
            Folder = "";
        }
    }

    public void SetFolder(string folder)
    {
        lock (_gate)
        {
            Folder = folder.Trim();
            Directory.CreateDirectory(Path.GetDirectoryName(_settingsPath)!);
            File.WriteAllText(_settingsPath, JsonSerializer.Serialize(new { folder = Folder }), new UTF8Encoding(false));
        }
    }

    public CsvExportResult WriteGrid(GridPushRequest req)
    {
        if (string.IsNullOrWhiteSpace(Folder))
            throw new InvalidOperationException("Живая связь выключена: сначала выбери папку MagicQ на этом компьютере.");
        if (!Directory.Exists(Folder))
            throw new DirectoryNotFoundException($"Папка живой связи не найдена: {Folder}");
        if (req.GridId is < 1 or > MaxGridId)
            throw new InvalidOperationException($"Номер сетки должен быть от 1 до {MaxGridId}.");
        if (req.Cells.All(c => c.HeadNo <= 0))
            throw new InvalidOperationException("Сетка пустая. Пустую в MagicQ не отправляю, чтобы не стереть то, что там есть.");

        var path = Path.Combine(Folder, $"grid{req.GridId}.csv");
        lock (_gate)
        {
            // One backup per file per run: the state before this program first touched it.
            bool backup = _backedUp.Add(path);
            return GridCsvService.ExportGridCsv(path, req.Width, req.Height, req.Cells, backup);
        }
    }
}
