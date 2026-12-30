using System.IO;
using System.Text;
using System.Text.Json;

namespace GridStudioWin;

/// <summary>One show as the list of shows needs it. The grids themselves are in shows\{Id}.json.</summary>
public sealed class ShowInfo
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    /// <summary>Named by the program: takes the name of the console's show as soon as that is known.</summary>
    public bool AutoNamed { get; set; }
    /// <summary>Names of the show files on the console that belong here. One show is often saved under several names.</summary>
    public List<string> ConsoleShows { get; set; } = [];
    public int Grids { get; set; }
    public int Heads { get; set; }
    public DateTime Saved { get; set; }
}

public sealed class ShowIndex
{
    public string Current { get; set; } = "";
    public List<ShowInfo> Shows { get; set; } = [];
}

/// <summary>
/// The user's shows: each has its own grids, patch and console settings. These are this program's own files in its data
/// folder; the console's show files are never opened, only their names come here from the console's web page.
/// </summary>
public sealed class ShowStore
{
    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        WriteIndented = true
    };

    private readonly string _dir;
    private readonly string _indexPath;
    private readonly object _gate = new();
    private readonly ShowIndex _index;
    /// <summary>Number of the last save of every show. Starts anew with the program, so a page left open notices that too.</summary>
    private readonly Dictionary<string, long> _revs = [];
    private readonly long _firstRev = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

    public ShowStore(string? dataDir = null)
    {
        var data = dataDir ?? AppPaths.DataDir;
        _dir = Path.Combine(data, "shows");
        _indexPath = Path.Combine(data, "shows.json");
        _index = Read<ShowIndex>(_indexPath) ?? new ShowIndex();
        _index.Shows.RemoveAll(s => !IsId(s.Id));
        if (_index.Shows.Count == 0)
        {
            // Shows left without a list are put back into it; otherwise the work of the versions before shows becomes the
            // first one. Its session.json stays where it was.
            foreach (var file in Directory.Exists(_dir) ? Directory.GetFiles(_dir, "*.json") : [])
                if (IsId(Path.GetFileNameWithoutExtension(file)) && Read<GridProject>(file) is { } found)
                    Add($"Шоу {_index.Shows.Count + 1}", found, "", true, Path.GetFileNameWithoutExtension(file));
            if (_index.Shows.Count == 0)
                Add("Моё шоу", Read<GridProject>(Path.Combine(data, "session.json")), "", true);
        }
        if (_index.Shows.All(s => s.Id != _index.Current)) _index.Current = _index.Shows[0].Id;
    }

    public ShowIndex List()
    {
        lock (_gate)
            return JsonSerializer.Deserialize<ShowIndex>(JsonSerializer.Serialize(_index, JsonOpts), JsonOpts)!;
    }

    /// <summary>The open show. Null project means it has nothing saved yet.</summary>
    public (string Id, GridProject? Project, long Rev) Current()
    {
        lock (_gate) return (_index.Current, Load(_index.Current), RevOf(_index.Current));
    }

    public (string Id, long Rev) CurrentRev()
    {
        lock (_gate) return (_index.Current, RevOf(_index.Current));
    }

    public (GridProject? Project, long Rev) Open(string id)
    {
        lock (_gate)
        {
            _index.Current = Find(id).Id;
            WriteIndex();
            return (Load(id), RevOf(id));
        }
    }

    public (GridProject Project, long Rev) Create(string name, GridProject project, string consoleShow)
    {
        lock (_gate)
        {
            var show = Add(CleanName(name), project, consoleShow, false);
            _index.Current = show.Id;
            WriteIndex();
            return (Load(show.Id)!, RevOf(show.Id));
        }
    }

    /// <summary>
    /// Saves into the show the project came from, even if another one has been opened since. If another device has saved
    /// it after <paramref name="rev"/>, nothing is written and that newer state comes back to be merged.
    /// </summary>
    public (bool Saved, long Rev, GridProject? Newer) Save(GridProject project, long rev)
    {
        lock (_gate)
        {
            var id = project.ShowId.Length > 0 ? project.ShowId : _index.Current;
            var show = _index.Shows.FirstOrDefault(s => s.Id == id);
            if (show == null) return (false, rev, null);
            if (rev != RevOf(id) && Load(id) is { } newer) return (false, RevOf(id), newer);
            Write(show, project);
            WriteIndex();
            return (true, RevOf(id), null);
        }
    }

    public void Rename(string id, string name)
    {
        lock (_gate)
        {
            var show = Find(id);
            show.Name = CleanName(name);
            show.AutoNamed = false;
            WriteIndex();
        }
    }

    /// <summary>From now on this show of the console belongs to this show here, and to no other.</summary>
    public void Bind(string id, string consoleShow)
    {
        consoleShow = consoleShow.Trim();
        if (consoleShow.Length == 0) return;
        lock (_gate)
        {
            var show = Find(id);
            foreach (var s in _index.Shows) s.ConsoleShows.RemoveAll(n => Same(n, consoleShow));
            show.ConsoleShows.Add(consoleShow);
            if (show.AutoNamed)
            {
                show.Name = consoleShow;
                show.AutoNamed = false;
            }
            WriteIndex();
        }
    }

    /// <summary>Takes the show off the list. Its file is moved to shows\deleted, so a mistake can be undone by hand.</summary>
    public void Delete(string id)
    {
        lock (_gate)
        {
            var show = Find(id);
            if (id == _index.Current) throw new InvalidOperationException("Это шоу сейчас открыто. Сначала открой другое.");
            if (File.Exists(PathOf(id)))
            {
                var bin = Path.Combine(_dir, "deleted");
                Directory.CreateDirectory(bin);
                File.Move(PathOf(id), Path.Combine(bin, $"{id}.json"), overwrite: true);
            }
            _index.Shows.Remove(show);
            WriteIndex();
        }
    }

    private long RevOf(string id) => _revs.GetValueOrDefault(id, _firstRev);
    private static bool Same(string a, string b) => a.Equals(b, StringComparison.OrdinalIgnoreCase);
    private static bool IsId(string id) => id.Length is > 0 and <= 40 && id.All(char.IsAsciiLetterOrDigit);
    private string PathOf(string id) => Path.Combine(_dir, $"{id}.json");

    private static string CleanName(string name)
    {
        name = name.Trim();
        if (name.Length == 0) throw new InvalidOperationException("Дай шоу имя.");
        return name.Length > 80 ? name[..80] : name;
    }

    private ShowInfo Find(string id) =>
        _index.Shows.FirstOrDefault(s => s.Id == id) ?? throw new InvalidOperationException("Такого шоу здесь больше нет.");

    private ShowInfo Add(string name, GridProject? project, string consoleShow, bool autoNamed, string? id = null)
    {
        var show = new ShowInfo { Id = id ?? Guid.NewGuid().ToString("N")[..12], Name = name, AutoNamed = autoNamed, Saved = DateTime.Now };
        _index.Shows.Add(show);
        if (project != null) Write(show, project);
        if (consoleShow.Trim().Length > 0) Bind(show.Id, consoleShow);
        else WriteIndex();
        return show;
    }

    private GridProject? Load(string id)
    {
        var project = Read<GridProject>(PathOf(id));
        if (project != null) project.ShowId = id;
        return project;
    }

    private void Write(ShowInfo show, GridProject project)
    {
        project.ShowId = show.Id;
        WriteFile(PathOf(show.Id), project);
        _revs[show.Id] = RevOf(show.Id) + 1;
        show.Grids = Math.Max(1, project.Grids.Count);
        show.Heads = project.Patch.Count;
        show.Saved = DateTime.Now;
    }

    private void WriteIndex() => WriteFile(_indexPath, _index);

    private static void WriteFile<T>(string path, T value)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var tmp = path + ".tmp";
        File.WriteAllText(tmp, JsonSerializer.Serialize(value, JsonOpts), new UTF8Encoding(false));
        File.Move(tmp, path, overwrite: true);
    }

    private static T? Read<T>(string path) where T : class
    {
        if (!File.Exists(path)) return null;
        try
        {
            return JsonSerializer.Deserialize<T>(File.ReadAllText(path, Encoding.UTF8), JsonOpts);
        }
        catch (JsonException)
        {
            // Kept for a rescue by hand: the next save would write over it.
            File.Copy(path, path + ".broken", overwrite: true);
            return null;
        }
    }
}
