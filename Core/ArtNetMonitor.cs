using System.Collections.Concurrent;
using System.Net;
using System.Net.Sockets;

namespace GridStudioWin;

/// <summary>
/// Passive Art-Net (UDP 6454) ArtDmx listener. Reads DMX output directly off the
/// network/loopback with zero HTTP load or GUI impact on MagicQ.
/// </summary>
public sealed class ArtNetMonitor : IDisposable
{
    private readonly ConcurrentDictionary<int, byte[]> _universes = new();
    private UdpClient? _udp;
    private CancellationTokenSource? _cts;
    private long _lastPacketUtcTicks;

    public bool IsReceivingRecent =>
        (DateTime.UtcNow - new DateTime(Interlocked.Read(ref _lastPacketUtcTicks), DateTimeKind.Utc)).TotalSeconds <= 2.0;

    public void Start()
    {
        if (_cts != null) return;
        _cts = new CancellationTokenSource();
        try
        {
            var udp = new UdpClient(AddressFamily.InterNetwork);
            udp.ExclusiveAddressUse = false;
            udp.Client.SetSocketOption(SocketOptionLevel.Socket, SocketOptionName.ReuseAddress, true);
            udp.Client.Bind(new IPEndPoint(IPAddress.Any, 6454));
            _udp = udp;
            _ = Task.Run(() => ReceiveLoop(udp, _cts.Token));
        }
        catch
        {
            // Another process holds port 6454 exclusively; fall back to gentle HTTP polling.
        }
    }

    private async Task ReceiveLoop(UdpClient udp, CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try
            {
                var res = await udp.ReceiveAsync(ct);
                var buf = res.Buffer;
                if (buf.Length < 18) continue;

                // "Art-Net\0"
                if (buf[0] != 'A' || buf[1] != 'r' || buf[2] != 't' || buf[3] != '-' ||
                    buf[4] != 'N' || buf[5] != 'e' || buf[6] != 't' || buf[7] != 0)
                    continue;

                int opCode = buf[8] | (buf[9] << 8);
                if (opCode != 0x5000) continue; // OpDmx

                int universe = buf[14] | ((buf[15] & 0x7F) << 8);
                int dataLen = Math.Min((buf[16] << 8) | buf[17], Math.Min(512, buf.Length - 18));
                if (dataLen <= 0) continue;

                var dmx = _universes.GetOrAdd(universe, _ => new byte[512]);
                Buffer.BlockCopy(buf, 18, dmx, 0, dataLen);
                Interlocked.Exchange(ref _lastPacketUtcTicks, DateTime.UtcNow.Ticks);
            }
            catch (OperationCanceledException) { break; }
            catch (ObjectDisposedException) { break; }
            catch { }
        }
    }

    public bool TryGetHeadIntensities(
        Dictionary<int, List<int>>? dimmerMap,
        out Dictionary<int, int> intensities)
    {
        intensities = [];
        if (dimmerMap == null || dimmerMap.Count == 0 || !IsReceivingRecent)
            return false;

        foreach (var (headNo, absChans) in dimmerMap)
        {
            int maxPct = 0;
            bool mapped = false;
            foreach (var absChan in absChans)
            {
                if (absChan <= 0) continue;
                int uni = (absChan - 1) / 512;
                int chIdx = (absChan - 1) % 512;
                if (_universes.TryGetValue(uni, out var dmx))
                {
                    mapped = true;
                    int pct = (int)Math.Round(dmx[chIdx] * 100.0 / 255.0);
                    if (pct > maxPct) maxPct = pct;
                }
            }
            if (mapped) intensities[headNo] = Math.Clamp(maxPct, 0, 100);
        }

        return intensities.Count > 0;
    }

    public void Dispose()
    {
        try { _cts?.Cancel(); } catch { }
        try { _udp?.Dispose(); } catch { }
        _cts?.Dispose();
    }
}
