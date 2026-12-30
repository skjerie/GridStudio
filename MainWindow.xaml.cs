using System.IO;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Interop;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;

namespace GridStudioWin;

public partial class MainWindow : Window
{
    private readonly LocalApiServer _server;

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

    public MainWindow()
    {
        InitializeComponent();
        var uiDist = FindUiDist();
        _server = new LocalApiServer(uiDist);
        _server.Start();
        SourceInitialized += (_, _) =>
        {
            try
            {
                var hwnd = new WindowInteropHelper(this).Handle;
                int dark = 1;
                DwmSetWindowAttribute(hwnd, 20, ref dark, sizeof(int));
            }
            catch { }
        };
        Loaded += OnLoaded;
        Closed += (_, _) => _server.Dispose();
    }

    private async void OnLoaded(object sender, RoutedEventArgs e)
    {
        try
        {
            if (!_server.HasUi)
            {
                BootStatus.Text =
                    $"Локальный API слушает на http://127.0.0.1:{_server.Port}/\n\n" +
                    "UI ещё не собран (нет ui\\dist\\index.html).\n" +
                    "В папке GridStudioWin\\ui выполни: npm install && npm run build\n" +
                    "Или для разработки: npm run dev (http://localhost:5173)";
                return;
            }

            var browserFolder = FindLocalWebView2Folder();
            BootStatus.Text = "Загружаю редактор сетки…";
            var userData = Environment.GetEnvironmentVariable("GRIDSTUDIO_DATA") is { Length: > 0 }
                ? Path.Combine(AppPaths.DataDir, "WebView2")
                : Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "GridStudioWin", "WebView2");
            Directory.CreateDirectory(userData);
            var env = await CoreWebView2Environment.CreateAsync(browserFolder, userData);
            await WebView.EnsureCoreWebView2Async(env);
            WebView.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
            WebView.CoreWebView2.Settings.AreBrowserAcceleratorKeysEnabled = false; // Ctrl+Z, Ctrl+S and friends belong to the page
            WebView.CoreWebView2.Settings.IsZoomControlEnabled = false;
            WebView.CoreWebView2.Settings.IsPinchZoomEnabled = false;
            WebView.CoreWebView2.Settings.IsStatusBarEnabled = false;
            WebView.Source = new Uri($"http://127.0.0.1:{_server.Port}/");
            WebView.Visibility = Visibility.Visible;
            Boot.Visibility = Visibility.Collapsed;
        }
        catch (Exception ex)
        {
            BootStatus.Text =
                $"WebView2 ошибка: {ex.Message}\n\n" +
                $"Интерфейс можно открыть в браузере: http://127.0.0.1:{_server.Port}/";
        }
    }

    private static string? FindUiDist()
    {
        var candidates = new[]
        {
            Path.Combine(AppContext.BaseDirectory, "ui", "dist"),
            Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", "..", "ui", "dist")),
            Path.Combine(Environment.CurrentDirectory, "ui", "dist"),
        };
        foreach (var c in candidates)
        {
            if (File.Exists(Path.Combine(c, "index.html"))) return c;
        }
        return null;
    }

    private static string? FindLocalWebView2Folder()
    {
        try
        {
            var ver = CoreWebView2Environment.GetAvailableBrowserVersionString(null);
            if (!string.IsNullOrWhiteSpace(ver)) return null;
        }
        catch { }

        const string guid = "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
        var roots = new List<string>();
        try
        {
            using var k = Registry.LocalMachine.OpenSubKey($@"SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{guid}");
            if (k?.GetValue("location") is string loc && !string.IsNullOrWhiteSpace(loc)) roots.Add(loc);
        }
        catch { }
        roots.Add(@"C:\Program Files (x86)\Microsoft\EdgeWebView\Application");
        roots.Add(@"C:\Program Files\Microsoft\EdgeWebView\Application");
        roots.Add(Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "Microsoft", "EdgeWebView", "Application"));

        foreach (var root in roots)
        {
            if (!Directory.Exists(root)) continue;
            foreach (var dir in Directory.GetDirectories(root).OrderByDescending(x => x))
            {
                if (File.Exists(Path.Combine(dir, "msedgewebview2.exe"))) return dir;
            }
        }
        return null;
    }
}
