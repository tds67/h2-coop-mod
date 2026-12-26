import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import {
  closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, realpathSync,
  renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import {
  copyPosition, modName, validDamage, validEnemies, validFrame, validHelp, validLife, validPit, validPosition, validShot, validWave,
} from './protocol.mjs';

const FRESH_SECONDS = 2;
export const RELEASE = JSON.parse(readFileSync(new URL('../h2/campaign-info.json', import.meta.url), 'utf8')).version;
const SCRIPT = 'tds67_coop';
const CREDIT = 'H2 Private Co-op by tds67 / diamondtds';
const UPSTREAM_FILES = Object.freeze({
  campaign: [],
  specops: ['info.json', 'maps/_specialops.gsc', 'zone/so_killspree_trainer.ff'],
  survival: ['info.json', 'maps/_so_survival.gsc', 'zone/so_survival_estate.ff'],
});

export function gameFolder(directory) {
  const root = realpathSync(resolve(directory));
  if (!existsSync(join(root, 'h2-mod.exe'))) throw new Error('Choose the game folder containing h2-mod.exe.');
  return root;
}

export function modFolder(root, mode) {
  const folder = join(root, 'mods', modName(mode));
  const missing = UPSTREAM_FILES[mode].find(file => !existsSync(join(folder, file)));
  if (missing) throw new Error(`Install the upstream ${mode} mod first. Missing ${join(folder, missing)}`);
  return folder;
}

function scriptPath(folder, directory = 'scripts') {
  return join(folder, directory, SCRIPT, '__init__.lua');
}

function bridgeFiles(folder, mode) {
  return [
    ...(mode === 'campaign' ? [{ path: ['info.json'], source: 'campaign-info.json' }] : []),
    { path: ['scripts', SCRIPT, 'combat.lua'], source: 'combat.lua' },
    { path: ['scripts', SCRIPT, 'pit.lua'], source: 'pit.lua' },
    { path: ['scripts', SCRIPT, 'threats.lua'], source: 'threats.lua' },
    { path: ['scripts', SCRIPT, 'team.lua'], source: 'team.lua' },
    { path: ['scripts', SCRIPT, 'movement.lua'], source: 'movement.lua' },
    { path: ['scripts', SCRIPT, 'avatars.lua'], source: 'avatars.lua' },
    { path: ['scripts', 'tds67_coop_pose.gsc'], source: 'tds67_coop_pose.gsc' },
    { path: ['scripts', SCRIPT, '__init__.lua'], source: '__init__.lua' },
    { path: ['ui_scripts', SCRIPT, '__init__.lua'], source: 'menu.lua' },
    { path: ['..', '..', 'ui_scripts', 'tds67_coop_main', '__init__.lua'], source: 'frontdoor.lua' },
  ].map(({ path, source }) => ({
    target: join(folder, ...path),
    marker: source === 'campaign-info.json' ? '{"name":"Campaign Co-op","author":"tds67 / diamondtds"' :
      `${source.endsWith('.gsc') ? '//' : '--'} ${CREDIT}`,
    contents: readFileSync(new URL(`../h2/${source}`, import.meta.url), 'utf8')
      .replace('"__MODE__"', JSON.stringify(mode))
      .replace('"__RELEASE__"', JSON.stringify(RELEASE)),
  }));
}

export function checkBridge(root, mode) {
  const folder = modFolder(root, mode);
  for (const { target, contents } of bridgeFiles(folder, mode)) {
    if (!existsSync(target) || readFileSync(target, 'utf8') !== contents) {
      throw new Error(`The ${mode} bridge needs an update. Close H2 and run the install command. Check ${target}`);
    }
  }
  return folder;
}

export function installBridge(root, mode) {
  const folder = modFolder(root, mode);
  const scripts = bridgeFiles(folder, mode);
  for (const { target, marker } of scripts) {
    if (existsSync(target) && !readFileSync(target, 'utf8').startsWith(marker)) {
      throw new Error(`A different script already exists at ${target}`);
    }
  }
  const staged = new Map();
  try {
    for (const { target, contents } of scripts) {
      mkdirSync(dirname(target), { recursive: true });
      const temporary = `${target}.tds67-${randomBytes(8).toString('hex')}.tmp`;
      staged.set(temporary, target);
      writeFileSync(temporary, contents, { encoding: 'utf8', flag: 'wx' });
    }
    for (const [temporary, target] of staged) {
      renameSync(temporary, target);
      staged.delete(temporary);
    }
  } finally {
    for (const temporary of staged.keys()) rmSync(temporary, { force: true });
  }
  return scriptPath(folder);
}

function seconds() {
  return Math.floor(Date.now() / 1000);
}

function readSmallFile(path, bytes) {
  let file;
  try {
    file = openSync(path, 'r');
    const size = readSync(file, bytes);
    return size < bytes.length ? bytes.toString('utf8', 0, size) : null;
  } catch (error) {
    if (['ENOENT', 'EACCES', 'EPERM', 'EBUSY'].includes(error.code)) return null;
    throw error;
  } finally {
    if (file !== undefined) closeSync(file);
  }
}

export async function openBridge(root, mode) {
  if (process.platform !== 'win32') throw new Error('The H2 game bridge requires Windows.');
  const folder = checkBridge(root, mode);

  // Windows releases this named pipe when the companion exits, including after a crash.
  const id = createHash('sha256').update(folder.toLowerCase()).digest('hex');
  const lock = createServer(socket => socket.destroy());
  const lockPath = `\\\\.\\pipe\\tds67-h2-coop-${id}`;
  lock.listen(lockPath);
  try {
    await once(lock, 'listening');
  } catch (error) {
    if (error.code === 'EADDRINUSE') throw new Error(`Another companion is already running for ${mode} in this installation.`);
    throw error;
  }

  const directory = join(folder, SCRIPT);
  const status = join(directory, 'lobby.json');
  const temporary = join(directory, 'lobby.tmp');
  const positionFile = join(directory, 'position.json');
  const menuFile = join(directory, 'menu.txt');
  let nonce = randomBytes(16).toString('hex');
  const positionBytes = Buffer.alloc(4096);
  const menuBytes = Buffer.alloc(128);
  let lastState;
  let lastSample;
  let lastRead = -Infinity;
  let lastAction;
  let notice;
  let noticeUntil = 0;
  let closed = false;

  function publish(snapshot) {
    if (closed) return;
    // The menu keeps this bridge open between lobbies. Retire the last
    // round's ID before H2 can send its final score to a new lobby.
    if (lastState?.started && !snapshot.started) {
      nonce = randomBytes(16).toString('hex');
      noticeUntil = 0;
      lastAction = undefined;
    }
    lastState = snapshot;
    if (!snapshot.started || snapshot.result) lastSample = undefined;
    try {
      writeFileSync(temporary, JSON.stringify({
        ...snapshot, nonce, time: seconds(), notice: performance.now() < noticeUntil ? notice : null,
      }));
      renameSync(temporary, status);
    } catch (error) {
      // Windows can briefly deny replacement while H2 is reading. The next tick retries it.
      if (!['EACCES', 'EPERM', 'EBUSY'].includes(error.code)) throw error;
    }
  }

  try {
    mkdirSync(directory, { recursive: true });
    rmSync(positionFile, { force: true });
    publish({ started: false });
  } catch (error) {
    lock.close();
    throw error;
  }

  return {
    publish,
    sample() {
      if (!lastState?.started || lastState.result || closed) return null;
      // H2 truncates the file before writing. Keep the old frame number on a
      // partial read so a missed tick cannot count as a new shot or revive.
      const missedRead = () => performance.now() - lastRead < 110 ? lastSample ?? null : null;
      try {
        const contents = readSmallFile(positionFile, positionBytes);
        if (!contents) return missedRead();
        const sample = JSON.parse(contents);
        const age = seconds() - sample?.time;
        if (sample?.nonce !== nonce || !Number.isInteger(sample.time) || age < 0 || age > FRESH_SECONDS ||
            !validPosition(sample.position ?? null)) {
          lastSample = undefined;
          return null;
        }
        lastRead = performance.now();
        lastSample = {
          position: copyPosition(sample.position ?? null),
          wave: mode === 'survival' && validWave(sample.wave) ? sample.wave : null,
          ...(validFrame(sample.frame) && validHelp(sample.help, mode) ? { frame: sample.frame, help: sample.help } : {}),
          ...(validShot(sample.shot) ? { shot: sample.shot } : {}),
          ...(validLife(sample.life) ? { life: sample.life } : {}),
          ...(sample.buy === true ? { buy: true } : {}),
          ...(mode === 'survival' && validFrame(sample.paid) ? { paid: sample.paid } : {}),
          ...(mode === 'survival' && validFrame(sample.cash) ? { cash: sample.cash } : {}),
          ...(mode === 'campaign' && validFrame(sample.checkpoint) ? { checkpoint: sample.checkpoint } : {}),
          ...(typeof sample.combatReady === 'boolean' ? { combatReady: sample.combatReady } : {}),
          ...(sample.finished === true ? { finished: true } : {}),
          ...(mode !== 'survival' && validPit(sample.pit) ? { pit: sample.pit } : {}),
          ...(mode === 'survival' && validEnemies(sample.enemies) ? { enemies: sample.enemies } : {}),
          ...(Array.isArray(sample.hits) && sample.hits.length <= 3 ? { hits: sample.hits } : {}),
          ...(mode === 'survival' && Array.isArray(sample.damage) && sample.damage.length <= 3 &&
            sample.damage.every(validDamage) ? { damage: sample.damage } : {}),
        };
        return lastSample;
      } catch (error) {
        if (error instanceof SyntaxError) return missedRead();
        throw error;
      }
    },
    takeAction() {
      if (closed) return null;
      const content = readSmallFile(menuFile, menuBytes);
      if (!content || content === lastAction) return null;
      const command = /^([a-f0-9]{32}) (start|combat|ready|unready) [0-9]{1,24}\n$/.exec(content);
      if (!command || command[1] !== nonce) return null;
      lastAction = content;
      return command[2];
    },
    notice(message) {
      notice = message;
      noticeUntil = performance.now() + 5000;
    },
    close() {
      if (closed) return;
      closed = true;
      try {
        for (const path of [status, temporary, positionFile, menuFile]) {
          try { rmSync(path, { force: true }); } catch (error) {
            if (!['EACCES', 'EPERM', 'EBUSY'].includes(error.code)) throw error;
          }
        }
      } finally {
        lock.close();
      }
    },
  };
}
