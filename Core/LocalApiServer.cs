using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Text.Json;
using System.Windows;
using Microsoft.Win32;
using QRCoder;

namespace GridStudioWin;

/// <summary>
/// HTTP API (LAN + loopback) + static UI host for GridStudioWin (:8790).
/// </summary>
public sealed class LocalApiServer : IDisposable
{
    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true
    };

    private readonly string? _uiDistPath;
    private readonly Dictionary<string, string> _embeddedUi = new(StringComparer.OrdinalIgnoreCase);
    private readonly OscGroupService _osc = new();
    private readonly LiveLinkStore _link = new();
    private readonly ShowStore _shows = new();
    private readonly SemaphoreSlim _pushGate = new(1, 1);
    private (int GridId, string Print, DateTime At) _lastPush;
    private TcpListener? _listener;
    private CancellationTokenSource? _cts;

    public int Port { get; private set; } = AppPaths.Port;
    public bool HasUi =>
        (!string.IsNullOrWhiteSpace(_uiDistPath) && File.Exists(Path.Combine(_uiDistPath, "index.html"))) ||
        _embeddedUi.ContainsKey("index.html");

    public LocalApiServer(string? uiDistPath)
    {
        _uiDistPath = uiDistPath;
        var asm = Assembly.GetExecutingAssembly();
        foreach (var name in asm.GetManifestResourceNames())
        {
            var norm = name.Replace('\\', '/');
            if (!norm.StartsWith("ui/dist/", StringComparison.OrdinalIgnoreCase)) continue;
            var rel = norm["ui/dist/".Length..];
            if (!string.IsNullOrEmpty(rel))
                _embeddedUi[rel] = name;
        }
    }

    public void Start()
    {
        _cts = new CancellationTokenSource();
        try
        {
            _listener = new TcpListener(IPAddress.Any, Port);
            _listener.Start();
        }
        catch
        {
            _listener = new TcpListener(IPAddress.Any, 0);
            _listener.Start();
            Port = ((IPEndPoint)_listener.LocalEndpoint).Port;
        }
        _ = Task.Run(() => AcceptLoop(_cts.Token));
    }

    private async Task AcceptLoop(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested && _listener != null)
        {
            try
            {
                var client = await _listener.AcceptTcpClientAsync(ct);
                _ = Task.Run(() => HandleClient(client, ct), ct);
            }
            catch (OperationCanceledException) { break; }
            catch { }
        }
    }

    private async Task HandleClient(TcpClient client, CancellationToken ct)
    {
        using (client)
        {
            try
            {
                client.ReceiveTimeout = 10000;
                client.SendTimeout = 10000;
                using var stream = client.GetStream();
                var req = await ReadHttpRequest(stream, ct);
                if (req == null) return;

                if (req.Method == "OPTIONS")
                {
                    await WriteResponse(stream, "204 No Content", "text/plain", [], ct);
                    return;
                }

                var qIdx = req.Path.IndexOf('?');
                var route = qIdx >= 0 ? req.Path[..qIdx] : req.Path;
                var query = qIdx >= 0 ? req.Path[(qIdx + 1)..] : "";

                if (route.StartsWith("/api/", StringComparison.OrdinalIgnoreCase))
                {
                    if (!IsOwnHost(req.Host) || !IsSameOrigin(req.Host, req.Origin))
                    {
                        await WriteJson(stream, "403 Forbidden",
                            new { ok = false, error = "Запрос с чужого сайта отклонён." }, ct);
                        return;
                    }
                    if (TouchesDisk(route) && !IsThisComputer(client))
                    {
                        await WriteJson(stream, "403 Forbidden",
                            new { ok = false, error = "Файлы открываются и сохраняются только на самом компьютере." }, ct);
                        return;
                    }
                    await HandleApiAsync(stream, req.Method, route, query, req.Body, ct);
                    return;
                }

                await ServeStaticAsync(stream, route, ct);
            }
            catch { }
        }
    }

    /// <summary>
    /// Routes that take a path on the disk or open a dialog on the PC. The server listens on the whole network
    /// for tablets, and nobody out there may read or write files here.
    /// </summary>
    private static bool TouchesDisk(string route) => route is
        "/api/grid/import" or "/api/grid/export" or "/api/grid/export-subgroups" or
        "/api/patch/csv" or "/api/project/load" or "/api/project/save" or "/api/link/forget" or
        "/api/link/pick-folder" or "/api/shows/delete" || route.StartsWith("/api/dialog/", StringComparison.Ordinal);

    private static bool IsThisComputer(TcpClient client) =>
        client.Client.RemoteEndPoint is IPEndPoint { Address: var a } &&
        IPAddress.IsLoopback(a.IsIPv4MappedToIPv6 ? a.MapToIPv4() : a);

    private async Task HandleApiAsync(
        NetworkStream stream,
        string method,
        string route,
        string query,
        string body,
        CancellationToken ct)
    {
        try
        {
            switch (route)
            {
                case "/api/health" when method == "GET":
                {
                    var documentsDir = Path.Combine(
                        Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "Grid Studio");
                    await WriteJson(stream, "200 OK",
                        new { ok = true, port = Port, oscRunning = _osc.IsRunning, documentsDir, linkFolder = _link.Folder }, ct);
                    return;
                }

                case "/api/lan-info" when method == "GET":
                {
                    var adapters = GetLanAdapters();
                    var requestedIp = ParseQueryParam(query, "ip");
                    var selected = (!string.IsNullOrWhiteSpace(requestedIp)
                        ? adapters.FirstOrDefault(a => string.Equals(a.Ip, requestedIp, StringComparison.Ordinal))
                        : null) ?? adapters.FirstOrDefault();
                    var lanIp = !string.IsNullOrWhiteSpace(requestedIp) && selected == null
                        ? requestedIp!
                        : (selected?.Ip ?? "127.0.0.1");
                    var lanUrl = $"http://{lanIp}:{Port}/?touch=1";
                    var qrSvg = MakeQrSvg(lanUrl);
                    var dto = adapters.Select(a => new
                    {
                        name = a.Name,
                        ip = a.Ip,
                        kind = a.Kind,
                        label = $"{a.Kind} {a.Ip} ({a.Name})"
                    }).ToList();
                    await WriteJson(stream, "200 OK", new
                    {
                        ok = true,
                        port = Port,
                        lanIp,
                        lanUrl,
                        adapters = dto,
                        qrSvg
                    }, ct);
                    return;
                }

                case "/api/console/test" when method == "POST":
                {
                    using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(body) ? "{}" : body);
                    var rawHost = doc.RootElement.TryGetProperty("host", out var hEl) ? hEl.GetString() ?? "" : "";
                    int httpPort = doc.RootElement.TryGetProperty("httpPort", out var hpEl) ? hpEl.GetInt32() : 8080;
                    int oscPort = doc.RootElement.TryGetProperty("oscPort", out var opEl) ? opEl.GetInt32() : 8000;
                    int crepPort = doc.RootElement.TryGetProperty("crepPort", out var cpEl) ? cpEl.GetInt32() : 6553;
                    var transport = doc.RootElement.TryGetProperty("transport", out var trEl) ? trEl.GetString() ?? "osc_rpc" : "osc_rpc";

                    var cleanHost = rawHost.Trim();
                    if (cleanHost.StartsWith("http://", StringComparison.OrdinalIgnoreCase)) cleanHost = cleanHost[7..];
                    else if (cleanHost.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) cleanHost = cleanHost[8..];
                    var slashIdx = cleanHost.IndexOf('/');
                    if (slashIdx >= 0) cleanHost = cleanHost[..slashIdx];
                    var colonIdx = cleanHost.IndexOf(':');
                    if (colonIdx >= 0) cleanHost = cleanHost[..colonIdx];
                    if (string.IsNullOrWhiteSpace(cleanHost) ||
                        cleanHost.Equals("localhost", StringComparison.OrdinalIgnoreCase) ||
                        cleanHost.Equals("auto", StringComparison.OrdinalIgnoreCase))
                    {
                        cleanHost = "127.0.0.1";
                    }

                    httpPort = Math.Clamp(httpPort, 1, 65535);
                    var httpUrl = $"http://{cleanHost}:{httpPort}";
                    var (httpOk, latencyMs, httpMessage) = await MagicQPatchService.ProbeConsoleHttpAsync(httpUrl, ct);
                    bool useCrep = transport.Equals("crep_udp", StringComparison.OrdinalIgnoreCase);
                    int targetPort = useCrep ? crepPort : oscPort;

                    await WriteJson(stream, "200 OK", new
                    {
                        ok = true,
                        host = cleanHost,
                        httpUrl,
                        httpOk,
                        latencyMs,
                        httpMessage,
                        isLocal = MagicQPatchService.IsLocalUrl(httpUrl),
                        oscTarget = $"{cleanHost}:{targetPort}"
                    }, ct);
                    return;
                }

                case "/api/patch/http" when method == "POST":
                {
                    using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(body) ? "{}" : body);
                    var url = doc.RootElement.TryGetProperty("url", out var u) ? u.GetString() ?? "" : "";
                    bool passive = doc.RootElement.TryGetProperty("passive", out var ps) && ps.ValueKind == JsonValueKind.True;
                    var heads = await MagicQPatchService.FetchLivePatchAsync(url, passive, ct);
                    await WriteJson(stream, "200 OK", new { ok = true, heads }, ct);
                    return;
                }

                case "/api/dialog/open-file" when method == "POST":
                {
                    using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(body) ? "{}" : body);
                    var title = doc.RootElement.TryGetProperty("title", out var t) ? t.GetString() ?? "Выбор файла" : "Выбор файла";
                    var filter = doc.RootElement.TryGetProperty("filter", out var f) ? f.GetString() ?? "Все файлы (*.*)|*.*" : "Все файлы (*.*)|*.*";
                    var initialDir = doc.RootElement.TryGetProperty("initialDir", out var d) ? d.GetString() ?? "" : "";
                    var resolvedDir = Directory.Exists(initialDir)
                        ? initialDir
                        : Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);

                    string? selectedPath = null;
                    await Application.Current.Dispatcher.InvokeAsync(() =>
                    {
                        var dlg = new OpenFileDialog
                        {
                            Title = title,
                            Filter = filter,
                            InitialDirectory = resolvedDir,
                            CheckFileExists = true,
                            Multiselect = false
                        };
                        if (dlg.ShowDialog(Application.Current.MainWindow) == true)
                            selectedPath = dlg.FileName;
                    });

                    await WriteJson(stream, "200 OK", new { ok = true, path = selectedPath }, ct);
                    return;
                }

                case "/api/dialog/pick-folder" when method == "POST":
                {
                    using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(body) ? "{}" : body);
                    var title = doc.RootElement.TryGetProperty("title", out var t) ? t.GetString() ?? "Выбор папки" : "Выбор папки";
                    var initialDir = doc.RootElement.TryGetProperty("initialDir", out var d) ? d.GetString() ?? "" : "";
                    var resolvedDir = Directory.Exists(initialDir)
                        ? initialDir
                        : Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);

                    string? selectedPath = null;
                    await Application.Current.Dispatcher.InvokeAsync(() =>
                    {
                        var dlg = new Microsoft.Win32.OpenFolderDialog
                        {
                            Title = title,
                            InitialDirectory = resolvedDir,
                            Multiselect = false
                        };
                        if (dlg.ShowDialog(Application.Current.MainWindow) == true)
                            selectedPath = dlg.FolderName;
                    });

                    await WriteJson(stream, "200 OK", new { ok = true, path = selectedPath }, ct);
                    return;
                }

                case "/api/patch/csv" when method == "POST":
                {
                    using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(body) ? "{}" : body);
                    var path = doc.RootElement.TryGetProperty("path", out var p) ? p.GetString() ?? "" : "";
                    var heads = GridCsvService.ParsePatchCsv(path);
                    await WriteJson(stream, "200 OK", new { ok = true, heads }, ct);
                    return;
                }

                case "/api/link" when method == "GET":
                    await WriteJson(stream, "200 OK", new { ok = true, folder = _link.Folder }, ct);
                    return;

                case "/api/link/pick-folder" when method == "POST":
                {
                    // The folder can only come from this dialog, answered at the PC itself: a tablet or a web page
                    // on the network can push the grid, but can never say where on the disk it goes.
                    string? picked = null;
                    await Application.Current.Dispatcher.InvokeAsync(() =>
                    {
                        var dlg = new Microsoft.Win32.OpenFolderDialog
                        {
                            Title = "Папка, из которой MagicQ читает файлы сеток (grid*.csv)",
                            InitialDirectory = Directory.Exists(_link.Folder)
                                ? _link.Folder
                                : new[] { @"MagicQ\show", @"MagicQ", "" }
                                    .Select(d => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), d))
                                    .First(d => d.EndsWith('\\') || Directory.Exists(d)),
                            Multiselect = false
                        };
                        if (dlg.ShowDialog(Application.Current.MainWindow) == true)
                            picked = dlg.FolderName;
                    });
                    if (!string.IsNullOrWhiteSpace(picked)) _link.SetFolder(picked);
                    await WriteJson(stream, "200 OK", new { ok = true, folder = _link.Folder, picked = picked != null }, ct);
                    return;
                }

                case "/api/link/forget" when method == "POST":
                    _link.SetFolder("");
                    await WriteJson(stream, "200 OK", new { ok = true, folder = "" }, ct);
                    return;

                case "/api/grid/push" when method == "POST":
                {
                    var req = JsonSerializer.Deserialize<GridPushRequest>(body, JsonOpts)
                              ?? throw new InvalidDataException("Некорректный запрос отправки сетки.");
                    // The PC and a tablet may both be sending: the same grid a moment later is the same edit, seen by the other.
                    var print = $"{req.Width}x{req.Height} " + string.Join(' ', req.Cells.Select(c => $"{c.X},{c.Y}={c.HeadNo}.{c.ElementNo}"));
                    await _pushGate.WaitAsync(ct);
                    try
                    {
                        if (_lastPush.GridId == req.GridId && _lastPush.Print == print && DateTime.UtcNow - _lastPush.At < TimeSpan.FromSeconds(5))
                        {
                            await WriteJson(stream, "200 OK", new { ok = true, message = "Уже отправлено", logs = _osc.GetLogs() }, ct);
                            return;
                        }
                        var res = _link.WriteGrid(req);
                        var (ok, summary) = await _osc.LoadGridAsync(req.Config, req.GridId, res.NonEmptyCells);
                        if (ok) _lastPush = (req.GridId, print, DateTime.UtcNow);
                        await WriteJson(stream, ok ? "200 OK" : "400 Bad Request",
                            new { ok, message = summary, error = ok ? null : summary, result = res, logs = _osc.GetLogs() }, ct);
                    }
                    finally
                    {
                        _pushGate.Release();
                    }
                    return;
                }

                case "/api/grid/import" when method == "POST":
                {
                    using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(body) ? "{}" : body);
                    var path = doc.RootElement.TryGetProperty("path", out var p) ? p.GetString() ?? "" : "";
                    List<PatchHead>? patch = null;
                    if (doc.RootElement.TryGetProperty("patch", out var patchEl))
                        patch = patchEl.Deserialize<List<PatchHead>>(JsonOpts);
                    var imp = GridCsvService.ParseGridCsv(path, patch);
                    await WriteJson(stream, "200 OK", new { ok = true, result = imp }, ct);
                    return;
                }

                case "/api/grid/export" when method == "POST":
                {
                    var req = JsonSerializer.Deserialize<CsvExportRequest>(body, JsonOpts)
                              ?? throw new InvalidDataException("Некорректный запрос экспорта CSV.");
                    var res = GridCsvService.ExportGridCsv(req.FullPath, req.Width, req.Height, req.Cells, req.CreateBackup);
                    await WriteJson(stream, "200 OK", new { ok = true, result = res }, ct);
                    return;
                }

                case "/api/grid/export-subgroups" when method == "POST":
                {
                    var req = JsonSerializer.Deserialize<SubgroupCsvExportRequest>(body, JsonOpts)
                              ?? throw new InvalidDataException("Некорректный запрос экспорта подгрупп.");
                    if (string.IsNullOrWhiteSpace(req.ShowDir))
                        throw new ArgumentException("Не указана папка шоу для экспорта grid<100+G>.csv.");

                    var results = new List<CsvExportResult>();
                    foreach (var sg in req.Subgroups.Where(s => s.Enabled && s.GroupNo > 0))
                    {
                        var subCells = GridCsvService.CellsOfSubgroup(req.Cells, sg);
                        var filePath = Path.Combine(req.ShowDir, $"grid{100 + sg.GroupNo}.csv");
                        results.Add(GridCsvService.ExportGridCsv(
                            filePath, req.Width, req.Height, subCells, req.CreateBackup));
                    }
                    await WriteJson(stream, "200 OK", new { ok = true, results }, ct);
                    return;
                }

                case "/api/project/save" when method == "POST":
                {
                    using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(body) ? "{}" : body);
                    var path = doc.RootElement.TryGetProperty("path", out var p) ? p.GetString() ?? "" : "";
                    var project = doc.RootElement.GetProperty("project").Deserialize<GridProject>(JsonOpts)
                                  ?? throw new InvalidDataException("Некорректные данные проекта.");
                    ProjectStore.SaveProject(path, project);
                    await WriteJson(stream, "200 OK", new { ok = true, path }, ct);
                    return;
                }

                case "/api/project/load" when method == "POST":
                {
                    using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(body) ? "{}" : body);
                    var path = doc.RootElement.TryGetProperty("path", out var p) ? p.GetString() ?? "" : "";
                    var project = ProjectStore.LoadProject(path);
                    await WriteJson(stream, "200 OK", new { ok = true, project }, ct);
                    return;
                }

                case "/api/session" when method == "GET":
                {
                    var (id, project, rev) = _shows.Current();
                    await WriteJson(stream, "200 OK", new { ok = true, showId = id, project, rev }, ct);
                    return;
                }

                case "/api/session/rev" when method == "GET":
                {
                    var (id, rev) = _shows.CurrentRev();
                    await WriteJson(stream, "200 OK", new { ok = true, showId = id, rev }, ct);
                    return;
                }

                case "/api/session" when method == "POST":
                {
                    var project = JsonSerializer.Deserialize<GridProject>(string.IsNullOrWhiteSpace(body) ? "{}" : body, JsonOpts)
                                  ?? throw new InvalidDataException("Некорректные данные сеанса.");
                    // A page left open from before an update knows nothing of the others and would write over them.
                    if (!query.StartsWith("rev=") || !long.TryParse(query[4..], out var since))
                        throw new InvalidDataException("Программа обновилась. Обнови страницу.");
                    var (saved, rev, newer) = _shows.Save(project, since);
                    await WriteJson(stream, "200 OK", new { ok = true, saved, rev, project = newer }, ct);
                    return;
                }

                case "/api/shows/state" when method == "POST":
                {
                    // Null: the console does not answer. Empty: it does, but does not tell the name of its show.
                    var req = ShowRequest(body);
                    var url = MagicQPatchService.NormalizeBaseUrl(req.Url);
                    if (req.Fresh) ShowWatch.AskAgain(url);
                    var consoleShow = await ShowWatch.NameAsync(url, ct);
                    var list = _shows.List();
                    await WriteJson(stream, "200 OK", new { ok = true, current = list.Current, shows = list.Shows, consoleShow }, ct);
                    return;
                }

                case "/api/shows/open" when method == "POST":
                {
                    var id = ShowRequest(body).Id;
                    var (project, rev) = _shows.Open(id);
                    await WriteJson(stream, "200 OK", new { ok = true, showId = id, project, rev }, ct);
                    return;
                }

                case "/api/shows/create" when method == "POST":
                {
                    var r = ShowRequest(body);
                    var (project, rev) = _shows.Create(r.Name, r.Project ?? new GridProject(), r.ConsoleShow);
                    await WriteJson(stream, "200 OK", new { ok = true, showId = project.ShowId, project, rev }, ct);
                    return;
                }

                case "/api/shows/rename" when method == "POST":
                case "/api/shows/bind" when method == "POST":
                case "/api/shows/delete" when method == "POST":
                {
                    var r = ShowRequest(body);
                    if (route.EndsWith("rename")) _shows.Rename(r.Id, r.Name);
                    else if (route.EndsWith("bind")) _shows.Bind(r.Id, r.ConsoleShow);
                    else _shows.Delete(r.Id);
                    await WriteJson(stream, "200 OK", new { ok = true, shows = _shows.List().Shows }, ct);
                    return;
                }

                case "/api/project/sync-patch" when method == "POST":
                {
                    using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(body) ? "{}" : body);
                    var project = doc.RootElement.GetProperty("project").Deserialize<GridProject>(JsonOpts)
                                  ?? new GridProject();
                    var newPatch = doc.RootElement.GetProperty("patch").Deserialize<List<PatchHead>>(JsonOpts)
                                   ?? [];
                    var sync = ProjectStore.SyncPatch(project, newPatch);
                    await WriteJson(stream, "200 OK", new { ok = true, result = sync }, ct);
                    return;
                }

                case "/api/osc/select" when method == "POST":
                {
                    var req = JsonSerializer.Deserialize<OscSelectRequest>(body, JsonOpts)
                              ?? throw new InvalidDataException("Некорректный запрос выделения.");
                    var (ok, summary) = await _osc.SelectHeadsAsync(req);
                    await WriteJson(stream, ok ? "200 OK" : "400 Bad Request",
                        new { ok, message = summary, logs = _osc.GetLogs() }, ct);
                    return;
                }

                case "/api/plan/live" when method == "POST":
                {
                    using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(body) ? "{}" : body);
                    var url = doc.RootElement.TryGetProperty("url", out var u) ? u.GetString() ?? "" : "";
                    List<PatchHead>? patch = null;
                    if (doc.RootElement.TryGetProperty("patch", out var patchEl) &&
                        patchEl.ValueKind == JsonValueKind.Array)
                    {
                        patch = patchEl.Deserialize<List<PatchHead>>(JsonOpts);
                    }
                    var result = await MagicQPatchService.FetchLivePlanAsync(url, patch, ct);
                    await WriteJson(stream, "200 OK", new { ok = true, result }, ct);
                    return;
                }

                case "/api/groups/live" when method == "POST":
                {
                    using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(body) ? "{}" : body);
                    var url = doc.RootElement.TryGetProperty("url", out var u) ? u.GetString() ?? "" : "";
                    var groups = await MagicQPatchService.FetchLiveGroupsAsync(url, ct);
                    await WriteJson(stream, "200 OK", new { ok = true, groups }, ct);
                    return;
                }

                case "/api/outputs/live" when method == "POST":
                {
                    using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(body) ? "{}" : body);
                    var url = doc.RootElement.TryGetProperty("url", out var u) ? u.GetString() ?? "" : "";
                    var result = await MagicQPatchService.FetchLiveActiveOutputsAsync(url, ct);
                    await WriteJson(stream, "200 OK",
                        new { ok = true, intensities = result.Intensities, view = result.View, plan = result.Plan }, ct);
                    return;
                }

                case "/api/palettes/live" when method == "POST":
                {
                    using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(body) ? "{}" : body);
                    var url = doc.RootElement.TryGetProperty("url", out var u) ? u.GetString() ?? "" : "";
                    var kind = doc.RootElement.TryGetProperty("kind", out var k) ? k.GetString() ?? "colour" : "colour";
                    var palettes = await MagicQPatchService.FetchLivePalettesAsync(url, kind, ct);
                    await WriteJson(stream, "200 OK", new { ok = true, palettes }, ct);
                    return;
                }

                case "/api/osc/include-palette" when method == "POST":
                {
                    using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(body) ? "{}" : body);
                    var cfg = doc.RootElement.TryGetProperty("config", out var cEl)
                        ? cEl.Deserialize<OscConfig>(JsonOpts) ?? new OscConfig()
                        : new OscConfig();
                    var kind = doc.RootElement.TryGetProperty("kind", out var kEl) ? kEl.GetString() ?? "" : "";
                    int id = doc.RootElement.TryGetProperty("id", out var idEl) ? idEl.GetInt32() : 0;
                    var name = doc.RootElement.TryGetProperty("name", out var nEl) ? nEl.GetString() ?? "" : "";
                    var (ok, summary) = await _osc.IncludePaletteAsync(cfg, kind, id, name);
                    await WriteJson(stream, ok ? "200 OK" : "400 Bad Request",
                        new { ok, message = summary, logs = _osc.GetLogs() }, ct);
                    return;
                }

                case "/api/osc/dimmer" when method == "POST":
                {
                    using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(body) ? "{}" : body);
                    var cfg = doc.RootElement.TryGetProperty("config", out var cEl)
                        ? cEl.Deserialize<OscConfig>(JsonOpts) ?? new OscConfig()
                        : new OscConfig();
                    int level = doc.RootElement.TryGetProperty("level", out var lvEl) ? lvEl.GetInt32() : 0;
                    var (ok, summary) = await _osc.SetDimmerAsync(cfg, level);
                    await WriteJson(stream, ok ? "200 OK" : "400 Bad Request",
                        new { ok, message = summary, logs = _osc.GetLogs() }, ct);
                    return;
                }

                case "/api/osc/select-group" when method == "POST":
                {
                    using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(body) ? "{}" : body);
                    var cfg = doc.RootElement.TryGetProperty("config", out var cEl)
                        ? cEl.Deserialize<OscConfig>(JsonOpts) ?? new OscConfig()
                        : new OscConfig();
                    int groupNo = doc.RootElement.TryGetProperty("groupNo", out var gEl) ? gEl.GetInt32() : 0;
                    var label = doc.RootElement.TryGetProperty("label", out var lEl) ? lEl.GetString() ?? "" : "";
                    var (ok, summary) = await _osc.SelectMagicQGroupAsync(cfg, groupNo, label);
                    await WriteJson(stream, ok ? "200 OK" : "400 Bad Request",
                        new { ok, message = summary, logs = _osc.GetLogs() }, ct);
                    return;
                }

                case "/api/osc/select-groups" when method == "POST":
                {
                    using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(body) ? "{}" : body);
                    var cfg = doc.RootElement.TryGetProperty("config", out var cEl)
                        ? cEl.Deserialize<OscConfig>(JsonOpts) ?? new OscConfig()
                        : new OscConfig();
                    var groupNos = doc.RootElement.TryGetProperty("groupNos", out var gsEl) && gsEl.ValueKind == JsonValueKind.Array
                        ? gsEl.Deserialize<List<int>>(JsonOpts) ?? []
                        : [];
                    var label = doc.RootElement.TryGetProperty("label", out var lEl) ? lEl.GetString() ?? "" : "";
                    var magicQUrl = doc.RootElement.TryGetProperty("magicQUrl", out var muEl) ? muEl.GetString() : null;
                    var (ok, summary) = await _osc.SelectMagicQGroupsAsync(cfg, groupNos, label, magicQUrl);
                    await WriteJson(stream, ok ? "200 OK" : "400 Bad Request",
                        new { ok, message = summary, logs = _osc.GetLogs() }, ct);
                    return;
                }

                case "/api/osc/action" when method == "POST":
                {
                    using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(body) ? "{}" : body);
                    var cfg = doc.RootElement.TryGetProperty("config", out var cEl)
                        ? cEl.Deserialize<OscConfig>(JsonOpts) ?? new OscConfig()
                        : new OscConfig();
                    var action = doc.RootElement.TryGetProperty("action", out var aEl) ? aEl.GetString() ?? "" : "";
                    var label = doc.RootElement.TryGetProperty("label", out var lEl) ? lEl.GetString() : null;
                    List<int>? headNos = null;
                    if (doc.RootElement.TryGetProperty("headNos", out var hEl) &&
                        hEl.ValueKind == JsonValueKind.Array)
                    {
                        headNos = hEl.Deserialize<List<int>>(JsonOpts);
                    }
                    List<string>? headTokens = null;
                    if (doc.RootElement.TryGetProperty("headTokens", out var htEl) &&
                        htEl.ValueKind == JsonValueKind.Array)
                    {
                        headTokens = htEl.Deserialize<List<string>>(JsonOpts);
                    }
                    var magicQUrl = doc.RootElement.TryGetProperty("magicQUrl", out var muEl)
                        ? muEl.GetString()
                        : null;
                    var (ok, summary) = await _osc.SendConsoleActionAsync(cfg, action, headNos, label, headTokens, magicQUrl);
                    await WriteJson(stream, ok ? "200 OK" : "400 Bad Request",
                        new { ok, message = summary, logs = _osc.GetLogs() }, ct);
                    return;
                }

                case "/api/osc/send" when method == "POST":
                {
                    var req = JsonSerializer.Deserialize<OscBatchRequest>(body, JsonOpts)
                              ?? throw new InvalidDataException("Некорректный OSC-запрос.");
                    var (ok, summary) = await _osc.SendSubgroupsAsync(req);
                    await WriteJson(stream, ok ? "200 OK" : "400 Bad Request",
                        new { ok, message = summary, logs = _osc.GetLogs() }, ct);
                    return;
                }

                case "/api/osc/stop" when method == "POST":
                    _osc.Stop();
                    await WriteJson(stream, "200 OK", new { ok = true }, ct);
                    return;

                case "/api/osc/logs" when method == "GET":
                {
                    long since = 0;
                    foreach (var part in query.Split('&', StringSplitOptions.RemoveEmptyEntries))
                    {
                        var kv = part.Split('=', 2);
                        if (kv.Length == 2 && kv[0] == "since") long.TryParse(kv[1], out since);
                    }
                    await WriteJson(stream, "200 OK",
                        new { ok = true, running = _osc.IsRunning, logs = _osc.GetLogs(since) }, ct);
                    return;
                }

                case "/api/osc/clear-logs" when method == "POST":
                    _osc.ClearLogs();
                    await WriteJson(stream, "200 OK", new { ok = true }, ct);
                    return;

                default:
                    await WriteJson(stream, "404 Not Found", new { ok = false, error = $"Неизвестный маршрут: {route}" }, ct);
                    return;
            }
        }
        catch (Exception ex)
        {
            await WriteJson(stream, "400 Bad Request", new { ok = false, error = ex.Message }, ct);
        }
    }

    private async Task ServeStaticAsync(NetworkStream stream, string route, CancellationToken ct)
    {
        var relPath = route == "/" ? "index.html" : route.TrimStart('/');

        if (!string.IsNullOrWhiteSpace(_uiDistPath) && Directory.Exists(_uiDistPath))
        {
            var relOs = relPath.Replace('/', Path.DirectorySeparatorChar);
            var full = Path.GetFullPath(Path.Combine(_uiDistPath, relOs));
            var distRoot = Path.GetFullPath(_uiDistPath);
            if (!full.StartsWith(distRoot, StringComparison.OrdinalIgnoreCase) || !File.Exists(full))
            {
                full = Path.Combine(distRoot, "index.html");
            }
            if (File.Exists(full))
            {
                var fileBytes = await File.ReadAllBytesAsync(full, ct);
                await WriteResponse(stream, "200 OK", GetMimeType(full), fileBytes, ct);
                return;
            }
        }

        if (_embeddedUi.Count > 0)
        {
            var normRel = relPath.Replace('\\', '/');
            if (!_embeddedUi.TryGetValue(normRel, out var resName))
            {
                normRel = "index.html";
                _embeddedUi.TryGetValue(normRel, out resName);
            }
            if (!string.IsNullOrEmpty(resName))
            {
                using var resStream = Assembly.GetExecutingAssembly().GetManifestResourceStream(resName);
                if (resStream != null)
                {
                    using var ms = new MemoryStream();
                    await resStream.CopyToAsync(ms, ct);
                    await WriteResponse(stream, "200 OK", GetMimeType(normRel), ms.ToArray(), ct);
                    return;
                }
            }
        }

        if (!HasUi)
        {
            var html = "<h1>GridStudioWin API</h1><p>UI не собран. Выполни npm install &amp;&amp; npm run build в папке ui.</p>";
            await WriteResponse(stream, "200 OK", "text/html; charset=utf-8", Encoding.UTF8.GetBytes(html), ct);
            return;
        }

        await WriteResponse(stream, "404 Not Found", "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("Not Found"), ct);
    }

    private static string GetMimeType(string pathOrName) =>
        Path.GetExtension(pathOrName).ToLowerInvariant() switch
        {
            ".html" => "text/html; charset=utf-8",
            ".js" or ".mjs" => "application/javascript; charset=utf-8",
            ".css" => "text/css; charset=utf-8",
            ".svg" => "image/svg+xml",
            ".png" => "image/png",
            ".woff2" => "font/woff2",
            ".woff" => "font/woff",
            ".ttf" => "font/ttf",
            ".ico" => "image/x-icon",
            ".webmanifest" => "application/manifest+json; charset=utf-8",
            ".json" => "application/json; charset=utf-8",
            ".wasm" => "application/wasm",
            _ => "application/octet-stream"
        };

    private sealed record HttpReq(string Method, string Path, string Body, string Host, string Origin);

    private static async Task<HttpReq?> ReadHttpRequest(NetworkStream stream, CancellationToken ct)
    {
        var buf = new byte[32768];
        var ms = new MemoryStream();
        int headerEnd = -1;
        while (ms.Length < 1024 * 1024)
        {
            var n = await stream.ReadAsync(buf, ct);
            if (n <= 0) break;
            ms.Write(buf, 0, n);
            headerEnd = IndexOfHeaderEnd(ms.GetBuffer(), (int)ms.Length);
            if (headerEnd >= 0) break;
        }
        if (headerEnd < 0) return null;

        var raw = ms.ToArray();
        var headerText = Encoding.ASCII.GetString(raw, 0, headerEnd);
        var lines = headerText.Split("\r\n");
        if (lines.Length == 0) return null;
        var first = lines[0].Split(' ');
        if (first.Length < 2) return null;

        int contentLen = 0;
        string host = "", origin = "";
        foreach (var line in lines.Skip(1))
        {
            if (line.StartsWith("Host:", StringComparison.OrdinalIgnoreCase)) host = line[5..].Trim();
            if (line.StartsWith("Origin:", StringComparison.OrdinalIgnoreCase)) origin = line[7..].Trim();
            if (line.StartsWith("Content-Length:", StringComparison.OrdinalIgnoreCase) &&
                int.TryParse(line.Split(':', 2)[1].Trim(), out var len))
            {
                contentLen = Math.Clamp(len, 0, 8 * 1024 * 1024);
            }
        }

        var bodyStart = headerEnd + 4;
        while (ms.Length - bodyStart < contentLen)
        {
            var n = await stream.ReadAsync(buf, ct);
            if (n <= 0) break;
            ms.Write(buf, 0, n);
        }
        var all = ms.ToArray();
        var bodyLen = Math.Min(contentLen, Math.Max(0, all.Length - bodyStart));
        var body = bodyLen > 0 ? Encoding.UTF8.GetString(all, bodyStart, bodyLen) : "";
        return new HttpReq(first[0].ToUpperInvariant(), first[1], body, host, origin);
    }

    /// <summary>
    /// The API drives a lighting console, so only its own page may call it. A site open in the same browser
    /// sends its own Origin and is turned away; requests without Origin (scripts, curl) are allowed.
    /// </summary>
    public static bool IsSameOrigin(string host, string origin) =>
        string.IsNullOrEmpty(origin) ||
        (Uri.TryCreate(origin, UriKind.Absolute, out var o) &&
         string.Equals(o.Authority, host, StringComparison.OrdinalIgnoreCase));

    /// <summary>
    /// The page is opened by address or by the PC's own name. Any other name in Host is a foreign site whose
    /// domain was pointed at this PC to get around the origin check.
    /// </summary>
    public static bool IsOwnHost(string host)
    {
        if (string.IsNullOrEmpty(host)) return true;
        if (!Uri.TryCreate("http://" + host, UriKind.Absolute, out var u)) return false;
        if (u.HostNameType is UriHostNameType.IPv4 or UriHostNameType.IPv6 || u.IsLoopback) return true;
        var pc = Environment.MachineName;
        return u.Host.Equals(pc, StringComparison.OrdinalIgnoreCase) ||
               u.Host.Equals(pc + ".local", StringComparison.OrdinalIgnoreCase);
    }

    private static int IndexOfHeaderEnd(byte[] arr, int len)
    {
        for (int i = 0; i <= len - 4; i++)
        {
            if (arr[i] == '\r' && arr[i + 1] == '\n' && arr[i + 2] == '\r' && arr[i + 3] == '\n')
                return i;
        }
        return -1;
    }

    private static Task WriteJson(NetworkStream stream, string status, object obj, CancellationToken ct)
    {
        var json = JsonSerializer.Serialize(obj, JsonOpts);
        return WriteResponse(stream, status, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(json), ct);
    }

    private static async Task WriteResponse(
        NetworkStream stream,
        string status,
        string contentType,
        byte[] body,
        CancellationToken ct)
    {
        var head =
            $"HTTP/1.1 {status}\r\n" +
            $"Content-Type: {contentType}\r\n" +
            $"Content-Length: {body.Length}\r\n" +
            "Cache-Control: no-store\r\n" +
            "Connection: close\r\n\r\n";
        var headBytes = Encoding.ASCII.GetBytes(head);
        await stream.WriteAsync(headBytes, ct);
        if (body.Length > 0) await stream.WriteAsync(body, ct);
    }

    private sealed class ShowRequestBody
    {
        public string Id { get; set; } = "";
        public string Name { get; set; } = "";
        public string Url { get; set; } = "";
        public string ConsoleShow { get; set; } = "";
        /// <summary>The user is looking at the shows: a show saved under a new name looks the same otherwise.</summary>
        public bool Fresh { get; set; }
        public GridProject? Project { get; set; }
    }

    private static ShowRequestBody ShowRequest(string body) =>
        JsonSerializer.Deserialize<ShowRequestBody>(string.IsNullOrWhiteSpace(body) ? "{}" : body, JsonOpts) ?? new ShowRequestBody();

    public void Dispose()
    {
        _cts?.Cancel();
        try { _listener?.Stop(); } catch { }
        _osc.Dispose();
    }

    private sealed record LanAdapter(string Name, string Ip, string Kind, bool IsArtNet, int Priority);

    private static string MakeQrSvg(string url)
    {
        using var gen = new QRCodeGenerator();
        using var data = gen.CreateQrCode(url, QRCodeGenerator.ECCLevel.M);
        var svg = new SvgQRCode(data);
        return svg.GetGraphic(5, "#0b0e14", "#ffffff", true, SvgQRCode.SizingMode.ViewBoxAttribute);
    }

    private static string? ParseQueryParam(string query, string key)
    {
        if (string.IsNullOrEmpty(query)) return null;
        foreach (var part in query.Split('&', StringSplitOptions.RemoveEmptyEntries))
        {
            var kv = part.Split('=', 2);
            if (kv.Length == 2 && string.Equals(Uri.UnescapeDataString(kv[0]), key, StringComparison.OrdinalIgnoreCase))
                return Uri.UnescapeDataString(kv[1]).Trim();
        }
        return null;
    }

    private static List<LanAdapter> GetLanAdapters()
    {
        var list = new List<LanAdapter>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        try
        {
            foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (ni.OperationalStatus != OperationalStatus.Up) continue;
                if (ni.NetworkInterfaceType is NetworkInterfaceType.Loopback or NetworkInterfaceType.Tunnel) continue;
                var nameLower = (ni.Name + " " + ni.Description).ToLowerInvariant();
                if (nameLower.Contains("vethernet") || nameLower.Contains("vmware") ||
                    nameLower.Contains("virtualbox") || nameLower.Contains("wsl") ||
                    nameLower.Contains("hyper-v") || nameLower.Contains("bluetooth") ||
                    nameLower.Contains("npcap") || nameLower.Contains("virtual"))
                {
                    continue;
                }

                bool isWifi = ni.NetworkInterfaceType == NetworkInterfaceType.Wireless80211;
                foreach (var ua in ni.GetIPProperties().UnicastAddresses)
                {
                    if (ua.Address.AddressFamily != AddressFamily.InterNetwork) continue;
                    var ip = ua.Address.ToString();
                    if (ip.StartsWith("127.") || ip.StartsWith("169.254.")) continue;
                    if (!seen.Add(ip)) continue;

                    bool isArtNet = ip.StartsWith("2.");
                    int priority = isWifi
                        ? (!isArtNet ? 0 : 1)
                        : (ip.StartsWith("192.168.") || ip.StartsWith("172.") ? 2
                            : (ip.StartsWith("10.") ? 3
                                : (isArtNet ? 4 : 5)));
                    string kind = isWifi ? "Wi-Fi" : (isArtNet ? "Art-Net" : "LAN");
                    list.Add(new LanAdapter(ni.Name, ip, kind, isArtNet, priority));
                }
            }
        }
        catch { }

        return list
            .OrderBy(a => a.Priority)
            .ThenBy(a => a.Name, StringComparer.OrdinalIgnoreCase)
            .ThenBy(a => a.Ip, StringComparer.Ordinal)
            .ToList();
    }
}
