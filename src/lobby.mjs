import { execFileSync } from 'node:child_process';
import { constants, randomBytes, timingSafeEqual, X509Certificate } from 'node:crypto';
import { existsSync } from 'node:fs';
import { once } from 'node:events';
import { isIPv4 } from 'node:net';
import { join } from 'node:path';
import tls from 'node:tls';
import { createRevives, INPUT_TIMEOUT_MS, lossReason } from './revives.mjs';
import {
  copyPosition, isTrainingMap, modeLimit, PORT, readMessages, send, sharedMap, SYNC_MS, TOKEN,
  validDamage, validEnemies, validFrame, validHelp, validLife, validPit, validPosition, validShot, validSnapshot, validWave, VERSION,
} from './protocol.mjs';

const INVITE_MS = 10 * 60_000;
const AUTH_MS = 5000;
const IDLE_MS = 5000;
// The file bridge runs at 20 Hz. Allow a little jitter between frames so
// automatic fire isn't reduced to one shot every four updates.
const SHOT_INTERVAL_MS = 40;
const MELEE_INTERVAL_MS = 550;
const tlsOptions = { minVersion: 'TLSv1.3', secureOptions: constants.SSL_OP_NO_TICKET };

export function makeCredentials() {
  const gitOpenSsl = join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'usr', 'bin', 'openssl.exe');
  let output;
  try {
    output = execFileSync(existsSync(gitOpenSsl) ? gitOpenSsl : 'openssl', [
      'req', '-new', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256',
      '-nodes', '-days', '1', '-subj', '/CN=H2-Coop', '-keyout', '-', '-out', '-',
    ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, timeout: 5000 });
  } catch {
    throw new Error('The host needs OpenSSL on PATH or a standard Git for Windows install with OpenSSL.');
  }
  const key = output.match(/-----BEGIN PRIVATE KEY-----[\s\S]+?-----END PRIVATE KEY-----/)?.[0];
  const cert = output.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/)?.[0];
  if (!key || !cert) throw new Error('OpenSSL failed to generate the lobby certificate.');
  const fingerprint = new X509Certificate(cert).fingerprint256.replaceAll(':', '').toLowerCase();
  return { key, cert, fingerprint };
}

function pendingInvite(invites, address) {
  const invite = invites.get(address);
  if (invite && invite.expires > performance.now()) return invite;
  invites.delete(address);
  return undefined;
}

export async function hostLobby({ address, port = PORT, mode, credentials, publish, sample, onError }) {
  const limit = modeLimit(mode);
  const sockets = new Map();
  const pendingDevices = new Set();
  const players = new Map([[1, { slot: 1, ready: true, position: null }]]);
  const invites = new Map();
  const admitted = new Map();
  const revives = mode !== 'specops' ? createRevives(mode) : null;
  let started = false;
  let closed = false;
  let wave = null;
  let lastWave = null;
  let combat = null;
  let hostLife;
  let result = null;

  function updatePlayer(player, sample) {
    if (sample?.position && sample.frame === player.frame && validFrame(sample.frame) && sample.life === player.life) {
      // A short file read can hide a frame. Restore only the original position
      // and never restart its timer or replay its actions.
      player.position = performance.now() - player.sampleTime <= INPUT_TIMEOUT_MS ? player.combatPosition : null;
      return false;
    }
    player.position = sample?.position ?? null;
    if (player.position && validFrame(sample.frame) && validHelp(sample.help, mode)) {
      player.frame = sample.frame;
      player.help = sample.help;
      player.buy = sample.buy === true;
      player.checkpoint = sample.checkpoint;
      player.sampleTime = performance.now();
      if (player.life !== sample.life) {
        player.incoming = undefined;
        player.shot = undefined;
        player.hit = undefined;
      }
      player.life = sample.life;
      player.combatPosition = player.position;
      player.combatReady = sample.combatReady;
      return true;
    }
    return false;
  }

  function snapshot(you) {
    const hostMap = players.get(1).position?.map;
    const roster = [...players.values()].map(({ slot, ready, position, combatReady, frame }) => ({
      slot, ready, position: !result && position?.map === hostMap ? position : null,
      ...(!result && position && position.map === hostMap && validFrame(frame) ? { frame } : {}),
      ...(combat && mode === 'survival' && slot !== 1 && position?.map === combat.map && combatReady === false ? { reload: true } : {}),
    }));
    const player = players.get(you);
    return { type: 'lobby', mode, started, you, wave, combat, result,
      hit: started && combat ? player.hit ?? null : null,
      incoming: combat && hostMap === combat.map && player.position?.map === combat.map ? player.incoming ?? null : null,
      recall: result ? undefined : revives?.recall,
      revive: result ? null : revives?.forSlot(you) ?? null, players: roster };
  }

  function liveCombatGuest(player, now) {
    return player.slot > 1 && player.combatReady === true && validLife(player.life) && now - player.sampleTime < 650 &&
      player.position?.map === combat.map && !player.position.down &&
      player.combatPosition?.map === combat.map && !player.combatPosition.down;
  }

  function finishRound(reason) {
    result = { reason, wave: lastWave, ...(combat?.pit ? { pit: combat.pit } : {}) };
    combat = null;
    wave = null;
  }

  function broadcast() {
    const frame = started && !result ? sample() : null;
    const hostPlayer = players.get(1);
    updatePlayer(hostPlayer, frame);
    // A paused host cannot supply a wave or combat updates without a position.
    const local = frame?.position && !hostPlayer.position ? null : frame;
    const latestWave = mode === 'survival' && local?.position && validWave(local.wave) ? local.wave : null;
    if (isTrainingMap(combat?.map) && validPit(local?.pit)) combat.pit = local.pit;
    // The host can lose its position before H2 reports the end of the round.
    if (combat && mode === 'survival' && local?.wave && validWave(local.wave) &&
        (local.position?.map === combat.map || local.finished)) lastWave = local.wave;
    const now = performance.now();
    const map = combat?.map ?? (mode !== 'survival' ? local?.position?.map : undefined);
    const loss = started && !result && lossReason(mode, players, map, now);
    if (loss) {
      finishRound(loss);
    } else if (combat && local?.finished) {
      finishRound('host_finished');
    } else {
      wave = latestWave;
    }
    if (started && !result && revives) revives.update(players, now, combat ? wave : null, local);
    if (combat) {
      combat.enemies = local?.position?.map === combat.map && validEnemies(local.enemies) ? local.enemies : [];
      if (local?.position?.map === combat.map) {
        if (local.life !== hostLife) {
          hostLife = local.life;
          for (const player of players.values()) {
            player.incoming = undefined;
            player.shot = undefined;
            player.hit = undefined;
          }
        }
        if (mode === 'survival' && validLife(hostLife)) {
          for (const damage of local.damage ?? []) {
            if (!validDamage(damage)) continue;
            const [slot, life, total, actor] = damage;
            const player = players.get(slot);
            if (player?.life === life && total > (player.incoming?.[2] ?? 0)) {
              player.incoming = [life, hostLife, total, actor];
            }
          }
        }
        for (const hit of local.hits ?? []) {
          if (!Array.isArray(hit) || hit.length !== 2) continue;
          const [slot, id] = hit;
          const player = players.get(slot);
          if (slot !== 1 && validFrame(id) && player?.position?.map === combat.map &&
              id > (player.hit ?? 0) && player.shot && id <= player.shot[0] && now - player.shotTime < 1000) {
            player.hit = id;
          }
        }
      }
    }
    for (const [slot, socket] of admitted) send(socket, snapshot(slot));
    const host = snapshot(1);
    if (combat && revives?.order) host.order = revives.order;
    if (combat && local?.position?.map === combat.map) {
      host.targets = [...players.values()].filter(player => liveCombatGuest(player, now)).map(player => ({
        slot: player.slot, life: player.life, position: player.combatPosition,
      }));
      // Fire requests go only to the host engine. A guest never receives another guest's requests.
      host.shots = [...players.values()].filter(player => liveCombatGuest(player, now) &&
        player.shot && now - player.shotTime <= 650).map(player => {
        const { x, y, z, yaw, pose } = player.shotPosition;
        const [id, pitch, aimYaw, attack] = player.shot;
        return [player.slot, id, pitch, aimYaw, x, y, z, yaw, pose?.stance ?? 'stand', ...(attack ? [attack] : [])];
      });
    }
    publish(host);
  }

  const server = tls.createServer({ ...tlsOptions, ...credentials, handshakeTimeout: AUTH_MS }, socket => {
    const ip = socket.remoteAddress;
    let slot;
    const deadline = setTimeout(() => socket.destroy(), AUTH_MS);
    socket.on('error', () => socket.destroy());
    socket.on('close', () => {
      clearTimeout(deadline);
      if (slot !== undefined) {
        admitted.delete(slot);
        players.delete(slot);
      }
    });
    socket.setNoDelay(true);
    socket.setTimeout(IDLE_MS, () => socket.destroy());

    readMessages(socket, message => {
      if (slot === undefined) {
        const invite = pendingInvite(invites, ip);
        if (started || !invite || players.size >= limit || message?.type !== 'join' ||
            message.version !== VERSION || message.mode !== mode || typeof message.token !== 'string' ||
            !TOKEN.test(message.token) || !timingSafeEqual(Buffer.from(message.token, 'hex'), invite.token)) return false;

        slot = 2;
        while (players.has(slot)) slot++;
        invites.delete(ip);
        players.set(slot, { slot, ready: false, position: null });
        admitted.set(slot, socket);
        clearTimeout(deadline);
        send(socket, snapshot(slot));
        return true;
      }

      if (message?.type !== 'player' || typeof message.ready !== 'boolean' || !validPosition(message.position) ||
          !validFrame(message.frame ?? 0) || !validHelp(message.help ?? 0, mode) ||
          (message.buy !== undefined && (message.buy !== true || mode === 'specops')) ||
          (message.checkpoint !== undefined && (mode !== 'campaign' || !validFrame(message.checkpoint))) ||
          message.order !== undefined || message.paid !== undefined || message.cash !== undefined ||
          (message.combatReady !== undefined && typeof message.combatReady !== 'boolean') ||
          (message.life !== undefined && !validLife(message.life)) ||
          (message.shot != null && !validShot(message.shot)) ||
          message.enemies !== undefined || message.damage !== undefined || message.incoming !== undefined ||
          message.result !== undefined || message.finished !== undefined || message.pit !== undefined) return false;
      const player = players.get(slot);
      if (!started) player.ready = message.ready;
      const fresh = updatePlayer(player, started && !result ? {
        position: copyPosition(message.position), help: message.help, frame: message.frame,
        life: message.life, combatReady: message.combatReady, buy: message.buy, checkpoint: message.checkpoint,
      } : null);
      if (combat && fresh && message.shot && message.shot[0] > (player.lastAcceptedShot ?? 0) &&
          players.get(1).position?.map === combat.map && liveCombatGuest(player, performance.now()) &&
          performance.now() - (player.shotTime ?? -Infinity) >=
            (player.shot?.[3] === 'melee' ? MELEE_INTERVAL_MS : SHOT_INTERVAL_MS)) {
        player.shot = message.shot;
        player.lastAcceptedShot = message.shot[0];
        player.shotPosition = player.position;
        player.shotTime = performance.now();
      }
      return true;
    });
  });

  // Check the source device before spending time on a TLS handshake.
  server.prependListener('connection', socket => {
    const ip = socket.remoteAddress;
    if (started || pendingDevices.has(ip) || !pendingInvite(invites, ip)) {
      socket.destroy();
      return;
    }
    pendingDevices.add(ip);
    const deadline = setTimeout(() => socket.destroy(), AUTH_MS * 2);
    sockets.set(socket, deadline);
    socket.once('close', () => {
      pendingDevices.delete(ip);
      clearTimeout(deadline);
      sockets.delete(socket);
    });
  });
  // The TLS wrapper can have a different close event from the raw socket.
  server.on('secureConnection', socket => {
    for (const [raw, deadline] of sockets) {
      if (raw.remoteAddress === socket.remoteAddress && raw.remotePort === socket.remotePort) {
        clearTimeout(deadline);
        break;
      }
    }
  });
  server.maxConnections = 12;
  server.listen({ host: address, port, backlog: 12, exclusive: true });
  await once(server, 'listening');
  server.on('error', onError);
  const timer = setInterval(() => {
    try { broadcast(); } catch (error) { onError(error); }
  }, SYNC_MS);

  return {
    port: server.address().port,
    invite(ip) {
      if (started) throw new Error('The session has started.');
      if (!isIPv4(ip) || ip === address) throw new Error('Enter a different device’s IPv4 address.');
      if ([...admitted.values()].some(socket => socket.remoteAddress === ip)) throw new Error('That device is already in the lobby.');
      for (const key of invites.keys()) pendingInvite(invites, key);
      if (!invites.has(ip) && players.size + invites.size >= limit) throw new Error('All guest slots are taken or reserved.');
      const token = randomBytes(32);
      invites.set(ip, { token, expires: performance.now() + INVITE_MS });
      return `h2coop${VERSION}/${address}/${mode}/${credentials.fingerprint}/${token.toString('hex')}`;
    },
    revoke(ip) { return invites.delete(ip); },
    pendingInvites() {
      return [...invites.keys()].filter(ip => pendingInvite(invites, ip));
    },
    kick(slot) {
      const socket = admitted.get(slot);
      if (!socket) return false;
      socket.destroy();
      return true;
    },
    start(sharedCombat = false) {
      if (started) throw new Error('The session has already started.');
      const map = sharedCombat && sharedMap(mode, sharedCombat);
      if (sharedCombat && !map) throw new Error('Choose a supported shared map for this mode.');
      if (players.size < 2 || [...players.values()].some(player => !player.ready)) {
        throw new Error('At least two players must be connected and everyone must be ready.');
      }
      invites.clear();
      started = true;
      if (map) combat = { map, enemies: [] };
      broadcast();
    },
    end() {
      if (!started || result) throw new Error('There is no active shared round.');
      finishRound('host_ended');
      broadcast();
    },
    status() { return snapshot(1); },
    close() {
      if (closed) return;
      closed = true;
      clearInterval(timer);
      for (const socket of sockets.keys()) socket.destroy();
      for (const socket of admitted.values()) socket.destroy();
      server.close();
    },
  };
}

export function joinLobby({ address, invitation, port = PORT, publish, sample, onClose }) {
  const socket = tls.connect({ ...tlsOptions, host: invitation.host, localAddress: address, port, rejectUnauthorized: false });
  let connected = false;
  let pinned = false;
  let ready = false;
  let latest;
  let localShotId;
  let localLife;
  let outboundShot;
  let outboundShotId = 0;
  let failure = 'Connection closed.';
  socket.setNoDelay(true);
  socket.setTimeout(IDLE_MS, () => socket.destroy());
  const deadline = setTimeout(() => socket.destroy(), AUTH_MS * 2);
  socket.on('error', error => { failure = error.code ?? 'Connection failed.'; });

  socket.once('secureConnect', () => {
    // Authenticate the host before disclosing the one-use invite token.
    const fingerprint = socket.getPeerX509Certificate()?.fingerprint256.replaceAll(':', '').toLowerCase();
    if (fingerprint !== invitation.fingerprint) {
      failure = 'The host certificate does not match the invite.';
      socket.destroy();
      return;
    }
    pinned = true;
    send(socket, { type: 'join', version: VERSION, mode: invitation.mode, token: invitation.token });
  });

  readMessages(socket, message => {
    if (!pinned || !validSnapshot(message, invitation.mode) || message.you === 1 ||
        (latest && (latest.you !== message.you || (latest.started && !message.started) ||
          (latest.result && message.result?.reason !== latest.result.reason)))) return false;
    connected = true;
    clearTimeout(deadline);
    latest = message;
    try { publish(message); } catch (error) {
      failure = error.message;
      return false;
    }
    return true;
  });

  const timer = setInterval(() => {
    if (!connected) return;
    try {
      const local = latest.started && !latest.result ? sample() : null;
      // File reads can skip a tick. A repeated shot from this map load must
      // keep its original number even if a read failed between samples.
      if (local?.life && local.life !== localLife) {
        localLife = local.life;
        localShotId = undefined;
      }
      if (!local?.shot || !latest.combat) {
        outboundShot = undefined;
      } else {
        if (local.shot[0] !== localShotId) {
          localShotId = local.shot[0];
          outboundShotId++;
        }
        outboundShot = [outboundShotId, ...local.shot.slice(1)];
      }
      send(socket, { type: 'player', ready, position: local?.position ?? null, frame: local?.frame,
        help: local?.help, shot: outboundShot, life: local?.life, combatReady: local?.combatReady,
        buy: local?.buy, checkpoint: local?.checkpoint });
    } catch (error) {
      failure = error.message;
      socket.destroy();
    }
  }, SYNC_MS);
  socket.once('close', () => {
    clearInterval(timer);
    clearTimeout(deadline);
    onClose(connected ? failure : `Unable to join. ${failure}`);
  });

  return {
    setReady(value) { ready = value; },
    status() { return latest; },
    close() { socket.destroy(); },
  };
}
