using System.IO;

namespace GridStudioWin;

/// <summary>
/// Where the program keeps its own files. GRIDSTUDIO_DATA and GRIDSTUDIO_PORT let a second copy run
/// next to the working one (tests, demos) without touching its session.
/// </summary>
public static class AppPaths
{
    public static string DataDir { get; } =
        Environment.GetEnvironmentVariable("GRIDSTUDIO_DATA") is { Length: > 0 } custom
            ? custom
            : Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "MagicQ Grid Studio");

    public static int Port { get; } =
        int.TryParse(Environment.GetEnvironmentVariable("GRIDSTUDIO_PORT"), out int p) && p is > 0 and < 65536 ? p : 8790;
}
