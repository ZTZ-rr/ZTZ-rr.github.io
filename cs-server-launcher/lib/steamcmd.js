'use strict';

const fsp = require('fs').promises;
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { ensureDir, exists, formatBytes } = require('./util');

const STEAMCMD_URLS = {
  win32: 'https://steamcdn-a.akamaihd.net/client/installer/steamcmd.zip',
  linux: 'https://steamcdn-a.akamaihd.net/client/installer/steamcmd_linux.tar.gz',
};

function steamCmdExe(baseDir) {
  return path.join(baseDir, process.platform === 'win32' ? 'steamcmd.exe' : 'steamcmd.sh');
}

function runCommand(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true, ...options });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (d) => (stdout += d));
    child.stderr?.on('data', (d) => (stderr += d));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${command} exited with code ${code}: ${(stderr || stdout).slice(-2000)}`));
    });
  });
}

async function downloadFile(url, dest, onLog = () => {}) {
  onLog(`Downloading ${url}`);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status} ${res.statusText}`);
  const buffer = Buffer.from(await res.arrayBuffer());
  await fsp.writeFile(dest, buffer);
  onLog(`Downloaded ${formatBytes(buffer.length)}`);
}

async function extractArchive(archive, destination) {
  if (process.platform === 'win32') {
    if (archive.toLowerCase().endsWith('.zip')) {
      const psQuote = (s) => `'${String(s).replace(/'/g, "''")}'`;
      try {
        await runCommand('powershell.exe', [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `Expand-Archive -LiteralPath ${psQuote(archive)} -DestinationPath ${psQuote(destination)} -Force`,
        ]);
        return;
      } catch {
        // Fall back to tar (Windows 10+ ships bsdtar, which reads zip files).
      }
    }
    await runCommand('tar', ['-xf', archive, '-C', destination]);
    return;
  }
  await runCommand('tar', ['-xzf', archive, '-C', destination]);
}

/**
 * Download and unpack SteamCMD on first use.
 * Returns { exe, fresh }.
 */
async function ensureSteamCmd(baseDir, onLog = () => {}) {
  const exe = steamCmdExe(baseDir);
  if (await exists(exe)) return { exe, fresh: false };
  await ensureDir(baseDir);
  const url = STEAMCMD_URLS[process.platform === 'win32' ? 'win32' : 'linux'];
  const archive = path.join(baseDir, process.platform === 'win32' ? 'steamcmd.zip' : 'steamcmd_linux.tar.gz');
  await downloadFile(url, archive, onLog);
  onLog('Extracting SteamCMD...');
  await extractArchive(archive, baseDir);
  await fsp.rm(archive, { force: true });
  if (!(await exists(exe))) {
    throw new Error('SteamCMD was downloaded but the executable was not found after extraction.');
  }
  return { exe, fresh: true };
}

function steamCmdArgsFor(profile, game) {
  const s = profile.settings || {};
  const args = ['+force_install_dir', profile.installDir];
  const login = (s.steamLogin || 'anonymous').trim() || 'anonymous';
  args.push('+login', login);
  if (game.appSetConfig && game.appSetConfig.length) {
    args.push('+app_set_config', ...game.appSetConfig);
  }
  const appId = String(s.customAppId || game.appId || '').trim();
  if (!/^\d+$/.test(appId)) throw new Error('This server has no valid SteamCMD app id. Set one in Settings.');
  args.push('+app_update', appId, 'validate', '+quit');
  return args;
}

function pipeLines(stream, onLine) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString();
    let index;
    while ((index = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, index).replace(/\r$/, '');
      buffer = buffer.slice(index + 1);
      if (line.trim()) onLine(line);
    }
  });
  stream.on('end', () => {
    if (buffer.trim()) onLine(buffer.trim());
  });
}

function killTree(child) {
  if (!child || child.killed) return;
  if (process.platform === 'win32' && child.pid) {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
  } else {
    try {
      child.kill('SIGTERM');
    } catch {
      /* ignore */
    }
  }
}

function runSteamCmd(exe, args, { onLog = () => {}, signal } = {}) {
  return new Promise((resolve, reject) => {
    onLog(`> steamcmd ${args.join(' ')}`);
    const child = spawn(exe, args, { cwd: path.dirname(exe), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    pipeLines(child.stdout, onLog);
    pipeLines(child.stderr, onLog);
    let aborted = false;
    const onAbort = () => {
      aborted = true;
      onLog('Cancelling SteamCMD...');
      killTree(child);
    };
    if (signal) {
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
    child.on('error', reject);
    child.on('close', (code) => {
      if (signal) signal.removeEventListener('abort', onAbort);
      if (aborted) reject(new Error('Cancelled'));
      else resolve(code);
    });
  });
}

/**
 * Install or update a server with SteamCMD.
 * Streams output through onLog. Returns { success }.
 */
async function installServer({ profile, game, steamcmdDir, onLog = () => {}, signal }) {
  const { exe, fresh } = await ensureSteamCmd(steamcmdDir, onLog);
  await ensureDir(profile.installDir);

  if (fresh) {
    onLog('First run: letting SteamCMD update itself...');
    await runSteamCmd(exe, ['+quit'], { onLog, signal });
  }

  const args = steamCmdArgsFor(profile, game);
  // HLDS app 90 is notorious for missing files after a single pass.
  const effectiveAppId = String(profile.settings?.customAppId || game.appId || '');
  const passes = effectiveAppId === '90' ? 2 : 1;
  let sawSuccess = false;
  for (let pass = 1; pass <= passes; pass++) {
    if (pass > 1) onLog(`--- SteamCMD verification pass ${pass}/${passes} ---`);
    let text = '';
    const code = await runSteamCmd(exe, args, {
      onLog: (line) => {
        text += line + '\n';
        onLog(line);
      },
      signal,
    });
    if (code !== 0) throw new Error(`SteamCMD exited with code ${code}`);
    if (/Success!\s+App\s+'[^']+'\s+fully installed/i.test(text) || /already up to date/i.test(text)) {
      sawSuccess = true;
    }
    if (/ERROR!|Failed to install|Invalid app id|No subscription/i.test(text)) {
      throw new Error('SteamCMD reported an error. See the log above.');
    }
  }
  if (!sawSuccess) {
    throw new Error('SteamCMD finished without confirming a successful install. Check the log above.');
  }
  return { success: true };
}

/** Quick check that a server looks installed (executable exists). */
async function isServerInstalled(paths) {
  return exists(paths.exePath);
}

module.exports = {
  STEAMCMD_URLS,
  steamCmdExe,
  ensureSteamCmd,
  steamCmdArgsFor,
  installServer,
  isServerInstalled,
  runSteamCmd,
  killTree,
  downloadFile,
  extractArchive,
};
