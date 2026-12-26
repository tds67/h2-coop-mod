import { isIPv4 } from 'node:net';

export const VERSION = 8;
export const PORT = 42174;
export const MODES = Object.freeze({ campaign: 2, specops: 2, survival: 4 });
export const MENU_MS = 200;
export const SYNC_MS = 50;
export const TOKEN = /^[a-f0-9]{64}$/;
export const COMBAT_MAP = 'so_survival_estate';
export const PIT_MAP = 'so_killspree_trainer';
export const TRAINER_MAP = 'trainer';
export const SHARED_MAPS = Object.freeze({
  campaign: Object.freeze({ trainer: TRAINER_MAP }),
  specops: Object.freeze({ pit: PIT_MAP }),
  survival: Object.freeze({
    estate: COMBAT_MAP,
    favela: 'so_survival_favela_escape',
    backlot: 'so_survival_mp_backlot',
    broadcast: 'so_survival_mp_broadcast',
    carentan: 'so_survival_mp_carentan',
    crash: 'so_survival_mp_crash',
    vacant: 'so_survival_mp_vacant',
  }),
});
export const ROUND_RESULTS = Object.freeze({
  host_ended: 'The host ended the shared round.',
  host_finished: 'The host finished the shared round.',
  team_wiped: 'Everyone is down. The team lost.',
  partner_died: 'A player died. Spec Ops failed.',
});
const MAX_LINE = 4096;

function axis(value) {
  return Number.isInteger(value) && Math.abs(value) <= 1_000_000;
}

function validPose(pose) {
  return pose === undefined || (
    ['stand', 'crouch', 'prone'].includes(pose?.stance) &&
    ['move_f', 'move_b', 'move_l', 'move_r'].includes(pose.direction) &&
    ['none', 'pistol', 'rifle'].includes(pose.gear) &&
    (pose.weapon === undefined || validFrame(pose.weapon)) &&
    (pose.pitch === undefined || (Number.isInteger(pose.pitch) && Math.abs(pose.pitch) <= 90)) &&
    (pose.fire === undefined || validFrame(pose.fire)) &&
    (pose.melee === undefined || validFrame(pose.melee)) &&
    Number.isInteger(pose.speed) && pose.speed >= 0 && pose.speed <= 500
  );
}

export function modeLimit(mode) {
  return typeof mode === 'string' && Object.hasOwn(MODES, mode) ? MODES[mode] : 0;
}

export function modName(mode) {
  if (!modeLimit(mode)) throw new Error('Choose campaign, specops or survival.');
  return mode === 'campaign' ? 'tds67_campaign' : mode;
}

export function isTrainingMap(map) {
  return map === PIT_MAP || map === TRAINER_MAP;
}

export function sharedMap(mode, name) {
  const maps = Object.hasOwn(SHARED_MAPS, mode) ? SHARED_MAPS[mode] : undefined;
  if (!maps) return;
  if (name === true) return Object.values(maps)[0];
  if (typeof name !== 'string') return;
  if (Object.hasOwn(maps, name)) return maps[name];
  if (Object.values(maps).includes(name)) return name;
}

export function isTailnetIp(address) {
  if (typeof address !== 'string' || !isIPv4(address)) return false;
  const [first, second] = address.split('.').map(Number);
  return first === 100 && second >= 64 && second <= 127;
}

export function validPosition(position) {
  return position === null || (
    typeof position?.map === 'string' && /^[a-z0-9_]{1,64}$/.test(position.map) &&
    [position.x, position.y, position.z].every(axis) &&
    Number.isInteger(position.yaw) && position.yaw >= 0 && position.yaw < 360 &&
    (position.down === undefined || typeof position.down === 'boolean') &&
    (position.dead === undefined || (position.dead === true && position.down === true)) && validPose(position.pose)
  );
}

export function copyPosition(position) {
  if (position === null) return null;
  const { map, x, y, z, yaw, down = false } = position;
  const result = { map, x, y, z, yaw, down };
  if (position.dead === true) result.dead = true;
  if (!position.pose) return result;
  const { stance, direction, speed, gear, pitch, fire, melee } = position.pose;
  const pose = { stance, direction, speed, gear };
  if (position.pose.weapon !== undefined) pose.weapon = position.pose.weapon;
  if (pitch !== undefined) pose.pitch = pitch;
  if (fire !== undefined) pose.fire = fire;
  if (melee !== undefined) pose.melee = melee;
  return { ...result, pose };
}

export function validHelp(help, mode) {
  return Number.isInteger(help) && help >= 0 && (help === 0 || (mode !== 'specops' && help <= modeLimit(mode)));
}

export function validFrame(frame) {
  return Number.isInteger(frame) && frame >= 0 && frame <= 0x7fffffff;
}

export function validLife(life) {
  return typeof life === 'string' && /^[0-9]{1,12}_[0-9]{1,10}$/.test(life);
}

function validDamagePayload(damage) {
  return Array.isArray(damage) && damage.length === 4 && validLife(damage[1]) &&
    validFrame(damage[2]) && damage[2] > 0 &&
    Number.isInteger(damage[3]) && damage[3] >= 1 && damage[3] <= 2047;
}

export function validDamage(damage) {
  return validDamagePayload(damage) && [2, 3, 4].includes(damage[0]);
}

function validIncoming(damage) {
  return validDamagePayload(damage) && validLife(damage[0]);
}

export function validShot(shot) {
  return Array.isArray(shot) && (shot.length === 3 || (shot.length === 4 && shot[3] === 'melee')) &&
    validFrame(shot[0]) && shot[0] > 0 &&
    Number.isInteger(shot[1]) && shot[1] >= -90 && shot[1] <= 90 &&
    Number.isInteger(shot[2]) && shot[2] >= 0 && shot[2] < 360;
}

export function validPit(pit) {
  return Number.isInteger(pit?.enemies) && pit.enemies >= 0 && pit.enemies <= 64 &&
    Number.isInteger(pit.civilians) && pit.civilians >= 0 && pit.civilians <= 64 &&
    Number.isInteger(pit.elapsed) && pit.elapsed >= 0 && pit.elapsed <= 3600000 &&
    typeof pit.complete === 'boolean' && Array.isArray(pit.plates) && pit.plates.length <= 40 &&
    pit.plates.every(plate => Array.isArray(plate) && plate.length === 4 &&
      plate.slice(0, 3).every(axis) && ['enemy', 'friendly', 'melee'].includes(plate[3]));
}

export function validEnemies(enemies) {
  if (!Array.isArray(enemies) || enemies.length > 24) return false;
  const ids = new Set();
  for (const entry of enemies) {
    if (!Array.isArray(entry) || ![5, 8, 10].includes(entry.length)) return false;
    const [id, x, y, z, yaw, speed, direction, stance] = entry;
    if (entry.length === 10 && (!validFrame(entry[8]) || ![1, 2, 3, 4].includes(entry[9]))) return false;
    if (entry.length >= 8 && (!Number.isInteger(speed) || speed < 0 || speed > 500 ||
        !['move_f', 'move_b', 'move_l', 'move_r'].includes(direction) ||
        !['stand', 'crouch', 'prone'].includes(stance))) return false;
    if (!Number.isInteger(id) || id < 1 || id > 2047 || ids.has(id) || ![x, y, z].every(axis) ||
        !Number.isInteger(yaw) || yaw < 0 || yaw >= 360) return false;
    ids.add(id);
  }
  return true;
}

export function validWave(wave) {
  return wave === null || (
    Number.isInteger(wave?.number) && wave.number >= 1 && wave.number <= 1_000_000 &&
    typeof wave.intermission === 'boolean'
  );
}

export function parseInvite(value) {
  const [prefix, host, mode, fingerprint, token, ...extra] = value.trim().split('/');
  if (prefix !== `h2coop${VERSION}` || !isTailnetIp(host) || !modeLimit(mode) ||
      !TOKEN.test(fingerprint ?? '') || !TOKEN.test(token ?? '') || extra.length) {
    throw new Error('Invalid H2 Co-op invite. Paste the complete invite.');
  }
  return { host, mode, fingerprint, token };
}

export function validSnapshot(message, mode) {
  const limit = modeLimit(mode);
  if (message?.type !== 'lobby' || message.mode !== mode || typeof message.started !== 'boolean' ||
      !Array.isArray(message.players) || !message.players.length || message.players.length > limit ||
      message.shots !== undefined || message.targets !== undefined || message.order !== undefined ||
      !validWave(message.wave) || (message.wave !== null && (mode !== 'survival' || !message.started))) return false;
  const slots = new Set();
  const host = message.players.find(player => player?.slot === 1);
  if (!host || (message.wave !== null && !host.position)) return false;
  for (const player of message.players) {
    if (!Number.isInteger(player?.slot) || player.slot < 1 || player.slot > limit || slots.has(player.slot) ||
        typeof player.ready !== 'boolean' || !validPosition(player.position) ||
        (player.frame !== undefined && (!validFrame(player.frame) || !player.position)) ||
        (player.position !== null && (!message.started || player.position.map !== host.position?.map)) ||
        (player.reload !== undefined && (typeof player.reload !== 'boolean' ||
          (player.reload && (player.slot === 1 || mode !== 'survival' || !message.combat))))) {
      return false;
    }
    slots.add(player.slot);
  }
  if (!slots.has(1) || !slots.has(message.you)) return false;
  if (message.recall != null && (!message.started || message.result || mode === 'specops' ||
      (mode === 'survival' && !message.wave?.intermission) ||
      !message.players.some(p => p.slot === message.recall && p.position?.dead))) return false;
  if (message.result != null) {
    if ((message.result.reason === 'partner_died' && mode !== 'specops') ||
        (message.result.reason === 'team_wiped' && mode === 'specops')) return false;
    return message.started && message.combat == null && message.wave === null &&
      message.hit == null && message.incoming == null && message.revive == null &&
      message.players.every(player => player.position === null && !player.reload) &&
      typeof message.result.reason === 'string' && Object.hasOwn(ROUND_RESULTS, message.result.reason) && validWave(message.result.wave) &&
      (mode === 'survival' ? message.result.pit == null : message.result.wave === null &&
        (message.result.pit == null || validPit(message.result.pit)));
  }
  if (message.combat != null && (!message.started || typeof message.combat.map !== 'string' ||
      sharedMap(mode, message.combat.map) !== message.combat.map ||
      !validEnemies(message.combat.enemies) || 'shots' in message.combat ||
      (message.combat.pit != null && (!isTrainingMap(message.combat.map) || !validPit(message.combat.pit))))) return false;
  if (message.hit != null && (!message.combat || !validFrame(message.hit) || message.hit < 1)) return false;
  if (message.incoming != null && (mode !== 'survival' || !message.combat || message.you === 1 || !validIncoming(message.incoming) ||
      message.players.find(player => player.slot === message.you)?.position?.map !== message.combat.map)) return false;
  if (message.revive == null) return true;
  const { id, helper } = message.revive;
  return message.started && mode !== 'specops' && validFrame(id) && id > 0 &&
    (message.revive.returned === undefined || message.revive.returned === true) &&
    (slots.has(helper) || (message.revive.returned === true && Number.isInteger(helper) && helper >= 1 && helper <= limit)) &&
    helper !== message.you;
}

export function send(socket, message) {
  if (socket.destroyed) return;
  const line = JSON.stringify(message) + '\n';
  if (Buffer.byteLength(line) >= MAX_LINE || socket.writableLength > 8192) {
    socket.destroy();
    return;
  }
  socket.write(line);
}

export function readMessages(socket, onMessage) {
  const buffer = Buffer.alloc(MAX_LINE);
  let used = 0;
  let messages = 0;
  let windowStart = performance.now();
  socket.on('data', chunk => {
    let start = 0;
    while (start < chunk.length && !socket.destroyed) {
      const end = chunk.indexOf(10, start);
      const length = (end === -1 ? chunk.length : end) - start;
      if (used + length >= MAX_LINE) return socket.destroy();
      chunk.copy(buffer, used, start, start + length);
      used += length;
      if (end === -1) return;

      if (performance.now() - windowStart >= 1000) {
        windowStart = performance.now();
        messages = 0;
      }
      if (++messages > 30) return socket.destroy();

      let message;
      try {
        message = JSON.parse(buffer.toString('utf8', 0, used));
      } catch {
        return socket.destroy();
      }
      used = 0;
      start = end + 1;
      if (!onMessage(message)) return socket.destroy();
    }
  });
}
