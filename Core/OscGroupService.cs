using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text;

namespace GridStudioWin;

/// <summary>
/// Sends head-selection and group-record batches to MagicQ via OSC (/rpc or custom command)
/// or raw CREP UDP (port 6553), with configurable delays, slot protection, dry-run, and live logging.
/// </summary>
public sealed class OscGroupService : IDisposable
{
    private readonly object _logGate = new();
    private readonly List<OscLogEntry> _logs = [];
    private long _seq;
    private readonly UdpClient _udp = new();
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(3) };
    private CancellationTokenSource? _batchCts;
    private bool _running;

    public bool IsRunning
    {
        get { lock (_logGate) return _running; }
    }

    public List<OscLogEntry> GetLogs(long sinceSeq = 0)
    {
        lock (_logGate)
        {
            return _logs.Where(l => l.Seq > sinceSeq).ToList();
        }
    }

    public void ClearLogs()
    {
        lock (_logGate) _logs.Clear();
    }

    public void Stop()
    {
        try { _batchCts?.Cancel(); } catch { }
    }

    public (string EffectiveHost, bool ListenerFound) ResolveTargetHost(string configuredHost, int port)
    {
        if (!string.IsNullOrWhiteSpace(configuredHost) &&
            !configuredHost.Equals("auto", StringComparison.OrdinalIgnoreCase))
        {
            return (configuredHost.Trim(), false);
        }

        try
        {
            var listeners = IPGlobalProperties.GetIPGlobalProperties().GetActiveUdpListeners();
            bool anyOrLoopback = false;
            foreach (var ep in listeners)
            {
                if (ep.AddressFamily != AddressFamily.InterNetwork || ep.Port != port) continue;
                if (IPAddress.IsLoopback(ep.Address) || ep.Address.Equals(IPAddress.Any))
                {
                    anyOrLoopback = true;
                    continue;
                }
                return (ep.Address.ToString(), true);
            }
            if (anyOrLoopback) return ("127.0.0.1", true);
        }
        catch { }

        return ("127.0.0.1", false);
    }

    public async Task<(bool Ok, string Summary)> SelectHeadsAsync(OscSelectRequest req)
    {
        var tokens = ResolveTokens(req.HeadTokens, req.HeadNos);
        if (tokens.Count == 0)
            return (false, "Нет голов для выделения.");

        CancellationToken ct;
        lock (_logGate)
        {
            if (_running) return (false, "Отправка уже выполняется.");
            _running = true;
            _batchCts?.Dispose();
            _batchCts = new CancellationTokenSource();
            ct = _batchCts.Token;
        }

        var cfg = req.Config;
        bool useCrep = cfg.Transport.Equals("crep_udp", StringComparison.OrdinalIgnoreCase);
        int port = useCrep ? cfg.CrepPort : cfg.OscPort;
        var (host, _) = ResolveTargetHost(cfg.Host, port);
        var target = $"{host}:{port}";
        int cmdDelay = Math.Clamp(cfg.CmdDelayMs, 0, 5000);
        var label = string.IsNullOrWhiteSpace(req.Label) ? "выборка" : req.Label.Trim();

        try
        {
            IPAddress ip = IPAddress.TryParse(host, out var parsed)
                ? parsed
                : Dns.GetHostAddresses(host).First(a => a.AddressFamily == AddressFamily.InterNetwork);
            var endPoint = new IPEndPoint(ip, port);

            await SelectTokensAsync(
                cfg, tokens, "1", label, req.MagicQUrl,
                useCrep, endPoint, target, cmdDelay, false, ct);

            var msg = $"Выделено в MagicQ: {tokens.Count} поз. ({label}) → нажми REC в MagicQ";
            AddLog("ok", cfg.Transport, target, msg);
            return (true, msg);
        }
        catch (OperationCanceledException)
        {
            AddLog("warn", cfg.Transport, target, "Выделение остановлено пользователем.");
            return (false, "Выделение остановлено пользователем.");
        }
        catch (Exception ex)
        {
            AddLog("error", cfg.Transport, target, $"Ошибка выделения: {ex.Message}");
            return (false, $"Ошибка выделения: {ex.Message}");
        }
        finally
        {
            lock (_logGate) _running = false;
        }
    }

    private IPEndPoint ResolveEndPoint(OscConfig cfg, int port)
    {
        var (host, _) = ResolveTargetHost(cfg.Host, port);
        IPAddress ip = IPAddress.TryParse(host, out var parsed)
            ? parsed
            : Dns.GetHostAddresses(host).First(a => a.AddressFamily == AddressFamily.InterNetwork);
        return new IPEndPoint(ip, port);
    }

    public async Task<(bool Ok, string Summary)> SelectMagicQGroupAsync(OscConfig cfg, int groupNo, string label)
    {
        if (groupNo <= 0)
            return (false, "Некорректный номер группы.");

        bool useCrep = cfg.Transport.Equals("crep_udp", StringComparison.OrdinalIgnoreCase);
        int port = useCrep ? cfg.CrepPort : cfg.OscPort;
        var endPoint = ResolveEndPoint(cfg, port);
        var target = endPoint.ToString();
        int delay = Math.Clamp(cfg.CmdDelayMs, 10, 1000);
        var safeLabel = string.IsNullOrWhiteSpace(label) ? $"G{groupNo}" : label.Trim();

        try
        {
            await DispatchCommandAsync(cfg.ClearCommand, useCrep, endPoint, target, cfg.Transport, false, CancellationToken.None);
            await Task.Delay(delay);
            await DispatchCommandAsync($"04,{groupNo}H", useCrep, endPoint, target, cfg.Transport, false, CancellationToken.None);
            var msg = $"Выделена группа G{groupNo} ({safeLabel}) в MagicQ";
            AddLog("ok", cfg.Transport, target, msg);
            return (true, msg);
        }
        catch (Exception ex)
        {
            AddLog("error", cfg.Transport, target, $"Ошибка выбора группы G{groupNo}: {ex.Message}");
            return (false, $"Ошибка выбора группы G{groupNo}: {ex.Message}");
        }
    }

    public async Task<(bool Ok, string Summary)> SelectMagicQGroupsAsync(
        OscConfig cfg, List<int> groupNos, string label, string? magicQUrl = null)
    {
        var ids = groupNos.Where(g => g > 0).Distinct().ToList();
        if (ids.Count == 0)
            return (false, "Нет групп для выделения.");

        bool useCrep = cfg.Transport.Equals("crep_udp", StringComparison.OrdinalIgnoreCase);
        int port = useCrep ? cfg.CrepPort : cfg.OscPort;
        var endPoint = ResolveEndPoint(cfg, port);
        var target = endPoint.ToString();
        int delay = Math.Clamp(cfg.CmdDelayMs, 10, 1000);
        var safeLabel = string.IsNullOrWhiteSpace(label) ? $"{ids.Count} гр." : label.Trim();

        try
        {
            await DispatchCommandAsync(cfg.ClearCommand, useCrep, endPoint, target, cfg.Transport, false, CancellationToken.None);
            await Task.Delay(delay);

            if (ids.Count == 1)
            {
                await DispatchCommandAsync($"04,{ids[0]}H", useCrep, endPoint, target, cfg.Transport, false, CancellationToken.None);
            }
            else
            {
                // "04,<g>H" replaces the selection, so several groups go in one keypad line: GP31+23+34.
                var expr = $"GP{string.Join("+", ids)}";
                if (expr.Length > MaxRemoteExpr)
                    return (false, $"Слишком много групп за один раз ({ids.Count}). Пульт принимает строку до {MaxRemoteExpr} знаков.");
                await RemoteSelectAsync(RemoteBaseUrl(magicQUrl, endPoint), expr, false, CancellationToken.None);
            }

            var msg = $"Within Groups: {string.Join(" + ", ids.Select(id => $"G{id}"))} ({safeLabel})";
            AddLog("ok", cfg.Transport, target, msg);
            return (true, msg);
        }
        catch (Exception ex)
        {
            AddLog("error", cfg.Transport, target, $"Ошибка Within Groups: {ex.Message}");
            return (false, $"Ошибка Within Groups: {ex.Message}");
        }
    }

    public async Task<(bool Ok, string Summary)> SendConsoleActionAsync(
        OscConfig cfg,
        string action,
        List<int>? headNos = null,
        string? label = null,
        List<string>? headTokens = null,
        string? magicQUrl = null)
    {
        bool useCrep = cfg.Transport.Equals("crep_udp", StringComparison.OrdinalIgnoreCase);
        int cmdPort = useCrep ? cfg.CrepPort : cfg.OscPort;
        var cmdEp = ResolveEndPoint(cfg, cmdPort);
        var oscEp = ResolveEndPoint(cfg, cfg.OscPort);
        var cmdTarget = cmdEp.ToString();
        var oscTarget = oscEp.ToString();
        int cmdDelay = Math.Clamp(cfg.CmdDelayMs, 5, 1000);

        try
        {
            switch (action.ToLowerInvariant())
            {
                case "record_group":
                {
                    var tokens = ResolveTokens(headTokens, headNos);
                    int count = tokens.Count;
                    if (count > 0)
                    {
                        await SelectTokensAsync(
                            cfg, tokens, "1", label ?? "group", magicQUrl,
                            useCrep, cmdEp, cmdTarget, cmdDelay, false, CancellationToken.None);
                    }

                    await DispatchCommandAsync("/GRP", false, oscEp, oscTarget, "osc", false, CancellationToken.None);
                    await Task.Delay(180);
                    await DispatchCommandAsync("/REC", false, oscEp, oscTarget, "osc", false, CancellationToken.None);
                    var msg = count > 0
                        ? $"Выбрано {count} гол. → MagicQ: открыто GROUP + включён REC (жми слот в палетте)"
                        : "MagicQ: открыто GROUP + включён REC (жми слот в палетте)";
                    AddLog("ok", "osc", oscTarget, msg);
                    return (true, msg);
                }

                case "locate":
                    await DispatchCommandAsync("/LOC", false, oscEp, oscTarget, "osc", false, CancellationToken.None);
                    AddLog("ok", "osc", oscTarget, "Отправлено /LOC (Locate)");
                    return (true, "Отправлено /LOC (Locate)");

                case "highlight":
                    await DispatchCommandAsync("/HGH", false, oscEp, oscTarget, "osc", false, CancellationToken.None);
                    AddLog("ok", "osc", oscTarget, "Отправлено /HGH (Highlight)");
                    return (true, "Отправлено /HGH (Highlight)");

                case "deselect":
                    await DispatchCommandAsync(cfg.ClearCommand, useCrep, cmdEp, cmdTarget, cfg.Transport, false, CancellationToken.None);
                    return (true, "Выделение снято");

                case "clear":
                    await DispatchCommandAsync(cfg.ClearCommand, useCrep, cmdEp, cmdTarget, cfg.Transport, false, CancellationToken.None);
                    await Task.Delay(40);
                    await DispatchCommandAsync("/CLR", false, oscEp, oscTarget, "osc", false, CancellationToken.None);
                    AddLog("ok", "osc", oscTarget, "Сброшено выделение и программатор (03H + /CLR)");
                    return (true, "Сброшено выделение и программатор (03H + /CLR)");

                case "update":
                    await DispatchCommandAsync("/UPD", false, oscEp, oscTarget, "osc", false, CancellationToken.None);
                    AddLog("ok", "osc", oscTarget, "Отправлено /UPD (Update в активные палитры/cue)");
                    return (true, "Отправлено /UPD (Update)");

                case "record_palette":
                {
                    var winCmd = (label ?? "").Trim().ToLowerInvariant() switch
                    {
                        "intensity" or "int" => "/INT",
                        "position" or "pos" => "/POS",
                        "colour" or "col" or "color" => "/COL",
                        "beam" => "/BEAM",
                        _ => "/GRP"
                    };
                    await DispatchCommandAsync(winCmd, false, oscEp, oscTarget, "osc", false, CancellationToken.None);
                    await Task.Delay(180);
                    await DispatchCommandAsync("/REC", false, oscEp, oscTarget, "osc", false, CancellationToken.None);
                    var msg = $"MagicQ: открыто {winCmd} + включён REC (жми нужный слот для записи/перезаписи)";
                    AddLog("ok", "osc", oscTarget, msg);
                    return (true, msg);
                }

                case "group_window":
                    await DispatchCommandAsync("/GRP", false, oscEp, oscTarget, "osc", false, CancellationToken.None);
                    AddLog("ok", "osc", oscTarget, "Открыто окно Group (/GRP)");
                    return (true, "Открыто окно Group (/GRP)");

                case "int_window":
                    await DispatchCommandAsync("/INT", false, oscEp, oscTarget, "osc", false, CancellationToken.None);
                    AddLog("ok", "osc", oscTarget, "Открыто окно Intensity (/INT)");
                    return (true, "Открыто окно Intensity (/INT)");

                case "pos_window":
                    await DispatchCommandAsync("/POS", false, oscEp, oscTarget, "osc", false, CancellationToken.None);
                    AddLog("ok", "osc", oscTarget, "Открыто окно Position (/POS)");
                    return (true, "Открыто окно Position (/POS)");

                case "col_window":
                    await DispatchCommandAsync("/COL", false, oscEp, oscTarget, "osc", false, CancellationToken.None);
                    AddLog("ok", "osc", oscTarget, "Открыто окно Colour (/COL)");
                    return (true, "Открыто окно Colour (/COL)");

                case "beam_window":
                    await DispatchCommandAsync("/BEAM", false, oscEp, oscTarget, "osc", false, CancellationToken.None);
                    AddLog("ok", "osc", oscTarget, "Открыто окно Beam (/BEAM)");
                    return (true, "Открыто окно Beam (/BEAM)");

                default:
                    return (false, $"Неизвестное действие пульта: {action}");
            }
        }
        catch (Exception ex)
        {
            AddLog("error", "osc", oscTarget, $"Ошибка команды пульта: {ex.Message}");
            return (false, $"Ошибка команды пульта: {ex.Message}");
        }
    }

    public async Task<(bool Ok, string Summary)> IncludePaletteAsync(
        OscConfig cfg,
        string kind,
        int paletteId,
        string name)
    {
        if (paletteId <= 0) return (false, "Некорректный ID палитры.");
        var normKind = (kind ?? "").Trim().ToLowerInvariant();
        string? code = normKind switch
        {
            "position" or "pos" => "10",
            "colour" or "col" or "color" => "11",
            "beam" => "12",
            _ => null
        };
        if (code == null)
        {
            return (false, "Include по ID через CREP поддерживается для Position (10), Colour (11) и Beam (12).");
        }

        bool useCrep = cfg.Transport.Equals("crep_udp", StringComparison.OrdinalIgnoreCase);
        int port = useCrep ? cfg.CrepPort : cfg.OscPort;
        var ep = ResolveEndPoint(cfg, port);
        var target = ep.ToString();
        try
        {
            await DispatchCommandAsync($"{code},{paletteId}H", useCrep, ep, target, cfg.Transport, false, CancellationToken.None);
            var prefix = normKind.StartsWith("p") ? "P" : normKind.StartsWith("c") ? "C" : "B";
            var msg = $"Include палитры {prefix}{paletteId} ({name}) в программатор MagicQ";
            AddLog("ok", cfg.Transport, target, msg);
            return (true, msg);
        }
        catch (Exception ex)
        {
            AddLog("error", cfg.Transport, target, $"Ошибка палитры: {ex.Message}");
            return (false, $"Ошибка палитры: {ex.Message}");
        }
    }

    public async Task<(bool Ok, string Summary)> SetDimmerAsync(OscConfig cfg, int pct)
    {
        int clamped = Math.Clamp(pct, 0, 100);
        bool useCrep = cfg.Transport.Equals("crep_udp", StringComparison.OrdinalIgnoreCase);
        int port = useCrep ? cfg.CrepPort : cfg.OscPort;
        var ep = ResolveEndPoint(cfg, port);
        var target = ep.ToString();
        try
        {
            await DispatchCommandAsync($"05,{clamped}H", useCrep, ep, target, cfg.Transport, false, CancellationToken.None);
            var msg = $"Dimmer {clamped}% (05,{clamped}H) отправлен в MagicQ";
            AddLog("ok", cfg.Transport, target, msg);
            return (true, msg);
        }
        catch (Exception ex)
        {
            AddLog("error", cfg.Transport, target, $"Ошибка диммера: {ex.Message}");
            return (false, $"Ошибка диммера: {ex.Message}");
        }
    }

    public async Task<(bool Ok, string Summary)> SendSubgroupsAsync(OscBatchRequest req)
    {
        var enabled = req.Subgroups.Where(s => s.Enabled).ToList();
        if (enabled.Count == 0)
            return (false, "Нет активных подгрупп для отправки.");

        var occupiedMap = req.OccupiedGroups.ToDictionary(g => g.Id, g => g);
        foreach (var sg in enabled)
        {
            if (sg.GroupNo <= 0 || sg.GroupNo > 5000)
                return (false, $"Некорректный Group No ({sg.GroupNo}) у подгруппы '{sg.Name}'.");
            if (sg.HeadNos.Count == 0)
                return (false, $"Подгруппа '{sg.Name}' пустая (0 голов).");
            if (sg.HeadNos.Any(h => h <= 0))
                return (false, $"В подгруппе '{sg.Name}' есть некорректный Head No <= 0.");
            if (sg.GroupNo < req.Config.ProtectedMin || sg.GroupNo > req.Config.ProtectedMax)
            {
                return (false,
                    $"Group No {sg.GroupNo} ('{sg.Name}') выходит за разрешённый диапазон слотов {req.Config.ProtectedMin}..{req.Config.ProtectedMax}.");
            }
            if (!req.Config.AllowOverwriteOccupied && occupiedMap.TryGetValue(sg.GroupNo, out var occ))
            {
                return (false,
                    $"Слот G{sg.GroupNo} уже занят в шоу ('{occ.Name}', {occ.Count} гол.). Включи разрешение перезаписи или выбери другой Group No.");
            }
        }

        CancellationToken ct;
        lock (_logGate)
        {
            if (_running) return (false, "Отправка уже выполняется.");
            _running = true;
            _batchCts?.Dispose();
            _batchCts = new CancellationTokenSource();
            ct = _batchCts.Token;
        }

        var cfg = req.Config;
        bool useCrep = cfg.Transport.Equals("crep_udp", StringComparison.OrdinalIgnoreCase);
        int port = useCrep ? cfg.CrepPort : cfg.OscPort;
        var (host, _) = ResolveTargetHost(cfg.Host, port);
        var target = $"{host}:{port}";
        int cmdDelay = Math.Clamp(cfg.CmdDelayMs, 0, 5000);
        int groupDelay = Math.Clamp(cfg.GroupDelayMs, 0, 10000);

        AddLog("info", cfg.Transport, target,
            $"{(req.DryRun ? "[DRY-RUN] " : "")}Старт пачки: подгрупп={enabled.Count}, cmdDelay={cmdDelay}ms, groupDelay={groupDelay}ms");

        try
        {
            IPAddress ip = IPAddress.TryParse(host, out var parsed)
                ? parsed
                : Dns.GetHostAddresses(host).First(a => a.AddressFamily == AddressFamily.InterNetwork);
            var endPoint = new IPEndPoint(ip, port);

            foreach (var sg in enabled)
            {
                ct.ThrowIfCancellationRequested();
                var tokens = ResolveTokens(sg.HeadTokens, sg.HeadNos);
                AddLog("info", cfg.Transport, target, $"=== Подгруппа '{sg.Name}' → G{sg.GroupNo} ({tokens.Count} поз.) ===");

                // 1+2. Clear & select heads/elements in exact subgroup order
                await SelectTokensAsync(
                    cfg, tokens, sg.GroupNo.ToString(), sg.Name, req.MagicQUrl,
                    useCrep, endPoint, target, cmdDelay, req.DryRun, ct);

                // 3. Record group command
                var recCmd = cfg.RecordGroupTemplate
                    .Replace("{group}", sg.GroupNo.ToString())
                    .Replace("{name}", sg.Name);
                if (!string.IsNullOrWhiteSpace(recCmd))
                {
                    await DispatchCommandAsync(recCmd, useCrep, endPoint, target, cfg.Transport, req.DryRun, ct);
                }
                if (groupDelay > 0) await Task.Delay(groupDelay, ct);
            }

            var okMsg = $"Готово: обработано подгрупп: {enabled.Count} ({(req.DryRun ? "dry-run" : target)}).";
            AddLog("ok", cfg.Transport, target, okMsg);
            return (true, okMsg);
        }
        catch (OperationCanceledException)
        {
            AddLog("warn", cfg.Transport, target, "Отправка остановлена пользователем.");
            return (false, "Отправка остановлена пользователем.");
        }
        catch (Exception ex)
        {
            AddLog("error", cfg.Transport, target, $"Ошибка отправки: {ex.Message}");
            return (false, $"Ошибка отправки: {ex.Message}");
        }
        finally
        {
            lock (_logGate) _running = false;
        }
    }

    private static List<string> ResolveTokens(List<string>? headTokens, List<int>? headNos)
    {
        var tokens = new List<string>();
        if (headTokens is { Count: > 0 })
        {
            foreach (var raw in headTokens)
            {
                var t = raw?.Trim();
                if (string.IsNullOrEmpty(t)) continue;
                var dot = t.IndexOf('.');
                if (dot > 0 &&
                    int.TryParse(t[..dot], out var h) && h > 0 &&
                    int.TryParse(t[(dot + 1)..], out var el) && el > 0)
                {
                    tokens.Add($"{h}.{el}");
                }
                else if (int.TryParse(t, out var hOnly) && hOnly > 0)
                {
                    tokens.Add(hOnly.ToString());
                }
            }
        }
        if (tokens.Count == 0 && headNos is { Count: > 0 })
        {
            foreach (var h in headNos)
            {
                if (h > 0) tokens.Add(h.ToString());
            }
        }
        return tokens;
    }

    private static string BaseHeadOf(string token)
    {
        var dot = token.IndexOf('.');
        return dot > 0 ? token[..dot] : token;
    }

    private async Task SelectBaseHeadsViaOscAsync(
        OscConfig cfg,
        List<string> heads,
        string groupNo,
        string label,
        bool useCrep,
        IPEndPoint endPoint,
        string target,
        int cmdDelay,
        bool dryRun,
        CancellationToken ct)
    {
        await DispatchCommandAsync(cfg.ClearCommand, useCrep, endPoint, target, cfg.Transport, dryRun, ct);
        if (cmdDelay > 0) await Task.Delay(cmdDelay, ct);
        foreach (var head in heads)
        {
            ct.ThrowIfCancellationRequested();
            var selCmd = cfg.SelectHeadTemplate
                .Replace("{head}", head)
                .Replace("{group}", groupNo)
                .Replace("{name}", label);
            await DispatchCommandAsync(selCmd, useCrep, endPoint, target, cfg.Transport, dryRun, ct);
            if (cmdDelay > 0) await Task.Delay(cmdDelay, ct);
        }
    }

    private async Task SelectTokensAsync(
        OscConfig cfg,
        List<string> tokens,
        string groupNo,
        string label,
        string? magicQUrl,
        bool useCrep,
        IPEndPoint endPoint,
        string target,
        int cmdDelay,
        bool dryRun,
        CancellationToken ct)
    {
        if (tokens.Count == 0) return;

        bool hasElements = tokens.Any(t => t.Contains('.'));
        if (!hasElements)
        {
            await SelectBaseHeadsViaOscAsync(cfg, tokens, groupNo, label, useCrep, endPoint, target, cmdDelay, dryRun, ct);
            return;
        }

        // Checked before anything is sent: a wrong selection on the console is worse than none.
        var plan = PlanElementSelection(tokens)
            ?? throw new InvalidOperationException(
                "У приборов выбраны разные секции. MagicQ удалённо берёт только одинаковые у всех.");
        var baseUrl = RemoteBaseUrl(magicQUrl, endPoint);
        await SelectBaseHeadsViaOscAsync(cfg, plan.Heads, groupNo, label, useCrep, endPoint, target, cmdDelay, dryRun, ct);
        await Task.Delay(Math.Max(cmdDelay, 40), ct);
        try
        {
            await RemoteSelectAsync(baseUrl, plan.MaskExpr, dryRun, ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            throw new InvalidOperationException(
                $"Секции не выбраны, приборы выделены целиком: веб-страница пульта не ответила ({ex.Message}).", ex);
        }
        if (cmdDelay > 0) await Task.Delay(cmdDelay, ct);
    }

    // The web remote cuts longer lines off.
    private const int MaxRemoteExpr = 150;

    public sealed record ElementPlan(List<string> Heads, string MaskExpr);

    /// <summary>
    /// Sections are one mask for the whole selection: pick the heads in order, then add the last one again together with
    /// the mask, "+102.3>5@@". Only this form was seen to work on a console: without "@@" the mask is ignored, and
    /// without "+" it does not reach the first head. Heads without sections are not affected by the mask.
    /// Null when heads need different sections or the line would be too long.
    /// </summary>
    public static ElementPlan? PlanElementSelection(IReadOnlyList<string> tokens)
    {
        var heads = new List<string>();
        var elements = new Dictionary<string, SortedSet<int>>();
        foreach (var t in tokens)
        {
            var head = BaseHeadOf(t);
            if (!heads.Contains(head)) heads.Add(head);
            if (head.Length == t.Length) continue;
            if (!int.TryParse(t[(head.Length + 1)..], out var el) || el <= 0) return null;
            if (!elements.TryGetValue(head, out var set)) elements[head] = set = [];
            set.Add(el);
        }
        if (elements.Count == 0) return null;
        var mask = elements.Values.First();
        if (elements.Values.Any(s => !s.SetEquals(mask))) return null;

        var runs = new List<string>();
        int from = 0, to = 0;
        foreach (var el in mask.Append(int.MaxValue))
        {
            if (from > 0 && el == to + 1) { to = el; continue; }
            if (from > 0) runs.Add(from == to ? $"{from}" : $"{from}>{to}");
            from = to = el;
        }
        var expr = $"+{heads[^1]}." + string.Join($"+{heads[^1]}.", runs) + "@@";
        return expr.Length > MaxRemoteExpr ? null : new ElementPlan(heads, expr);
    }

    private static string RemoteBaseUrl(string? magicQUrl, IPEndPoint endPoint) =>
        string.IsNullOrWhiteSpace(magicQUrl)
            ? $"http://{endPoint.Address}:8080"
            : MagicQPatchService.NormalizeBaseUrl(magicQUrl);

    private Task RemoteSelectAsync(string baseUrl, string expr, bool dryRun, CancellationToken ct) =>
        RemoteGetAsync(baseUrl, $"ans={Uri.EscapeDataString(expr)}", expr, dryRun, ct);

    private async Task RemoteGetAsync(string baseUrl, string query, string display, bool dryRun, CancellationToken ct)
    {
        if (!dryRun)
        {
            using var resp = await MagicQPatchService.OneAtATimeAsync(
                () => _http.GetAsync($"{baseUrl}/remote.html?{query}", ct), ct);
            resp.EnsureSuccessStatusCode();
        }
        AddLog("cmd", "http", baseUrl, $"{(dryRun ? "[DRY] " : "")}Web remote {display}");
    }

    /// <summary>Asks the console to take gridXXXX.csv from its show folder right away (CREP 93).</summary>
    public async Task<(bool Ok, string Summary)> LoadGridAsync(OscConfig cfg, int gridId, int cellCount)
    {
        bool useCrep = cfg.Transport.Equals("crep_udp", StringComparison.OrdinalIgnoreCase);
        var ep = ResolveEndPoint(cfg, useCrep ? cfg.CrepPort : cfg.OscPort);
        var target = ep.ToString();
        try
        {
            await DispatchCommandAsync($"93,{gridId}H", useCrep, ep, target, cfg.Transport, false, CancellationToken.None);
            var where = gridId > 100 ? $"группу G{gridId - 100}" : $"сетку {gridId}";
            var msg = $"Отправлено в {where}: {cellCount} поз.";
            AddLog("ok", cfg.Transport, target, msg);
            return (true, msg);
        }
        catch (Exception ex)
        {
            AddLog("error", cfg.Transport, target, $"Сетка не отправлена: {ex.Message}");
            return (false, $"Сетка не отправлена: {ex.Message}");
        }
    }

    private async Task DispatchCommandAsync(
        string cmd,
        bool useCrep,
        IPEndPoint endPoint,
        string target,
        string transport,
        bool dryRun,
        CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(cmd)) return;

        byte[] bytes;
        string display;
        if (useCrep)
        {
            var raw = cmd.StartsWith("/rpc/", StringComparison.OrdinalIgnoreCase)
                ? cmd[5..]
                : cmd.TrimStart('/');
            bytes = Encoding.ASCII.GetBytes(raw);
            display = $"CREP '{raw}'";
        }
        else
        {
            var addr = cmd.StartsWith('/') ? cmd : $"/rpc/{cmd}";
            string? strArg = null;
            var space = addr.IndexOf(' ');
            if (addr.StartsWith("/rpc ", StringComparison.OrdinalIgnoreCase) && space > 0)
            {
                strArg = addr[(space + 1)..];
                addr = "/rpc";
            }
            bytes = EncodeOsc(addr, strArg);
            display = strArg == null ? $"OSC {addr}" : $"OSC {addr} \"{strArg}\"";
        }

        if (!dryRun)
        {
            ShowWatch.Commanded();
            await _udp.SendAsync(bytes, bytes.Length, endPoint);
        }
        ct.ThrowIfCancellationRequested();
        AddLog("cmd", transport, target, dryRun ? $"[DRY] {display}" : display);
    }

    public static byte[] EncodeOsc(string address, string? stringArg = null)
    {
        using var ms = new MemoryStream();
        WritePadded(ms, address);
        if (stringArg != null)
        {
            WritePadded(ms, ",s");
            WritePadded(ms, stringArg);
        }
        else
        {
            WritePadded(ms, ",");
        }
        return ms.ToArray();
    }

    private static void WritePadded(Stream ms, string s)
    {
        var bytes = Encoding.UTF8.GetBytes(s);
        ms.Write(bytes);
        ms.WriteByte(0);
        while (ms.Length % 4 != 0) ms.WriteByte(0);
    }

    private void AddLog(string level, string transport, string target, string message)
    {
        lock (_logGate)
        {
            _seq++;
            _logs.Add(new OscLogEntry
            {
                Seq = _seq,
                Timestamp = DateTime.Now.ToString("HH:mm:ss.fff"),
                Level = level,
                Transport = transport,
                Target = target,
                Message = message
            });
            if (_logs.Count > 500)
                _logs.RemoveRange(0, _logs.Count - 500);
        }
    }

    public void Dispose()
    {
        Stop();
        _batchCts?.Dispose();
        _udp.Dispose();
        _http.Dispose();
    }
}
