using System.IO;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace GridStudioWin;

public sealed class PatchHead
{
    /// <summary>Fields only the UI knows about (segments, link state, model name ...). Kept so a save/load round trip loses nothing.</summary>
    [JsonExtensionData]
    public Dictionary<string, JsonElement>? Extra { get; set; }

    public int HeadNo { get; set; }
    public string Dmx { get; set; } = "";
    public string Name { get; set; } = "";
    public string Type { get; set; } = "";
    public string Role { get; set; } = "other";
    public bool DuplicateHeadNo { get; set; }
    public bool Missing { get; set; }
    /// <summary>Number of independent elements (cells) of a multi-element fixture; 1 for ordinary heads.</summary>
    public int ElementCount { get; set; } = 1;
    /// <summary>The console lists this head with independent elements ("Ind ele" in Patch), even if their number is unknown.</summary>
    public bool MultiElement { get; set; }
}

public sealed class GridCell
{
    /// <summary>Fields only the UI knows about (segments, link state, model name ...). Kept so a save/load round trip loses nothing.</summary>
    [JsonExtensionData]
    public Dictionary<string, JsonElement>? Extra { get; set; }

    public int X { get; set; }
    public int Y { get; set; }
    public int HeadNo { get; set; }
    public int ElementNo { get; set; }
    public string Dmx { get; set; } = "";
    public string Label { get; set; } = "";
    public string Role { get; set; } = "other";
    public bool DuplicateHeadNo { get; set; }
    public bool Missing { get; set; }

    public string FormatCsvToken()
    {
        if (HeadNo <= 0) return "0";
        return ElementNo > 0 ? $"{HeadNo}.{ElementNo}" : HeadNo.ToString();
    }
}

public sealed class SubgroupDef
{
    /// <summary>Fields only the UI knows about (segments, link state, model name ...). Kept so a save/load round trip loses nothing.</summary>
    [JsonExtensionData]
    public Dictionary<string, JsonElement>? Extra { get; set; }

    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..8];
    public string Name { get; set; } = "Group";
    public int GroupNo { get; set; } = 1;
    public string OrderMode { get; set; } = "selection";
    public List<int> HeadNos { get; set; } = [];
    public List<string> HeadTokens { get; set; } = [];
    public List<string> DmxKeys { get; set; } = [];
    public bool Enabled { get; set; } = true;
}

public sealed class OscConfig
{
    public string Host { get; set; } = "auto";
    public int OscPort { get; set; } = 8000;
    public int CrepPort { get; set; } = 6553;
    public string Transport { get; set; } = "osc_rpc";
    public string ClearCommand { get; set; } = "03H";
    public string SelectHeadTemplate { get; set; } = "01,{head}H";
    public string RecordGroupTemplate { get; set; } = "";
    public int CmdDelayMs { get; set; } = 20;
    public int GroupDelayMs { get; set; } = 220;
    public int ProtectedMin { get; set; } = 1;
    public int ProtectedMax { get; set; } = 100;
    public bool AllowOverwriteOccupied { get; set; }
}

public sealed class GridTab
{
    /// <summary>Fields only the UI knows about (segments, link state, model name ...). Kept so a save/load round trip loses nothing.</summary>
    [JsonExtensionData]
    public Dictionary<string, JsonElement>? Extra { get; set; }

    public string Id { get; set; } = "grid-1";
    public string Name { get; set; } = "Grid 1";
    public int Width { get; set; } = 12;
    public int Height { get; set; } = 10;
    public string CsvFileName { get; set; } = "grid1.csv";
    public int? GroupNo { get; set; }
    public List<GridCell> Cells { get; set; } = [];
    public List<SubgroupDef> Subgroups { get; set; } = [];
}

public sealed class GridProject
{
    /// <summary>Fields only the UI knows about (segments, link state, model name ...). Kept so a save/load round trip loses nothing.</summary>
    [JsonExtensionData]
    public Dictionary<string, JsonElement>? Extra { get; set; }

    public int Version { get; set; } = 1;
    public int Width { get; set; } = 14;
    public int Height { get; set; } = 10;
    public string MagicQUrl { get; set; } = "http://127.0.0.1:8080";
    public string ShowDir { get; set; } = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),
        "MagicQ",
        "show");
    public string CsvFileName { get; set; } = "grid1.csv";
    public List<PatchHead> Patch { get; set; } = [];
    public List<GridCell> Cells { get; set; } = [];
    public List<SubgroupDef> Subgroups { get; set; } = [];
    public List<GridTab> Grids { get; set; } = [];
    public string ActiveGridId { get; set; } = "";
    /// <summary>The show this work belongs to, see ShowStore.</summary>
    public string ShowId { get; set; } = "";
    public OscConfig Osc { get; set; } = new();
}

public sealed class OccupiedGroup
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public int Count { get; set; }
}

public sealed class LivePlanResult
{
    public int Width { get; set; }
    public int Height { get; set; }
    public List<GridCell> Cells { get; set; } = [];
    public Dictionary<int, int> Intensities { get; set; } = [];
    /// <summary>Highest element number seen on the plan per head, e.g. 101 -> 18 (cells 101.1 ... 101.18).</summary>
    public Dictionary<int, int> ElementCounts { get; set; } = [];
}

public sealed class OscLogEntry
{
    public long Seq { get; set; }
    public string Timestamp { get; set; } = "";
    public string Level { get; set; } = "info";
    public string Transport { get; set; } = "";
    public string Target { get; set; } = "";
    public string Message { get; set; } = "";
}

public sealed class CsvImportResult
{
    public int Width { get; set; }
    public int Height { get; set; }
    public string Path { get; set; } = "";
    public List<GridCell> Cells { get; set; } = [];
}

public sealed class CsvExportRequest
{
    public string FullPath { get; set; } = "";
    public int Width { get; set; }
    public int Height { get; set; }
    public List<GridCell> Cells { get; set; } = [];
    public bool CreateBackup { get; set; } = true;
}

public sealed class CsvExportResult
{
    public string Path { get; set; } = "";
    public string? BackupPath { get; set; }
    public int Width { get; set; }
    public int Height { get; set; }
    public int NonEmptyCells { get; set; }
}

public sealed class SubgroupCsvExportRequest
{
    public string ShowDir { get; set; } = "";
    public int Width { get; set; }
    public int Height { get; set; }
    public List<GridCell> Cells { get; set; } = [];
    public List<SubgroupDef> Subgroups { get; set; } = [];
    public bool CreateBackup { get; set; } = true;
}

public sealed class OscBatchRequest
{
    public OscConfig Config { get; set; } = new();
    public List<SubgroupDef> Subgroups { get; set; } = [];
    public List<OccupiedGroup> OccupiedGroups { get; set; } = [];
    public bool DryRun { get; set; }
    public string MagicQUrl { get; set; } = "";
}

public sealed class OscSelectRequest
{
    public OscConfig Config { get; set; } = new();
    public List<int> HeadNos { get; set; } = [];
    public List<string> HeadTokens { get; set; } = [];
    public string Label { get; set; } = "";
    public string MagicQUrl { get; set; } = "";
}

public sealed class LiveOutputsResult
{
    /// <summary>View that is open in the Outputs window (5 = Plan).</summary>
    public int View { get; set; }
    /// <summary>The grid itself, when the Outputs window shows the plan.</summary>
    public LivePlanResult? Plan { get; set; }
    public Dictionary<int, int> Intensities { get; set; } = [];
}

public sealed class PaletteEntry
{
    public int Id { get; set; }
    public string Kind { get; set; } = "";
    public string Name { get; set; } = "";
}

public sealed class PatchSyncResult
{
    public GridProject Project { get; set; } = new();
    public int AddedCount { get; set; }
    public int MissingCount { get; set; }
    public int DuplicateHeadNoCount { get; set; }
    public List<int> MissingHeadNos { get; set; } = [];
}

public sealed class GridPushRequest
{
    public OscConfig Config { get; set; } = new();
    /// <summary>MagicQ grid number: 1.. for user grids, 100 + group number for a group grid.</summary>
    public int GridId { get; set; }
    public int Width { get; set; }
    public int Height { get; set; }
    public List<GridCell> Cells { get; set; } = [];
}
