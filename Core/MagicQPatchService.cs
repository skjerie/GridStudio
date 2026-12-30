using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Text.RegularExpressions;

namespace GridStudioWin;

/// <summary>
/// Reads the patch, groups, palettes, plan and levels from the MagicQ web pages (:8080).
/// Show files are never opened: everything about the show comes from the running console.
/// </summary>
public static partial class MagicQPatchService
{
    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(5) };

    [GeneratedRegex(@"<TD>\s*Show\s*</TD>\s*<TD>([^<]*)<", RegexOptions.IgnoreCase)]
    private static partial Regex ShowNameRegex();
    [GeneratedRegex(@"^generic vdim\s+(\d+)\s*ele", RegexOptions.IgnoreCase)]
    private static partial Regex VirtualDimmerRegex();

    [GeneratedRegex(@"^\d+-\d+$")]
    private static partial Regex DmxRegex();

    [GeneratedRegex(@"<TD>\s*G(\d+)(?:\s+([^<]*))?", RegexOptions.IgnoreCase)]
    private static partial Regex HtmlGroupCellRegex();

    [GeneratedRegex(@"^(\d+)(?:\+?v)?(?:\.(\d+))?(?:\s+(.+?))?\s+(\d+)%?$")]
    private static partial Regex PlanCellRegex();

    // Plain plan cells such as "131", "131.3" or "101.7 Bar" - no trailing intensity.
    [GeneratedRegex(@"^(\d+)(?:\+?v)?(?:\.(\d+))?(?:\s+(.+))?$")]
    private static partial Regex PlanCellLooseRegex();

    // Patch "Hd no": "101" (plain) or "101+v" (head with its own virtual dimmer).
    // A bare "101v" row is the separate virtual-dimmer head and is not a fixture.
    [GeneratedRegex(@"^(\d+)(?:\+v)?$", RegexOptions.IgnoreCase)]
    private static partial Regex PatchHeadNoRegex();

    // The soft button of the view that is open right now is painted blue.
    [GeneratedRegex(@"<INPUT[^>]*name=""(\d+)""[^>]*style=""background-color:blue""", RegexOptions.IgnoreCase)]
    private static partial Regex ActiveViewRegex();

    /// <summary>Number of the view that is open on a MagicQ web page (0 when unknown).</summary>
    public static int ActiveViewOf(string html)
    {
        var m = ActiveViewRegex().Match(html);
        return m.Success && int.TryParse(m.Groups[1].Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out int n) ? n : 0;
    }

    /// <summary>The console's web server is small and shares a process with the show: one request at a time.</summary>
    private static readonly SemaphoreSlim WebGate = new(1, 1);

    internal static async Task<T> OneAtATimeAsync<T>(Func<Task<T>> request, CancellationToken ct)
    {
        await WebGate.WaitAsync(ct);
        try { return await request(); }
        finally { WebGate.Release(); }
    }

    private static Task<string> GetPageAsync(string url, CancellationToken ct) => OneAtATimeAsync(async () =>
    {
        try
        {
            return await ReadPageAsync(url, ct);
        }
        catch (HttpRequestException) when (!url.Contains('?'))
        {
            // A dropped connection. A page without a query only shows things, so asking again is safe.
            await Task.Delay(150, ct);
            return await ReadPageAsync(url, ct);
        }
    }, ct);

    private static async Task<string> ReadPageAsync(string url, CancellationToken ct)
    {
        using var resp = await Http.GetAsync(url, ct);
        if (!resp.IsSuccessStatusCode)
        {
            throw new InvalidOperationException(
                $"MagicQ {new Uri(url).AbsolutePath} вернул HTTP {(int)resp.StatusCode} ({resp.ReasonPhrase}).");
        }
        return await resp.Content.ReadAsStringAsync(ct);
    }

    public static bool TryParseHeadNo(string? text, out int headNo)
    {
        headNo = 0;
        var m = PatchHeadNoRegex().Match((text ?? "").Trim());
        return m.Success &&
               int.TryParse(m.Groups[1].Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out headNo) &&
               headNo > 0;
    }

    /// <summary>Parses one plan cell. Intensity is optional; element is 0 for a whole head.</summary>
    public static bool TryParsePlanCell(string cellText, out int headNo, out int elemNo, out string name, out int? pct)
    {
        headNo = 0; elemNo = 0; name = ""; pct = null;
        var text = (cellText ?? "").Trim();
        var m = PlanCellRegex().Match(text);
        bool strict = m.Success;
        if (!strict) m = PlanCellLooseRegex().Match(text);
        if (!m.Success) return false;
        if (!int.TryParse(m.Groups[1].Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out headNo) || headNo <= 0)
            return false;
        if (m.Groups[2].Success)
            int.TryParse(m.Groups[2].Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out elemNo);
        name = m.Groups[3].Success ? m.Groups[3].Value.Trim() : "";
        if (strict && int.TryParse(m.Groups[4].Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out int v))
            pct = Math.Clamp(v, 0, 100);
        return true;
    }

    public static string NormalizeBaseUrl(string? baseUrl)
    {
        var url = string.IsNullOrWhiteSpace(baseUrl) ? "http://127.0.0.1:8080" : baseUrl.Trim().TrimEnd('/');
        if (!url.StartsWith("http://", StringComparison.OrdinalIgnoreCase) &&
            !url.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
        {
            url = "http://" + url;
        }
        return url;
    }

    /// <param name="passive">
    /// Background refresh: only look. Returns null when the Patch window shows another view,
    /// because switching it back would move the console under the operator's hands.
    /// </param>
    public static async Task<List<PatchHead>?> FetchLivePatchAsync(
        string baseUrl,
        bool passive = false,
        CancellationToken ct = default)
    {
        baseUrl = NormalizeBaseUrl(baseUrl);

        string html;
        try
        {
            // "?2=Heads" presses a soft button on the console, so look first and press only when needed.
            html = await GetPageAsync($"{baseUrl}/patch.html", ct);
            bool headsOpen = ActiveViewOf(html) == 2;
            if (!headsOpen && passive) return null;
            if (!headsOpen)
                html = await GetPageAsync($"{baseUrl}/patch.html?2=Heads", ct);
        }
        catch (HttpRequestException ex)
        {
            throw new InvalidOperationException(
                $"Не удалось подключиться к MagicQ Web UI ({baseUrl}): {ex.Message}. Проверь, запущен ли MagicQ и включён ли Web Server (:8080).",
                ex);
        }
        catch (TaskCanceledException ex) when (!ct.IsCancellationRequested)
        {
            throw new InvalidOperationException(
                $"Таймаут подключения к MagicQ Web UI ({baseUrl}).",
                ex);
        }

        var heads = ParsePatchHtml(html);

        if (heads.Count == 0)
        {
            throw new InvalidOperationException(
                "MagicQ Web UI ответил, но таблица Patch → Heads пуста (нет запатченных приборов или активен Demo-режим без крыла).");
        }

        MarkDuplicates(heads);
        ShowWatch.SawPatch(baseUrl, heads);
        return heads;
    }

    /// <summary>
    /// Heads of the Patch window. Next to a fixture with separate elements and no dimmer of its own MagicQ lists a virtual one,
    /// "generic vdim 18ele" with the same head number: that is where the number of elements comes from.
    /// </summary>
    public static List<PatchHead> ParsePatchHtml(string html)
    {
        var heads = new List<PatchHead>();
        var virtualElements = new Dictionary<int, int>();
        int elementColumn = -1;
        foreach (var row in Regex.Split(html, "<TR>", RegexOptions.IgnoreCase).Skip(1))
        {
            if (row.StartsWith("<TH", StringComparison.OrdinalIgnoreCase))
            {
                elementColumn = CellsOf(row, "<TH>").FindIndex(t => t.Equals("Ind ele", StringComparison.OrdinalIgnoreCase));
                continue;
            }
            var cols = CellsOf(row, "<TD>");
            if (cols.Count < 5) continue;
            bool separate = elementColumn >= 0 && elementColumn < cols.Count &&
                            cols[elementColumn].Equals("Ind", StringComparison.OrdinalIgnoreCase);
            var vdim = VirtualDimmerRegex().Match(cols[0]);
            if (vdim.Success)
            {
                if (separate && int.TryParse(cols[2].TrimEnd('v', 'V'), out int owner))
                    virtualElements[owner] = int.Parse(vdim.Groups[1].Value, CultureInfo.InvariantCulture);
                continue;
            }
            if (!DmxRegex().IsMatch(cols[1]) || !TryParseHeadNo(cols[2], out int headNo)) continue;
            var name = string.IsNullOrWhiteSpace(cols[4]) ? cols[0] : cols[4];
            heads.Add(new PatchHead
            {
                HeadNo = headNo,
                Dmx = cols[1],
                Name = name,
                Type = cols[0],
                Role = ClassifyRole(cols[0], name),
                MultiElement = separate
            });
        }
        foreach (var h in heads)
            if (virtualElements.TryGetValue(h.HeadNo, out int n)) h.ElementCount = Math.Clamp(n, 1, 512);
        return heads;
    }

    private static List<string> CellsOf(string row, string tag) =>
        Regex.Split(row, tag, RegexOptions.IgnoreCase).Skip(1)
            .Select(c => WebUtility.HtmlDecode(c.Split('<')[0]).Trim()).ToList();

    /// <summary>Name of the show open on the console, without folder and extension. Empty when its home page does not say. Ask <see cref="ShowWatch"/> instead: this page must be read rarely.</summary>
    public static async Task<string> FetchShowNameAsync(string baseUrl, CancellationToken ct = default) =>
        ParseShowName(await GetPageAsync($"{NormalizeBaseUrl(baseUrl)}/", ct));

    public static string ParseShowName(string html)
    {
        var m = ShowNameRegex().Match(html);
        if (!m.Success) return "";
        var file = WebUtility.HtmlDecode(m.Groups[1].Value).Trim().Split('/', '\\')[^1];
        return Regex.Replace(file, @"\.(shw|sbk|xhw)$", "", RegexOptions.IgnoreCase).Trim();
    }

    public static bool IsLocalUrl(string? baseUrl)
    {
        if (string.IsNullOrWhiteSpace(baseUrl))
            return true;

        var candidate = baseUrl.Trim();
        if (!candidate.StartsWith("http://", StringComparison.OrdinalIgnoreCase) &&
            !candidate.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
        {
            candidate = "http://" + candidate;
        }

        if (!Uri.TryCreate(candidate, UriKind.Absolute, out var uri))
            return false;

        return uri.IsLoopback ||
               string.Equals(uri.Host, "127.0.0.1", StringComparison.OrdinalIgnoreCase) ||
               string.Equals(uri.Host, "localhost", StringComparison.OrdinalIgnoreCase) ||
               string.Equals(uri.Host, "::1", StringComparison.OrdinalIgnoreCase);
    }

    public static async Task<(bool Ok, int LatencyMs, string Message)> ProbeConsoleHttpAsync(
        string baseUrl,
        CancellationToken ct = default)
    {
        baseUrl = NormalizeBaseUrl(baseUrl);
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(TimeSpan.FromMilliseconds(2500));
        var sw = System.Diagnostics.Stopwatch.StartNew();
        try
        {
            using var resp = await OneAtATimeAsync(() => Http.GetAsync($"{baseUrl}/group.html", cts.Token), cts.Token);
            sw.Stop();
            if (!resp.IsSuccessStatusCode)
            {
                return (false, (int)sw.ElapsedMilliseconds, $"HTTP {(int)resp.StatusCode} ({resp.ReasonPhrase})");
            }
            return (true, (int)sw.ElapsedMilliseconds, $"Web UI отвечает ({sw.ElapsedMilliseconds} мс)");
        }
        catch (TaskCanceledException) when (!ct.IsCancellationRequested)
        {
            return (false, (int)sw.ElapsedMilliseconds, "Таймаут (2.5 с) — проверь IP, кабель/Wi-Fi и Web Server (:8080) на пульте");
        }
        catch (Exception ex)
        {
            return (false, (int)sw.ElapsedMilliseconds, ex.Message);
        }
    }

    public static async Task<List<OccupiedGroup>> FetchLiveGroupsAsync(string baseUrl, CancellationToken ct = default)
    {
        baseUrl = NormalizeBaseUrl(baseUrl);
        try
        {
            var groups = ParseGroupsHtml(await GetPageAsync($"{baseUrl}/group.html", ct));
            ShowWatch.SawGroups(baseUrl, groups);
            return groups;
        }
        catch (Exception) when (!ct.IsCancellationRequested)
        {
            ShowWatch.Lost(baseUrl);
            throw;
        }
    }

    public static List<OccupiedGroup> ParseGroupsHtml(string html)
    {
        var byId = new SortedDictionary<int, OccupiedGroup>();
        int idx = html.IndexOf("GROUP WINDOW", StringComparison.OrdinalIgnoreCase);
        var tableHtml = idx >= 0 ? html[idx..] : html;

        foreach (Match m in HtmlGroupCellRegex().Matches(tableHtml))
        {
            if (!int.TryParse(m.Groups[1].Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out int gid) || gid <= 0)
                continue;

            var tail = WebUtility.HtmlDecode(m.Groups[2].Value).Trim();
            if (string.IsNullOrEmpty(tail))
                continue;

            string name = $"G{gid}";
            int count = 0;
            if (int.TryParse(tail, NumberStyles.Integer, CultureInfo.InvariantCulture, out int onlyCount))
            {
                count = onlyCount;
            }
            else
            {
                var lastSpace = tail.LastIndexOf(' ');
                if (lastSpace > 0 &&
                    int.TryParse(tail[(lastSpace + 1)..], NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsedCount))
                {
                    name = tail[..lastSpace].Trim();
                    count = parsedCount;
                }
                else
                {
                    name = tail;
                }
            }

            if (count == 0 && (name == "---" || string.IsNullOrWhiteSpace(name)))
                continue;

            byId[gid] = new OccupiedGroup
            {
                Id = gid,
                Name = string.IsNullOrWhiteSpace(name) || name == "---" ? $"G{gid}" : name,
                Count = count
            };
        }

        return byId.Values.ToList();
    }

    public static async Task<LivePlanResult> FetchLivePlanAsync(
        string baseUrl,
        IReadOnlyList<PatchHead>? patch = null,
        CancellationToken ct = default)
    {
        baseUrl = NormalizeBaseUrl(baseUrl);
        var html = await GetPageAsync($"{baseUrl}/outputs.html", ct);
        if (ActiveViewOf(html) != PlanView)
            html = await GetPageAsync($"{baseUrl}/outputs.html?5=Plan", ct);
        return ParsePlanHtml(html, patch);
    }

    public const int PlanView = 5;

    public static LivePlanResult ParsePlanHtml(string html, IReadOnlyList<PatchHead>? patch = null)
    {
        int start = html.IndexOf("OUTPUTS WINDOW", StringComparison.OrdinalIgnoreCase);
        var slice = start >= 0 ? html[start..] : html;
        int end = slice.IndexOf("</TABLE>", StringComparison.OrdinalIgnoreCase);
        if (end >= 0) slice = slice[..end];

        var byHead = (patch ?? [])
            .GroupBy(h => h.HeadNo)
            .ToDictionary(g => g.Key, g => g.First());

        var cells = new List<GridCell>();
        var seenTokens = new HashSet<string>(StringComparer.Ordinal);
        var intensities = new Dictionary<int, int>();
        var elementCounts = new Dictionary<int, int>();

        var rows = Regex.Split(slice, @"<TR>", RegexOptions.IgnoreCase);
        int maxCols = 0;
        int rowIdx = 0;

        foreach (var rawRow in rows)
        {
            if (rawRow.Contains("<TH", StringComparison.OrdinalIgnoreCase)) continue;
            if (!rawRow.Contains("<TD", StringComparison.OrdinalIgnoreCase)) continue;

            var cols = Regex.Split(rawRow, @"<TD>", RegexOptions.IgnoreCase);
            int colCount = cols.Length - 1;
            if (colCount <= 0) continue;

            rowIdx++;
            if (colCount > maxCols) maxCols = colCount;

            for (int c = 1; c < cols.Length; c++)
            {
                var cellText = WebUtility.HtmlDecode(cols[c]).Trim();
                if (string.IsNullOrEmpty(cellText)) continue;

                if (!TryParsePlanCell(cellText, out int headNo, out int elemNo, out var rawName, out int? parsedPct))
                    continue;

                if (parsedPct is int pct && (!intensities.TryGetValue(headNo, out int prevPct) || pct > prevPct))
                    intensities[headNo] = pct;

                if (elemNo > 0 && (!elementCounts.TryGetValue(headNo, out int prevMax) || elemNo > prevMax))
                    elementCounts[headNo] = elemNo;

                var tok = elemNo > 0 ? $"{headNo}.{elemNo}" : headNo.ToString(CultureInfo.InvariantCulture);
                if (!seenTokens.Add(tok)) continue;

                byHead.TryGetValue(headNo, out var meta);
                var namePart = meta?.Name ?? rawName;
                cells.Add(new GridCell
                {
                    X = c,
                    Y = rowIdx,
                    HeadNo = headNo,
                    ElementNo = elemNo,
                    Dmx = meta?.Dmx ?? "",
                    Label = string.IsNullOrWhiteSpace(namePart) ? $"H{headNo}" : $"{headNo} {namePart}".Trim(),
                    Role = meta?.Role ?? ClassifyRole(rawName, rawName),
                    DuplicateHeadNo = meta?.DuplicateHeadNo ?? false,
                    Missing = patch is { Count: > 0 } && meta == null
                });
            }
        }

        // A multi-element grid prints the first element of a loaded head as "131", right before "131.2".
        foreach (var c in cells)
            if (c.ElementNo == 0 && elementCounts.ContainsKey(c.HeadNo) && !seenTokens.Contains($"{c.HeadNo}.1"))
                c.ElementNo = 1;

        return new LivePlanResult
        {
            Width = Math.Max(1, maxCols),
            Height = Math.Max(1, rowIdx),
            Cells = cells,
            Intensities = intensities,
            ElementCounts = elementCounts
        };
    }

    public static async Task<LiveOutputsResult> FetchLiveActiveOutputsAsync(
        string baseUrl,
        CancellationToken ct = default)
    {
        baseUrl = NormalizeBaseUrl(baseUrl);
        // Never pass a view number while polling: switching views repeatedly crashes the console's GUI thread.
        var html = await GetPageAsync($"{baseUrl}/outputs.html", ct);
        int view = ActiveViewOf(html);
        var plan = view == PlanView ? ParsePlanHtml(html) : null;
        int start = html.IndexOf("OUTPUTS WINDOW", StringComparison.OrdinalIgnoreCase);
        var slice = start >= 0 ? html[start..] : html;
        int end = slice.IndexOf("</TABLE>", StringComparison.OrdinalIgnoreCase);
        if (end >= 0) slice = slice[..end];

        var intensities = new Dictionary<int, int>();
        bool isChansView = slice.Contains("<TH>No<TH>Int", StringComparison.OrdinalIgnoreCase);
        bool isHeadsView = slice.Contains("<TH>Hd name<TH>Hd type<TH>No", StringComparison.OrdinalIgnoreCase);

        var rows = Regex.Split(slice, @"<TR>", RegexOptions.IgnoreCase);
        foreach (var rawRow in rows)
        {
            if (rawRow.Contains("<TH", StringComparison.OrdinalIgnoreCase)) continue;
            if (!rawRow.Contains("<TD", StringComparison.OrdinalIgnoreCase)) continue;

            var cols = Regex.Split(rawRow, @"<TD>", RegexOptions.IgnoreCase);
            if (isChansView)
            {
                for (int i = 1; i + 1 < cols.Length; i += 2)
                {
                    if (!TryParseHeadToken(cols[i], out int headNo)) continue;
                    if (!TryParseIntensityToken(cols[i + 1], out int pct)) continue;
                    if (!intensities.TryGetValue(headNo, out int prev) || pct > prev)
                        intensities[headNo] = pct;
                }
            }
            else if (isHeadsView)
            {
                if (cols.Length > 4 &&
                    TryParseHeadToken(cols[3], out int headNo) &&
                    TryParseIntensityToken(cols[4], out int pct))
                {
                    if (!intensities.TryGetValue(headNo, out int prev) || pct > prev)
                        intensities[headNo] = pct;
                }
            }
            else
            {
                for (int c = 1; c < cols.Length; c++)
                {
                    var cellText = WebUtility.HtmlDecode(cols[c]).Trim();
                    if (string.IsNullOrEmpty(cellText)) continue;
                    var pm = PlanCellRegex().Match(cellText);
                    if (!pm.Success) continue;
                    if (!int.TryParse(pm.Groups[1].Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out int headNo) ||
                        headNo <= 0)
                        continue;
                    if (int.TryParse(pm.Groups[4].Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out int pct))
                    {
                        pct = Math.Clamp(pct, 0, 100);
                        if (!intensities.TryGetValue(headNo, out int prev) || pct > prev)
                            intensities[headNo] = pct;
                    }
                }
            }
        }

        return new LiveOutputsResult { Intensities = intensities, View = view, Plan = plan };
    }

    private static bool TryParseHeadToken(string raw, out int headNo)
    {
        headNo = 0;
        var tok = WebUtility.HtmlDecode(raw).Trim().TrimEnd('.');
        if (string.IsNullOrEmpty(tok)) return false;
        var dot = tok.IndexOf('.');
        if (dot > 0) tok = tok[..dot];
        return int.TryParse(tok, NumberStyles.Integer, CultureInfo.InvariantCulture, out headNo) && headNo > 0;
    }

    private static bool TryParseIntensityToken(string raw, out int pct)
    {
        pct = 0;
        var tok = WebUtility.HtmlDecode(raw).Trim();
        if (tok.Equals("FL", StringComparison.OrdinalIgnoreCase))
        {
            pct = 100;
            return true;
        }
        if (int.TryParse(tok.TrimEnd('%'), NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsed))
        {
            pct = Math.Clamp(parsed, 0, 100);
            return true;
        }
        return false;
    }

    public static async Task<List<PaletteEntry>> FetchLivePalettesAsync(
        string baseUrl,
        string kind,
        CancellationToken ct = default)
    {
        baseUrl = NormalizeBaseUrl(baseUrl);
        var normKind = (kind ?? "").Trim().ToLowerInvariant();
        var (endpoint, prefix) = normKind switch
        {
            "intensity" or "int" => ("intensity.html?4=Palettes", "I"),
            "position" or "pos" => ("position.html", "P"),
            "colour" or "col" or "color" => ("colour.html", "C"),
            "beam" => ("beam.html", "B"),
            _ => throw new ArgumentException($"Неизвестный тип палитры: {kind}")
        };

        var html = await GetPageAsync($"{baseUrl}/{endpoint}", ct);
        int start = html.IndexOf("WINDOW</EM>", StringComparison.OrdinalIgnoreCase);
        var slice = start >= 0 ? html[start..] : html;

        var rx = new Regex($@"<TD>\s*{prefix}(\d+)(?:\s+([^<]*))?", RegexOptions.IgnoreCase);
        var list = new List<PaletteEntry>();
        var seen = new HashSet<int>();
        foreach (Match m in rx.Matches(slice))
        {
            if (!int.TryParse(m.Groups[1].Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out int id) || id <= 0)
                continue;
            var name = WebUtility.HtmlDecode(m.Groups[2].Value).Trim();
            if (string.IsNullOrEmpty(name) || name == "---")
                continue;
            if (!seen.Add(id)) continue;

            list.Add(new PaletteEntry
            {
                Id = id,
                Kind = normKind,
                Name = name
            });
        }

        return list.OrderBy(p => p.Id).ToList();
    }

    public static string ClassifyRole(string type, string name)
    {
        var low = $"{type} {name}".ToLowerInvariant();
        if (low.Contains("wash") || low.Contains("wast")) return "wash";
        if (low.Contains("vulkan") || low.Contains("smoke") || low.Contains("dym") || low.Contains("haze")) return "fx";
        if (low.Contains("beam") || low.Contains("295") || low.Contains("spot")) return "beam";
        if (low.Contains("test") || low.Contains("scena") || low.Contains("par")) return "scena";
        return "other";
    }

    public static void MarkDuplicates(List<PatchHead> heads)
    {
        var counts = heads.GroupBy(h => h.HeadNo).ToDictionary(g => g.Key, g => g.Count());
        foreach (var h in heads)
        {
            h.DuplicateHeadNo = counts.TryGetValue(h.HeadNo, out int c) && c > 1;
        }
    }
}
