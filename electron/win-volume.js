// Zero-dependency Windows master volume helper for Electron using CoreAudio COM
// via a single persistent hidden PowerShell worker process.
const {spawn} = require('child_process');

const PS_SCRIPT = `
$ErrorActionPreference = 'Stop'
$code = @'
using System;
using System.Globalization;
using System.Runtime.InteropServices;

public class SonoraWinVol {
    [ComImport]
    [Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    private class MMDeviceEnumerator {}

    [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDeviceEnumerator {
        int NotImpl1();
        [PreserveSig]
        int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppDevice);
    }

    [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDevice {
        [PreserveSig]
        int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
    }

    [Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioEndpointVolume {
        int RegisterControlChangeNotify(IntPtr pNotify);
        int UnregisterControlChangeNotify(IntPtr pNotify);
        int GetChannelCount(out int pnChannelCount);
        int SetMasterVolumeLevel(float fLevelDB, ref Guid pguidEventContext);
        [PreserveSig]
        int SetMasterVolumeLevelScalar(float fLevel, ref Guid pguidEventContext);
        int GetMasterVolumeLevel(out float pfLevelDB);
        [PreserveSig]
        int GetMasterVolumeLevelScalar(out float pfLevel);
        int SetChannelVolumeLevel(uint nChannel, float fLevelDB, ref Guid pguidEventContext);
        int SetChannelVolumeLevelScalar(uint nChannel, float fLevel, ref Guid pguidEventContext);
        int GetChannelVolumeLevel(uint nChannel, out float pfLevelDB);
        int GetChannelVolumeLevelScalar(uint nChannel, out float pfLevel);
        [PreserveSig]
        int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, ref Guid pguidEventContext);
        [PreserveSig]
        int GetMute([MarshalAs(UnmanagedType.Bool)] out bool pbMute);
    }

    private static IAudioEndpointVolume GetEndpoint() {
        var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumerator());
        IMMDevice device;
        Marshal.ThrowExceptionForHR(enumerator.GetDefaultAudioEndpoint(0, 1, out device));
        Guid iid = typeof(IAudioEndpointVolume).GUID;
        object obj;
        Marshal.ThrowExceptionForHR(device.Activate(ref iid, 23, IntPtr.Zero, out obj));
        return (IAudioEndpointVolume)obj;
    }

    public static string ReadState() {
        var ep = GetEndpoint();
        float level;
        bool muted;
        Marshal.ThrowExceptionForHR(ep.GetMasterVolumeLevelScalar(out level));
        Marshal.ThrowExceptionForHR(ep.GetMute(out muted));
        return level.ToString("0.000", CultureInfo.InvariantCulture) + " " + (muted ? "1" : "0");
    }

    public static void SetLevel(float level) {
        if (level < 0f) level = 0f;
        if (level > 1f) level = 1f;
        var ep = GetEndpoint();
        Guid ctx = Guid.Empty;
        Marshal.ThrowExceptionForHR(ep.SetMasterVolumeLevelScalar(level, ref ctx));
        if (level > 0f) {
            Marshal.ThrowExceptionForHR(ep.SetMute(false, ref ctx));
        }
    }
}
'@
Add-Type -TypeDefinition $code
[Console]::Out.WriteLine("READY")
[Console]::Out.Flush()
while ($null -ne ($line = [Console]::In.ReadLine())) {
    $parts = $line.Trim().Split(' ')
    $cmd = $parts[0]
    try {
        if ($cmd -eq 'get') {
            [Console]::Out.WriteLine("OK " + [SonoraWinVol]::ReadState())
        } elseif ($cmd -eq 'set' -and $parts.Length -ge 2) {
            $val = [single]::Parse($parts[1], [System.Globalization.CultureInfo]::InvariantCulture)
            [SonoraWinVol]::SetLevel($val)
            [Console]::Out.WriteLine("OK " + [SonoraWinVol]::ReadState())
        } elseif ($cmd -eq 'quit') {
            break
        } else {
            [Console]::Out.WriteLine("ERR bad_cmd")
        }
    } catch {
        [Console]::Out.WriteLine("ERR fail")
    }
    [Console]::Out.Flush()
}
`;

function createWindowsVolumeBridge(onExternalChange) {
  if (process.platform !== 'win32') {
    return {
      getVolume: async () => null,
      setVolume: async () => false,
      dispose: () => {},
    };
  }

  let proc = null;
  let ready = false;
  let disposed = false;
  let buffer = '';
  let lastKnown = null;
  let lastAppSetAt = 0;
  const ECHO_GUARD_MS = 350;
  const queue = [];

  function flushWaiters(value) {
    while (queue.length > 0) {
      const waiter = queue.shift();
      waiter.resolve(value);
    }
  }

  function start() {
    if (proc || disposed) return;
    try {
      const encoded = Buffer.from(PS_SCRIPT, 'utf16le').toString('base64');
      proc = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
        {windowsHide: true, stdio: ['pipe', 'pipe', 'ignore']}
      );
    } catch {
      proc = null;
      return;
    }

    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (chunk) => {
      buffer += chunk;
      let nl;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line) continue;
        if (line === 'READY') {
          ready = true;
          continue;
        }
        const waiter = queue.shift();
        if (!waiter) continue;
        if (line.startsWith('OK ')) {
          const toks = line.slice(3).trim().split(' ');
          const rawVol = parseFloat(toks[0]);
          const muted = toks[1] === '1';
          if (Number.isFinite(rawVol)) {
            const eff = muted ? 0 : Math.min(1, Math.max(0, rawVol));
            waiter.resolve(eff);
            continue;
          }
        }
        waiter.resolve(null);
      }
    });

    proc.on('exit', () => {
      proc = null;
      ready = false;
      flushWaiters(null);
    });
    proc.on('error', () => {
      proc = null;
      ready = false;
      flushWaiters(null);
    });
  }

  function send(cmd) {
    if (disposed) return Promise.resolve(null);
    if (!proc) start();
    if (!proc || !proc.stdin || !proc.stdin.writable) return Promise.resolve(null);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        const idx = queue.findIndex((q) => q.resolve === resolve);
        if (idx >= 0) queue.splice(idx, 1);
        resolve(null);
      }, 2500);
      queue.push({
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
      });
      try {
        proc.stdin.write(`${cmd}\n`);
      } catch {
        clearTimeout(timer);
        const idx = queue.findIndex((q) => q.resolve === resolve);
        if (idx >= 0) queue.splice(idx, 1);
        resolve(null);
      }
    });
  }

  start();

  const pollTimer = setInterval(async () => {
    if (disposed || !ready || queue.length > 0) return;
    const vol = await send('get');
    if (vol === null) return;
    if (Date.now() - lastAppSetAt < ECHO_GUARD_MS) {
      lastKnown = vol;
      return;
    }
    if (lastKnown === null || Math.abs(vol - lastKnown) >= 0.005) {
      const hadPrev = lastKnown !== null;
      lastKnown = vol;
      if (hadPrev && typeof onExternalChange === 'function') {
        onExternalChange(vol);
      }
    }
  }, 400);

  return {
    getVolume: async () => {
      const vol = await send('get');
      if (vol !== null) lastKnown = vol;
      return vol;
    },
    setVolume: async (vol) => {
      const clamped = Math.min(1, Math.max(0, Number.isFinite(vol) ? vol : 0));
      lastAppSetAt = Date.now();
      lastKnown = clamped;
      const result = await send(`set ${clamped.toFixed(3)}`);
      if (result !== null) lastKnown = result;
      return result !== null;
    },
    dispose: () => {
      disposed = true;
      clearInterval(pollTimer);
      flushWaiters(null);
      if (proc) {
        try {
          proc.stdin.write('quit\n');
          proc.stdin.end();
        } catch {}
        try {
          proc.kill();
        } catch {}
        proc = null;
      }
    },
  };
}

module.exports = {createWindowsVolumeBridge};
