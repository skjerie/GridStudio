using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Text.RegularExpressions;

namespace GridStudioWin;

/// <summary>
/// Fetches live patch heads from MagicQ Web UI (/patch.html?2=Heads) and reads
/// occupied Group IDs from .sbk/.shw show files for slot overwrite protection.
/// </summary>
public static partial class MagicQPatchService
{
    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(5) };

    [GeneratedRegex(@"<TR><TD>([^<]*)<TD>([^<]*)<TD>([^<]*)<TD>([^<]*)<TD>([^<]*)", RegexOptions.IgnoreCase)]
    private static partial Regex PatchRowRegex();

    [GeneratedRegex(@"^\d+-\d+$")]
    private static partial Regex DmxRegex();

    [GeneratedRegex(@"^G,([0-9a-fA-F]+),""([^""]*)"",([0-9a-fA-F]+),(.*)$")]
    private static partial Regex ShowGroupRegex();

    [GeneratedRegex(@"^P,([0-9a-fA-F]+),""[^""]*"",""([^""]*)"",""([^""]*)"",""([^""]*)""")]
    private static partial Regex ShowHeadTypeRegex();

    [GeneratedRegex(@"^L,([0-9a-fA-F]+),""([^""]*)"",([0-9a-fA-F]+),([0-9a-fA-F]+),0,[^,]+,[^,]+,[^,]+,[^,]+,([0-9a-fA-F]+),")]
    private static partial Regex ShowChannelZeroRegex();

    [GeneratedRegex(@"<TD>\s*G(\d+)(?:\s+([^<]*))?", RegexOptions.IgnoreCase)]
    private static partial Regex HtmlGroupCellRegex();

    [GeneratedRegex(@"^L,([0-9a-fA-F]+),""([^""]*)"",([0-9a-fA-F]+),[^,]+,[^,]+,[^,]+,[^,]+,[^,]+,[^,]+,([0-9a-fA-F]+),")]
    private static partial Regex ShowDimmerChannelRegex();

    [GeneratedRegex(@"^(\d+)(?:\.(\d+))?(?:\s+(.+?))?\s+(\d+)%?$")]
    private static partial Regex PlanCellRegex();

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

    private static string AbsChanToDmx(int absChan)
    {
        int uni = (absChan - 1) / 512 + 1;
        int ch = (absChan - 1) % 512 + 1;
        return $"{uni}-{ch:D3}";
    }

    public static async Task<List<PatchHead>> FetchLivePatchAsync(string baseUrl, CancellationToken ct = default)
    {
        baseUrl = NormalizeBaseUrl(baseUrl);

        string html;
        try
        {
            using var resp = await Http.GetAsync($"{baseUrl}/patch.html?2=Heads", ct);
            if (!resp.IsSuccessStatusCode)
            {
                throw new InvalidOperationException(
                    $"MagicQ Web UI вернул HTTP {(int)resp.StatusCode} ({resp.ReasonPhrase}). Проверь, что в Setup → Network включён Web Server и снят Demo-лок.");
            }
            html = await resp.Content.ReadAsStringAsync(ct);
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

        var heads = new List<PatchHead>();
        foreach (Match m in PatchRowRegex().Matches(html))
        {
            var typ = WebUtility.HtmlDecode(m.Groups[1].Value).Trim();
            var dmx = WebUtility.HtmlDecode(m.Groups[2].Value).Trim();
            var hdStr = WebUtility.HtmlDecode(m.Groups[3].Value).Trim();
            var name = WebUtility.HtmlDecode(m.Groups[5].Value).Trim();

            if (!DmxRegex().IsMatch(dmx)) continue;
            if (!int.TryParse(hdStr, NumberStyles.Integer, CultureInfo.InvariantCulture, out int hdNo)) continue;

            var displayName = string.IsNullOrWhiteSpace(name) ? typ : name;
            heads.Add(new PatchHead
            {
                HeadNo = hdNo,
                Dmx = dmx,
                Name = displayName,
                Type = typ,
                Role = ClassifyRole(typ, displayName)
            });
        }

        if (heads.Count == 0)
        {
            throw new InvalidOperationException(
                "MagicQ Web UI ответил, но таблица Patch → Heads пуста (нет запатченных приборов или активен Demo-режим без крыла).");
        }

        MarkDuplicates(heads);
        return heads;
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

    public static string? FindActiveShowFile(string? showDir)
    {
        var dir = string.IsNullOrWhiteSpace(showDir)
            ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "MagicQ", "show")
            : showDir.Trim();

        if (!Directory.Exists(dir))
            return null;

        var lastShow = Path.Combine(dir, "lastshow.shw");
        if (File.Exists(lastShow))
            return lastShow;

        return Directory.EnumerateFiles(dir, "*.shw", SearchOption.TopDirectoryOnly)
            .Concat(Directory.EnumerateFiles(dir, "*.sbk", SearchOption.TopDirectoryOnly))
            .OrderByDescending(File.GetLastWriteTimeUtc)
            .FirstOrDefault();
    }

    public static List<PatchHead> ParseShowFilePatch(string showFilePath)
    {
        if (string.IsNullOrWhiteSpace(showFilePath) || !File.Exists(showFilePath))
            return [];

        var typeMap = new Dictionary<int, (string Vendor, string Mode, string Model)>();
        var heads = new List<PatchHead>();
        var seen = new HashSet<(int HeadNo, string Dmx)>();

        foreach (var line in File.ReadLines(showFilePath))
        {
            if (line.StartsWith("P,", StringComparison.Ordinal))
            {
                var tm = ShowHeadTypeRegex().Match(line);
                if (tm.Success &&
                    int.TryParse(tm.Groups[1].Value, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out int typeId))
                {
                    typeMap[typeId] = (
                        tm.Groups[2].Value.Trim(),
                        tm.Groups[3].Value.Trim(),
                        tm.Groups[4].Value.Trim());
                }
                continue;
            }

            if (!line.StartsWith("L,", StringComparison.Ordinal))
                continue;

            var lm = ShowChannelZeroRegex().Match(line);
            if (!lm.Success)
                continue;

            if (!int.TryParse(lm.Groups[1].Value, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out int absChan) ||
                !uint.TryParse(lm.Groups[3].Value, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out uint flags) ||
                !int.TryParse(lm.Groups[4].Value, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out int hTypeId) ||
                !int.TryParse(lm.Groups[5].Value, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out int headNo))
            {
                continue;
            }

            if (absChan <= 0 || headNo <= 0)
                continue;

            var chanName = lm.Groups[2].Value.Trim();
            if (string.Equals(chanName, "vdim", StringComparison.OrdinalIgnoreCase) || (flags & 0x40000u) != 0)
                continue;

            string dmx = AbsChanToDmx(absChan);
            if (!seen.Add((headNo, dmx)))
                continue;

            typeMap.TryGetValue(hTypeId, out var tInfo);
            var fullType = $"{tInfo.Vendor} {tInfo.Model} {tInfo.Mode}".Trim();
            var displayName = !string.IsNullOrWhiteSpace(chanName)
                ? chanName
                : (!string.IsNullOrWhiteSpace(tInfo.Model) ? tInfo.Model : fullType);

            heads.Add(new PatchHead
            {
                HeadNo = headNo,
                Dmx = dmx,
                Name = displayName,
                Type = fullType,
                Role = ClassifyRole(fullType, displayName)
            });
        }

        heads = heads.OrderBy(h => h.HeadNo).ThenBy(h => h.Dmx, StringComparer.Ordinal).ToList();
        MarkDuplicates(heads);
        return heads;
    }

    public static List<OccupiedGroup> ReadOccupiedGroups(string showFilePath)
    {
        if (string.IsNullOrWhiteSpace(showFilePath) || !File.Exists(showFilePath))
            return [];

        var result = new List<OccupiedGroup>();
        foreach (var line in File.ReadLines(showFilePath))
        {
            if (!line.StartsWith("G,", StringComparison.Ordinal)) continue;
            var m = ShowGroupRegex().Match(line);
            if (!m.Success) continue;
            if (!int.TryParse(m.Groups[1].Value, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out int gid)) continue;
            var name = m.Groups[2].Value.Trim();
            int.TryParse(m.Groups[3].Value, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out int count);
            if (count <= 0 && string.IsNullOrEmpty(name)) continue;

            var dmxList = new List<string>();
            if (count > 0)
            {
                var tokens = m.Groups[4].Value.Split(',', StringSplitOptions.RemoveEmptyEntries);
                for (int i = 0; i < tokens.Length && dmxList.Count < count; i++)
                {
                    if (int.TryParse(tokens[i].Trim(), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out int absChan) &&
                        absChan > 0 && absChan <= 512 * 256)
                    {
                        dmxList.Add(AbsChanToDmx(absChan));
                    }
                }
            }

            result.Add(new OccupiedGroup
            {
                Id = gid,
                Name = string.IsNullOrEmpty(name) ? $"G{gid}" : name,
                Count = count,
                DmxList = dmxList
            });
        }

        return result.OrderBy(g => g.Id).ToList();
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
            using var resp = await Http.GetAsync($"{baseUrl}/group.html", cts.Token);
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

    public static async Task<List<OccupiedGroup>> FetchLiveGroupsAsync(
        string baseUrl,
        string? showDir,
        string? explicitShowFile = null,
        CancellationToken ct = default)
    {
        baseUrl = NormalizeBaseUrl(baseUrl);
        string? activeShow = null;
        if (!string.IsNullOrWhiteSpace(explicitShowFile) && File.Exists(explicitShowFile))
        {
            activeShow = explicitShowFile;
        }
        else if (IsLocalUrl(baseUrl))
        {
            activeShow = FindActiveShowFile(showDir);
        }
        var byId = (!string.IsNullOrWhiteSpace(activeShow) ? ReadOccupiedGroups(activeShow) : [])
            .ToDictionary(g => g.Id);

        Exception? httpErr = null;
        try
        {
            using var resp = await Http.GetAsync($"{baseUrl}/group.html", ct);
            if (!resp.IsSuccessStatusCode)
                throw new InvalidOperationException($"MagicQ group.html вернул HTTP {(int)resp.StatusCode}.");

            var html = await resp.Content.ReadAsStringAsync(ct);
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

                if (byId.TryGetValue(gid, out var existing))
                {
                    existing.Name = string.IsNullOrWhiteSpace(name) ? $"G{gid}" : name;
                    existing.Count = count;
                }
                else
                {
                    byId[gid] = new OccupiedGroup
                    {
                        Id = gid,
                        Name = string.IsNullOrWhiteSpace(name) ? $"G{gid}" : name,
                        Count = count
                    };
                }
            }
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or InvalidOperationException)
        {
            httpErr = ex;
        }

        if (byId.Count == 0 && httpErr != null)
            throw httpErr;

        return byId.Values
            .Where(g => g.Count > 0 || (!string.IsNullOrWhiteSpace(g.Name) && g.Name != "---"))
            .OrderBy(g => g.Id)
            .ToList();
    }

    public static async Task<LivePlanResult> FetchLivePlanAsync(
        string baseUrl,
        IReadOnlyList<PatchHead>? patch = null,
        CancellationToken ct = default)
    {
        baseUrl = NormalizeBaseUrl(baseUrl);
        using var resp = await Http.GetAsync($"{baseUrl}/outputs.html?5=Plan", ct);
        if (!resp.IsSuccessStatusCode)
        {
            throw new InvalidOperationException(
                $"MagicQ outputs.html вернул HTTP {(int)resp.StatusCode} ({resp.ReasonPhrase}).");
        }

        var html = await resp.Content.ReadAsStringAsync(ct);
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

                var pm = PlanCellRegex().Match(cellText);
                if (!pm.Success) continue;

                if (!int.TryParse(pm.Groups[1].Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out int headNo) ||
                    headNo <= 0)
                {
                    continue;
                }

                int elemNo = 0;
                if (pm.Groups[2].Success)
                    int.TryParse(pm.Groups[2].Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out elemNo);

                var rawName = pm.Groups[3].Value.Trim();
                int pct = 0;
                if (int.TryParse(pm.Groups[4].Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsedPct))
                    pct = Math.Clamp(parsedPct, 0, 100);

                if (!intensities.TryGetValue(headNo, out int prevPct) || pct > prevPct)
                    intensities[headNo] = pct;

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

        return new LivePlanResult
        {
            Width = Math.Max(1, maxCols),
            Height = Math.Max(1, rowIdx),
            Cells = cells,
            Intensities = intensities
        };
    }

    public static Dictionary<int, List<int>> ParseShowDimmerChannels(string showFilePath)
    {
        var physicalMap = new Dictionary<int, List<int>>();
        var rgbMap = new Dictionary<int, List<int>>();
        if (string.IsNullOrWhiteSpace(showFilePath) || !File.Exists(showFilePath))
            return physicalMap;

        foreach (var line in File.ReadLines(showFilePath))
        {
            if (!line.StartsWith("L,", StringComparison.Ordinal)) continue;
            var m = ShowDimmerChannelRegex().Match(line);
            if (!m.Success) continue;

            if (!int.TryParse(m.Groups[1].Value, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out int absChan) ||
                !uint.TryParse(m.Groups[3].Value, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out uint flags) ||
                !int.TryParse(m.Groups[4].Value, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out int headNo))
            {
                continue;
            }

            if (absChan <= 0 || headNo <= 0) continue;
            var chanName = m.Groups[2].Value.Trim();
            if (string.Equals(chanName, "vdim", StringComparison.OrdinalIgnoreCase) || (flags & 0x40000u) != 0)
                continue;

            if ((flags & 0x1u) != 0)
            {
                if (!physicalMap.TryGetValue(headNo, out var list))
                {
                    list = [];
                    physicalMap[headNo] = list;
                }
                if (!list.Contains(absChan))
                    list.Add(absChan);
            }
            else if ((flags & 0x2000u) != 0)
            {
                if (!rgbMap.TryGetValue(headNo, out var list))
                {
                    list = [];
                    rgbMap[headNo] = list;
                }
                if (!list.Contains(absChan))
                    list.Add(absChan);
            }
        }

        var result = new Dictionary<int, List<int>>(physicalMap);
        foreach (var (headNo, chans) in rgbMap)
        {
            if (!result.ContainsKey(headNo))
                result[headNo] = chans;
        }
        return result;
    }

    public static async Task<LiveOutputsResult> FetchLiveActiveOutputsAsync(
        string baseUrl,
        CancellationToken ct = default)
    {
        baseUrl = NormalizeBaseUrl(baseUrl);
        // Never pass ?6=Chans during polling — switching view mode repeatedly crashes mqqt.exe's GUI thread.
        using var resp = await Http.GetAsync($"{baseUrl}/outputs.html", ct);
        if (!resp.IsSuccessStatusCode)
        {
            throw new InvalidOperationException(
                $"MagicQ outputs.html вернул HTTP {(int)resp.StatusCode} ({resp.ReasonPhrase}).");
        }

        var html = await resp.Content.ReadAsStringAsync(ct);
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

        return new LiveOutputsResult { Intensities = intensities };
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

        using var resp = await Http.GetAsync($"{baseUrl}/{endpoint}", ct);
        if (!resp.IsSuccessStatusCode)
        {
            throw new InvalidOperationException(
                $"MagicQ {endpoint} вернул HTTP {(int)resp.StatusCode} ({resp.ReasonPhrase}).");
        }

        var html = await resp.Content.ReadAsStringAsync(ct);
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
