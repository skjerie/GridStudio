using System.Net.Http;

namespace GridStudioWin;

/// <summary>
/// Name of the show open on the console. Only the console's home page tells it, and MagicQ has crashed while serving that
/// page to a program that kept asking. So the page is read once per connection, and again only when the groups or the patch
/// show that something changed; never right after a command, and never before another page has answered.
/// </summary>
public static class ShowWatch
{
    private const int QuietMs = 3000;
    private const int PatienceMs = 12000;
    private const int RetryMs = 30000;

    private sealed class Console
    {
        public string? Groups;
        public string? Patch;
        /// <summary>Null: has to be read.</summary>
        public string? Name;
        public long NotBefore;
        /// <summary>Grows with every change, so an answer that was on its way during one is not kept.</summary>
        public int Version;
    }

    private static readonly Dictionary<string, Console> Consoles = new(StringComparer.OrdinalIgnoreCase);
    private static readonly SemaphoreSlim Reading = new(1, 1);
    private static long _lastCommand = -QuietMs;

    private static Console Of(string url)
    {
        if (!Consoles.TryGetValue(url, out var c)) Consoles[url] = c = new Console();
        return c;
    }

    /// <summary>A command went out: the console is busy with it.</summary>
    public static void Commanded() => Interlocked.Exchange(ref _lastCommand, Environment.TickCount64);

    public static void SawGroups(string url, IEnumerable<OccupiedGroup> groups)
    {
        var sig = string.Join('\n', groups.Select(g => $"{g.Id}|{g.Name}"));
        lock (Consoles)
        {
            var c = Of(url);
            if (c.Groups != null && c.Groups != sig) Ask(c);
            c.Groups = sig;
        }
    }

    public static void SawPatch(string url, IEnumerable<PatchHead> heads)
    {
        var sig = string.Join('\n', heads.Select(h => $"{h.HeadNo}|{h.Name}|{h.Dmx}"));
        lock (Consoles)
        {
            var c = Of(url);
            if (c.Patch != null && c.Patch != sig) Ask(c);
            c.Patch = sig;
        }
    }

    /// <summary>The console stopped answering. It may come back with another show.</summary>
    public static void Lost(string url)
    {
        lock (Consoles)
        {
            var c = Of(url);
            c.Groups = c.Patch = null;
            Ask(c);
        }
    }

    public static void AskAgain(string url)
    {
        lock (Consoles) Ask(Of(url));
    }

    private static void Ask(Console c)
    {
        c.Name = null;
        c.NotBefore = 0;
        c.Version++;
    }

    /// <summary>Null while it is not known; empty when the console does not tell.</summary>
    public static async Task<string?> NameAsync(string url, CancellationToken ct)
    {
        await Reading.WaitAsync(ct);
        try
        {
            var giveUp = Environment.TickCount64 + PatienceMs;
            while (true)
            {
                int version;
                lock (Consoles)
                {
                    var c = Of(url);
                    if (c.Name != null) return c.Name;
                    if (c.Groups == null || Environment.TickCount64 < c.NotBefore) return null;
                    version = c.Version;
                }
                var wait = Interlocked.Read(ref _lastCommand) + QuietMs - Environment.TickCount64;
                if (wait > 0)
                {
                    if (Environment.TickCount64 + wait > giveUp) return null;
                    await Task.Delay((int)wait, ct);
                    continue;
                }

                string? name = null;
                try
                {
                    name = await MagicQPatchService.FetchShowNameAsync(url, ct);
                }
                catch (InvalidOperationException)
                {
                    name = ""; // This console has no such page.
                }
                catch (Exception ex) when (ex is HttpRequestException || (ex is TaskCanceledException && !ct.IsCancellationRequested))
                {
                }
                lock (Consoles)
                {
                    var c = Of(url);
                    if (c.Version == version)
                    {
                        c.Name = name;
                        if (name == null) c.NotBefore = Environment.TickCount64 + RetryMs;
                        return name;
                    }
                }
                if (Environment.TickCount64 > giveUp) return null;
            }
        }
        finally
        {
            Reading.Release();
        }
    }
}
