import { execFile, execFileSync, spawn } from 'node:child_process';
import {
  copyFileSync, cpSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync,
  rmdirSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { checkBridge, installBridge, modFolder, openBridge } from './bridge.mjs';
import { hostLobby, joinLobby, makeCredentials } from './lobby.mjs';
import { modName, modeLimit, sharedMap } from './protocol.mjs';

const runFile = promisify(execFile);
const display = fileURLToPath(new URL('../native/local-display.exe', import.meta.url));
const adapter = fileURLToPath(new URL('../native/xinput9_1_0.dll', import.meta.url));
const localStart = new URL('../h2/local-start.lua', import.meta.url);
const LOOPBACK = '127.0.0.1';
const baseBinaries = [
  'h2-mod.exe', 'MW2CR.exe', 'h2_sp_patched.exe', 'amd_ags_x64.dll', 'bink2w64.dll',
  'ControllerManager.dll', 'd3dcompiler_46.dll', 'd3dcompiler_47.dll', 'oo2core_5_win64.dll',
  'UpdateDLLWrapper.dll', 'vcomp110.dll', 'vstdlib_s.dll', 'XGamepad.dll', 'nvToolsExt64_1.dll',
];

export function connectedControllers() {
  if (!existsSync(adapter) || !existsSync(display)) {
    throw new Error('Missing local play files. Extract the whole ZIP, including the native folder.');
  }
  return JSON.parse(execFileSync(display, ['devices'], { encoding: 'utf8', windowsHide: true, timeout: 5000 }));
}

export function seatInputs(mode, count, controllers) {
  if (!Number.isInteger(count) || count < 2 || count > modeLimit(mode)) {
    throw new Error(`Choose between 2 and ${modeLimit(mode)} players for this mode.`);
  }
  const unique = [...new Set(controllers.filter(slot => Number.isInteger(slot) && slot >= 0 && slot < 4))];
  if (unique.length < count - 1) {
    throw new Error(`Connect ${count - 1} XInput controller${count === 2 ? '' : 's'} for ${count} players. Player 1 uses keyboard and mouse.`);
  }
  return ['keyboard', ...unique.slice(0, count - 1).map(String)];
}

function prepareSeat(root, directory, mode, map, input, junctions) {
  mkdirSync(directory);
  function attach(source, target) {
    if (!existsSync(source)) return;
    symlinkSync(realpathSync(source), target, 'junction');
    junctions.push(target);
  }
  for (const name of ['.battle.net', 'Data', 'main', 'zone_source']) attach(join(root, name), join(directory, name));
  for (const name of baseBinaries) {
    if (existsSync(join(root, name))) linkSync(join(root, name), join(directory, name));
  }
  for (const name of ['.build.info', '.patch.result', '.product.db', 'Launcher.db']) {
    if (existsSync(join(root, name))) copyFileSync(join(root, name), join(directory, name));
  }
  copyFileSync(adapter, join(directory, 'xinput9_1_0.dll'));

  const original = modFolder(root, mode);
  const mod = join(directory, 'mods', modName(mode));
  mkdirSync(mod, { recursive: true });
  for (const name of ['aitype', 'animscripts', 'common', 'common_scripts', 'maps', 'sound', 'vehicle_scripts', 'video', 'zone']) {
    attach(join(original, name), join(mod, name));
  }
  for (const name of ['scripts', 'ui_scripts']) cpSync(join(original, name), join(mod, name), { recursive: true });
  for (const name of ['info.json', 'zones.csv']) {
    if (existsSync(join(original, name))) copyFileSync(join(original, name), join(mod, name));
  }
  installBridge(directory, mode);

  const configFolder = join(directory, 'players2', 'h2-mod');
  mkdirSync(configFolder, { recursive: true });
  const configPath = join(root, 'players2', 'h2-mod', 'config.cfg');
  let config = existsSync(configPath) ? readFileSync(configPath, 'utf8') : '';
  for (const [name, value] of Object.entries({
    cg_auto_update: '0', com_maxfps: '60', r_displayMode: 'windowed', r_fullscreen: '0',
    r_mode: '1280x800', cl_disableMapMovies: '1',
  })) {
    config = config.replace(new RegExp(`^seta ${name} "[^"]*"\\r?$\\n?`, 'gm'), '');
    config += `\nseta ${name} "${value}"\n`;
  }
  writeFileSync(join(configFolder, 'config.cfg'), config);
  if (existsSync(join(root, 'players2', 'h2-mod', 'keys.cfg'))) {
    copyFileSync(join(root, 'players2', 'h2-mod', 'keys.cfg'), join(configFolder, 'keys.cfg'));
  }
  const preferences = join(root, 'players2', 'h2-mod', 'settings_c.zip.h2');
  if (existsSync(preferences)) copyFileSync(preferences, join(configFolder, 'settings_c.zip.h2'));
  const startup = join(directory, 'ui_scripts', 'tds67_local_start');
  mkdirSync(startup, { recursive: true });
  copyFileSync(localStart, join(startup, '__init__.lua'));
  const runtime = join(mod, 'tds67_coop');
  mkdirSync(runtime, { recursive: true });
  writeFileSync(join(runtime, 'local-session.json'), JSON.stringify({
    mode, map, input: input === 'keyboard' ? 'keyboard' : 'controller',
  }));
  return mod;
}

function ownedWorkspace(root, directory) {
  return resolve(directory, '..') === root && realpathSync(directory) === directory &&
    basename(directory).startsWith('.tds67-local-');
}

function runNative(args, options = {}) {
  return runFile(display, args.map(String), { windowsHide: true, timeout: 32000, ...options });
}

export async function startLocalSession(root, mode, { players, map: selected, launcher = 0 }) {
  checkBridge(root, mode);
  const controllers = connectedControllers();
  const inputs = seatInputs(mode, players, controllers);
  const map = selected === false ? undefined : sharedMap(mode, selected ?? true);
  if (selected !== false && !map) throw new Error('Choose a supported local co-op map.');

  root = realpathSync(root);
  const workspace = mkdtempSync(join(root, '.tds67-local-'));
  const junctions = [];
  const games = [];
  const gameExits = [];
  const bridges = [];
  const guests = [];
  let host;
  let cleanup;
  let stopRequested;
  let finish;
  const stopped = new Promise(resolveStop => { finish = resolveStop; });

  function stop(reason) {
    if (!stopRequested) {
      stopRequested = reason ?? 'Local co-op closed.';
      finish(stopRequested);
    }
  }

  async function close() {
    cleanup ??= (async () => {
      for (const guest of guests) guest.close();
      host?.close();
      for (const bridge of bridges) bridge.close();
      for (const child of games) {
        if (child.exitCode === null && child.signalCode === null) child.kill();
      }
      await Promise.race([Promise.all(gameExits), delay(4000, undefined, { ref: false })]);
      if (launcher) await runNative(['restore', launcher]).catch(() => {});
      if (games.some(child => child.pid && child.exitCode === null && child.signalCode === null)) return;
      if (!ownedWorkspace(root, workspace)) throw new Error('The local co-op workspace could not be verified for cleanup.');
      for (const path of junctions) {
        if (!path.startsWith(workspace + '\\') || !lstatSync(path).isSymbolicLink()) {
          throw new Error('An unexpected folder was found in the local co-op workspace.');
        }
        rmdirSync(path);
      }
      rmSync(workspace, { recursive: true, force: false });
    })();
    return cleanup;
  }

  try {
    for (let index = 0; index < inputs.length; index++) {
      const directory = join(workspace, `player-${index + 1}`);
      prepareSeat(root, directory, mode, map, inputs[index], junctions);
      bridges.push(await openBridge(directory, mode));
    }
    host = await hostLobby({
      address: LOOPBACK, port: 0, mode, credentials: makeCredentials(),
      sample: bridges[0].sample, publish: bridges[0].publish,
      onError(error) { stop(error.message); },
    });
    for (let index = 1; index < inputs.length; index++) {
      const address = `127.0.0.${index + 1}`;
      const [, server, kind, fingerprint, token] = host.invite(address).split('/');
      const guest = joinLobby({
        address, invitation: { host: server, mode: kind, fingerprint, token }, port: host.port,
        sample: bridges[index].sample, publish: bridges[index].publish,
        onClose(reason) { stop(reason); },
      });
      guests.push(guest);
      guest.setReady(true);
    }
    const deadline = Date.now() + 8000;
    for (;;) {
      const roster = host.status().players;
      if (roster.length === players && roster.every(player => player.ready)) break;
      if (stopRequested) throw new Error(stopRequested);
      if (Date.now() >= deadline) throw new Error('Local players did not connect.');
      await delay(50);
    }
    host.start(map ?? false);
    for (let index = 0; index < inputs.length; index++) {
      const directory = join(workspace, `player-${index + 1}`);
      const child = spawn(join(directory, 'h2-mod.exe'), ['-singleplayer', '-mod', `mods/${modName(mode)}`], {
        cwd: directory, stdio: 'ignore', windowsHide: false,
        env: { ...process.env, TDS67_COOP_PAD: inputs[index] },
      });
      games.push(child);
      gameExits.push(new Promise(done => {
        child.once('exit', () => { stop(`Local player ${index + 1} closed the game.`); done(); });
        child.once('error', error => { stop(error.message); done(); });
      }));
    }
    const arranging = new AbortController();
    const arrangement = runNative(['tile', launcher, ...games.map(child => child.pid)], {
      signal: arranging.signal,
    }).catch(error => {
      if (!stopRequested) stop(error.stderr?.trim() || 'The local windows could not be arranged.');
    });
    const done = stopped.then(async reason => {
      arranging.abort();
      await arrangement;
      await close();
      return reason;
    });
    return { stop, done, windowIds: games.map(child => child.pid) };
  } catch (error) {
    await close();
    throw error;
  }
}
