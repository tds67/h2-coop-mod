import { spawn, execFile, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, openSync, readSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { modFolder, openBridge } from './bridge.mjs';
import { hostLobby, joinLobby, makeCredentials } from './lobby.mjs';
import { isTailnetIp, parseInvite, MENU_MS } from './protocol.mjs';

const shell = 'powershell.exe';
const runFile = promisify(execFile);
const shellFlags = ['-NoProfile', '-NonInteractive', '-Command'];

function clipboardCommand(command, input) {
  return execFileSync(shell, [...shellFlags, command], {
    input, encoding: 'utf8', timeout: 4000, maxBuffer: 4096, windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore'],
  }).trim();
}

const windowsClipboard = {
  read: () => clipboardCommand('Get-Clipboard -Raw'),
  write: value => clipboardCommand('Set-Clipboard -Value ([Console]::In.ReadToEnd())', value),
};

function readRequest(path) {
  let file;
  try {
    file = openSync(path, 'r');
    const bytes = Buffer.alloc(512);
    const length = readSync(file, bytes);
    return length < bytes.length ? JSON.parse(bytes.toString('utf8', 0, length)) : null;
  } catch (error) {
    if (error instanceof SyntaxError || ['ENOENT', 'EACCES', 'EPERM', 'EBUSY'].includes(error.code)) return null;
    throw error;
  } finally {
    if (file !== undefined) closeSync(file);
  }
}

export async function openMenuService(root, mode, {
  address, claim, release, clipboard = windowsClipboard, port, newCredentials = makeCredentials,
  deviceAddress = isTailnetIp, decodeInvite = parseInvite, launchLocal,
}) {
  const bridge = await openBridge(root, mode);
  const directory = join(modFolder(root, mode), 'tds67_coop');
  const statusPath = join(directory, 'control.json');
  const temporary = join(directory, 'control.tmp');
  const requestPath = join(directory, 'control-request.json');
  const nonce = randomBytes(16).toString('hex');
  let lobby;
  let role = 'idle';
  let ready = false;
  let lastRequest;
  let menuError = false;
  let message = '';
  let busy = false;
  let closed = false;
  let local;

  function publish() {
    if (closed) return;
    try {
      writeFileSync(temporary, JSON.stringify({
        nonce, mode, role, message, ready, ticket: String(Date.now()),
        lobby: lobby?.status() ?? null, invites: lobby?.pendingInvites?.() ?? [],
      }));
      renameSync(temporary, statusPath);
    } catch (error) {
      if (!['EACCES', 'EPERM', 'EBUSY'].includes(error.code)) throw error;
    }
  }

  function leave() {
    const previous = lobby;
    const previousLocal = local;
    lobby = undefined;
    local = undefined;
    previous?.close();
    previousLocal?.stop();
    role = 'idle';
    ready = false;
    release(mode);
    bridge.publish({ started: false });
  }

  async function perform(command, value) {
    if (command === 'local') {
      if (!launchLocal || role !== 'idle') throw new Error('Close the active lobby before starting local co-op.');
      claim(mode);
      role = 'local';
      message = 'Preparing local player windows…';
      publish();
      try {
        const session = await launchLocal(mode, value);
        if (closed) session.stop();
        else local = session;
        session.done.then(reason => {
          if (local !== session) return;
          local = undefined;
          leave();
          message = reason;
        }).catch(error => {
          if (local !== session) return;
          local = undefined;
          leave();
          message = error.message;
        });
        return 'Local co-op started. Player 1 uses keyboard and mouse.';
      } catch (error) {
        leave();
        throw error;
      }
    }
    if (command === 'copy') {
      clipboard.write(address());
      return 'Your Tailscale IP was copied.';
    }
    if (command === 'leave') {
      leave();
      return 'Lobby closed on this PC.';
    }
    if (command === 'host' || command === 'join') {
      if (role !== 'idle') throw new Error('Leave the current lobby first.');
      const ip = address();
      const invitation = command === 'join' ? decodeInvite(clipboard.read()) : null;
      if (invitation && invitation.mode !== mode) throw new Error('Open the game mode named in the invite.');
      claim(mode);
      role = command;
      try {
        if (role === 'host') {
          const hosted = await hostLobby({
            address: ip, port, mode, credentials: newCredentials(), sample: bridge.sample, publish: bridge.publish,
            onError(error) { message = error.message; leave(); },
          });
          if (closed || role !== 'host') hosted.close();
          else lobby = hosted;
          return 'Private lobby created.';
        }
        let joined = false;
        let incomingWasStarted = false;
        const incoming = joinLobby({
          address: ip, invitation, port, sample: bridge.sample,
          publish(snapshot) {
            if (lobby !== incoming) return;
            if (!joined) message = 'Joined. Open Lobby controls and select Ready.';
            if (snapshot.started && !incomingWasStarted) {
              message = snapshot.combat ? 'Choose Load shared map in Lobby controls.' : 'Choose the same mission as the host.';
            }
            joined = true;
            incomingWasStarted = snapshot.started;
            bridge.publish(snapshot);
          },
          onClose(reason) {
            if (lobby !== incoming) return;
            leave();
            message = reason;
          },
        });
        lobby = incoming;
        return 'Connecting to the host…';
      } catch (error) {
        leave();
        throw error;
      }
    }

    if (role === 'join' && lobby && (command === 'ready' || command === 'unready') && !lobby.status()?.started) {
      ready = command === 'ready';
      lobby.setReady(ready);
      return ready ? 'You are ready.' : 'Your ready status was cleared.';
    }
    if (role !== 'host' || !lobby) throw new Error('Open a host lobby to use that option.');
    if (command === 'invite' || command === 'revoke') {
      const input = value ?? clipboard.read();
      const ip = typeof input === 'string' ? input.trim() : '';
      if (!deviceAddress(ip)) throw new Error('Copy the guest’s Tailscale IPv4 address first.');
      if (command === 'revoke') {
        const removed = lobby.revoke(ip);
        return removed ? 'Invite revoked.' : 'No pending invite for that address.';
      }
      const code = lobby.invite(ip);
      try { clipboard.write(code); } catch (error) {
        lobby.revoke(ip);
        throw error;
      }
      return 'Private invite copied. It expires after 10 minutes or first use.';
    }
    if (command === 'kick' && Number.isInteger(value) && value > 1 && value <= 4) {
      return lobby.kick(value) ? 'Guest removed.' : 'That guest has already left.';
    }
    if (command === 'start' || command === 'combat') {
      lobby.start(command === 'combat' ? value ?? true : false);
      return command === 'combat' ? 'Select Load shared map when you are ready.' : 'Load the same mission on each PC.';
    }
    if (command === 'end') {
      lobby.end();
      return 'Shared round ended.';
    }
    throw new Error('This lobby option is unavailable.');
  }

  // Don't leave the bridge locked if the first menu write fails.
  try {
    publish();
  } catch (error) {
    bridge.close();
    throw error;
  }
  const timer = setInterval(async () => {
    if (busy || closed) return;
    try {
      const request = readRequest(requestPath);
      const now = Date.now();
      const stamp = typeof request?.ticket === 'string' && /^\d{13}$/.test(request.ticket) ? Number(request.ticket) : 0;
      if (request?.nonce === nonce && now - stamp >= 0 && now - stamp < 8000 &&
          typeof request.id === 'string' && /^\d{13}_\d{3}$/.test(request.id) &&
          request.id.startsWith(`${request.ticket}_`) &&
          request.id !== lastRequest &&
          typeof request.command === 'string') {
        lastRequest = request.id;
        busy = true;
        try { message = await perform(request.command, request.value); } catch (error) { message = error.message; }
      }
      publish();
      menuError = false;
    } catch (error) {
      // Keep the game running and retry on the next menu tick.
      if (!closed && !menuError) console.error('Cannot update the co-op menu. Check the game folder and disk space.', error.code);
      menuError = true;
    } finally {
      busy = false;
    }
  }, MENU_MS);

  return {
    close() {
      if (closed) return;
      closed = true;
      clearInterval(timer);
      leave();
      bridge.close();
      for (const path of [statusPath, temporary, requestPath]) {
        try { rmSync(path, { force: true }); } catch (error) {
          if (!['EACCES', 'EPERM', 'EBUSY'].includes(error.code)) throw error;
        }
      }
    },
  };
}

export function launchGame(root) {
  return spawn(join(root, 'h2-mod.exe'), ['-singleplayer'], { cwd: root, stdio: 'ignore', windowsHide: false });
}

export async function gameIsRunning(root) {
  return (await findGame(root)) !== 0;
}

async function listGames() {
  const { stdout } = await runFile(shell, [...shellFlags,
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; ' +
    'Get-Process -Name h2-mod -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Id)|$($_.Path)" }; exit 0'],
  { encoding: 'utf8', signal: AbortSignal.timeout(15000), windowsHide: true });
  return stdout;
}

export async function findGame(root, scan = listGames) {
  // PowerShell can start slowly on Windows. Keep lobby updates running and
  // never treat a timed-out check as permission to open a second game.
  let output;
  try {
    output = await scan();
  } catch (error) {
    if (error.code !== 'ABORT_ERR') throw error;
    output = await scan();
  }
  const target = join(root, 'h2-mod.exe').toLowerCase();
  for (const line of output.split(/\r?\n/)) {
    const [id, path] = line.split('|');
    if (path?.trim().toLowerCase() === target && Number.isSafeInteger(Number(id)) && Number(id) > 0) return Number(id);
  }
  return 0;
}
