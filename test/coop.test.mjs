import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, isIPv4 } from 'node:net';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { checkBridge, gameFolder, installBridge, openBridge, RELEASE } from '../src/bridge.mjs';
import { hostLobby, joinLobby, makeCredentials } from '../src/lobby.mjs';
import { COMBAT_MAP, copyPosition, parseInvite, sharedMap, validEnemies, validPosition, validShot, validSnapshot, VERSION } from '../src/protocol.mjs';
import { createRevives, lossReason } from '../src/revives.mjs';
import { findGame, gameIsRunning, openMenuService } from '../src/menu-service.mjs';
import { seatInputs } from '../src/local-play.mjs';

const ADDRESS = '127.0.0.1';
const position = { map: 'so_killspree_trainer', x: 100, y: -20, z: 40, yaw: 90, down: false };
const survivalPosition = { ...position, map: 'so_survival_estate' };
const wave = { number: 3, intermission: true };

async function waitFor(predicate) {
  const deadline = performance.now() + 3500;
  while (!predicate() && performance.now() < deadline) await delay(20);
  assert.ok(predicate(), 'Expected state did not arrive');
}

async function startHost(t, mode, sample = () => ({ position, wave: null }), publish = () => {}) {
  const host = await hostLobby({ address: ADDRESS, port: 0, mode,
    credentials: makeCredentials(), sample, publish, onError: assert.fail,
  });
  t.after(() => host.close());
  return host;
}

function guest(t, host, address, code, changes = {}, positionSample = () => position) {
  const [, localHost, mode, fingerprint, token] = code.split('/');
  let closed;
  const session = joinLobby({ address, port: host.port,
    invitation: { host: localHost, mode, fingerprint, token, ...changes },
    sample: () => ({ position: { ...positionSample(), x: 200 }, wave: { number: 99, intermission: false } }),
    publish() {}, onClose(message) { closed = message; },
  });
  t.after(() => session.close());
  return { session, closed: () => closed };
}

test('public entry point accepts only complete tailnet invitations and bounded positions', () => {
  assert.equal(sharedMap('survival', 'favela'), 'so_survival_favela_escape');
  assert.equal(sharedMap('specops', 'favela'), undefined);
  assert.equal(sharedMap('specops', true), 'so_killspree_trainer');
  assert.equal(validShot([1, 0, 90, 'melee']), true);
  assert.equal(validShot([1, 0, 90, 'other']), false);
  const value = '1'.repeat(64);
  assert.equal(parseInvite(`h2coop${VERSION}/100.64.0.1/specops/${value}/${value}`).mode, 'specops');
  assert.throws(() => parseInvite(`h2coop${VERSION}/127.0.0.1/specops/${value}/${value}`), /Invalid/);
  assert.throws(() => parseInvite(`h2coop${VERSION}/100.64.0.1/constructor/${value}/${value}`), /Invalid/);
  assert.equal(validPosition({ ...position, x: Infinity }), false);
  assert.equal(validPosition({ ...position, yaw: 360 }), false);
  assert.equal(validPosition({ ...position, map: '../../game' }), false);
  const pose = { stance: 'crouch', direction: 'move_l', gear: 'pistol', speed: 90 };
  const withPose = { ...position, pose };
  assert.equal(validPosition(withPose), true);
  assert.equal(validPosition({ ...withPose, pose: { ...pose, gear: 'weapon_m4' } }), false);
  assert.equal(validPosition({ ...withPose, pose: { ...pose, speed: 501 } }), false);
  assert.deepEqual(copyPosition({ ...withPose, pose: { ...pose, asset: 'weapon_m4' } }), withPose);
  assert.equal(validSnapshot({ type: 'lobby', mode: 'specops', started: false, you: 2, wave: null,
    players: [{ slot: 2, ready: true, position: null }] }, 'specops'), false);
});

test('pose data allows bounded aim and action counters without remote animation names', () => {
  const pose = { stance: 'stand', direction: 'move_f', gear: 'rifle', weapon: 1071760558, speed: 180, pitch: -55, fire: 50, melee: 2 };
  assert.equal(validPosition({ ...position, pose }), true);
  for (const change of [{ pitch: -91 }, { pitch: 91 }, { pitch: 1.5 }, { fire: -1 },
    { fire: 'shoot' }, { melee: 2147483648 }, { melee: true }, { weapon: 'rifle' }, { weapon: -1 }]) {
    assert.equal(validPosition({ ...position, pose: { ...pose, ...change } }), false);
  }
  assert.deepEqual(copyPosition({ ...position, pose: { ...pose, clip: 'unknown' } }), { ...position, pose });
  const enemy = [100, 1, 2, 3, 270, 140, 'move_r', 'crouch'];
  assert.equal(validEnemies([enemy]), true);
  assert.equal(validEnemies([[...enemy, 100, 2]]), true);
  assert.equal(validEnemies([[...enemy, 100, 5]]), false);
  assert.equal(validEnemies([[...enemy, 'fire', 2]]), false);
  for (const suffix of [[501, 'move_f', 'stand'], [1, 'jump', 'stand'], [2, 'move_l', 'custom'], [0]]) {
    assert.equal(validEnemies([[...enemy.slice(0, 5), ...suffix]]), false);
  }
});

test('movement uses bounded source frames and clears the frame when a player disappears', () => {
  const lobby = { type: 'lobby', mode: 'specops', started: true, you: 2, wave: null,
    players: [{ slot: 1, ready: true, position, frame: 10 }, { slot: 2, ready: true, position, frame: 0 }] };
  assert.ok(validSnapshot(lobby, 'specops'));
  for (const invalid of [-1, 2.5, 2147483648, '1', null]) {
    lobby.players[1].frame = invalid;
    assert.equal(validSnapshot(lobby, 'specops'), false);
  }
  Object.assign(lobby.players[1], { frame: 2, position: null });
  assert.equal(validSnapshot(lobby, 'specops'), false);
  delete lobby.players[1].frame;
  assert.ok(validSnapshot(lobby, 'specops'));
});

test('local seats use one keyboard and separate controllers within each mode limit', () => {
  assert.deepEqual(seatInputs('campaign', 2, [3]), ['keyboard', '3']);
  assert.deepEqual(seatInputs('specops', 2, [0]), ['keyboard', '0']);
  assert.deepEqual(seatInputs('survival', 4, [0, 0, 2, 3]), ['keyboard', '0', '2', '3']);
  assert.throws(() => seatInputs('campaign', 3, [0, 1]), /between 2 and 2/);
  assert.throws(() => seatInputs('specops', 3, [0, 1]), /between 2 and 2/);
  assert.throws(() => seatInputs('survival', 5, [0, 1, 2, 3]), /between 2 and 4/);
  assert.throws(() => seatInputs('survival', 4, [0, 0]), /Connect 3 XInput controllers/);
});

test('Campaign accepts two players and shares the host training round', async t => {
  const position = { map: 'trainer', x: 100, y: 12, z: 28, yaw: 0 };
  let score = { enemies: 1, civilians: 0, elapsed: 1600, complete: false, plates: [[120, 50, 30, 'enemy']] };
  let finished = false;
  const host = await startHost(t, 'campaign', () => ({ position, pit: score, finished }));
  const address = '127.0.0.2';
  const code = host.invite(address);
  assert.throws(() => host.invite('127.0.0.3'), /reserved/);
  const [, server, mode, fingerprint, token] = code.split('/');
  let frame = 0;
  const client = joinLobby({
    address, port: host.port, invitation: { host: server, mode, fingerprint, token },
    sample: () => ({ position, frame: ++frame, help: 0, life: '12_1', combatReady: true }),
    publish() {}, onClose() {},
  });
  t.after(() => client.close());
  client.setReady(true);
  await waitFor(() => host.status().players[1]?.ready);
  host.start('trainer');
  await waitFor(() => client.status()?.combat?.pit);
  assert.deepEqual(client.status().combat.pit, score);
  assert.equal(client.status().combat.map, 'trainer');
  score = { ...score, complete: true };
  finished = true;
  await waitFor(() => client.status()?.result);
  assert.deepEqual(client.status().result.pit, score);
});
test('Spec Ops checks source, certificate, readiness and single use before sharing positions', async t => {
  const host = await startHost(t, 'specops');
  const address = '127.0.0.2';
  const code = host.invite(address);
  assert.throws(() => host.invite('127.0.0.3'), /reserved/);
  assert.throws(() => host.start(), /ready/);

  const wrongSource = guest(t, host, '127.0.0.3', code);
  await waitFor(wrongSource.closed);
  const wrongCert = guest(t, host, address, code, { fingerprint: '0'.repeat(64) });
  await waitFor(wrongCert.closed);
  assert.match(wrongCert.closed(), /certificate/);

  const allowed = guest(t, host, address, code).session;
  await waitFor(() => allowed.status());
  assert.throws(() => host.start(), /ready/);
  assert.throws(() => host.invite('127.0.0.3'), /taken/);
  await waitFor(guest(t, host, address, code).closed);
  allowed.setReady(true);
  await waitFor(() => host.status().players[1].ready);
  host.start();
  await waitFor(() => allowed.status()?.players[1]?.position?.x === 200);
  assert.deepEqual(allowed.status().players[0].position, position);
  assert.throws(() => host.invite('127.0.0.3'), /started/);
  assert.equal(host.kick(2), true);
  await waitFor(() => host.status().players.length === 1);
});

test('Survival supports four seats and only shares the host wave and same-map positions', async t => {
  const host = await startHost(t, 'survival', () => ({ position: survivalPosition, wave }));
  const address = '127.0.0.2';
  const revoked = host.invite(address);
  assert.equal(host.revoke(address), true);
  await waitFor(guest(t, host, address, revoked).closed);
  let map = position;
  let last;
  for (const ip of [address, '127.0.0.3', '127.0.0.4']) {
    const { session } = guest(t, host, ip, host.invite(ip), {}, () => map);
    session.setReady(true);
    await waitFor(() => session.status());
    last = session;
  }
  assert.equal(host.status().players.length, 4);
  assert.throws(() => host.invite('127.0.0.5'), /taken/);
  await waitFor(() => host.status().players.every(player => player.ready));
  host.start();
  await waitFor(() => last.status()?.wave?.number === 3);
  assert.deepEqual(last.status().wave, wave);
  assert.ok(last.status().players.slice(1).every(player => player.position === null));
  map = survivalPosition;
  await waitFor(() => host.status().players.every(player => player.position));
  host.end();
  await waitFor(() => last.status()?.result?.reason === 'host_ended');
  assert.throws(() => host.end(), /no active/);
});

test('a full Survival lobby relays aim and actions at match speed with 24 animated enemies', async t => {
  const enemies = Array.from({ length: 24 }, (_, i) =>
    [2000 + i, -1000000, -1000000, -1000000, 359, 500, 'move_b', 'crouch', 2147483647, 4]);
  const pose = { stance: 'crouch', direction: 'move_r', gear: 'pistol', weapon: 2147483647, pitch: -90, speed: 500, fire: 0, melee: 0 };
  const local = { ...survivalPosition, pose };
  let hostState;
  const host = await startHost(t, 'survival', () => ({ position: local, enemies, wave }), s => { hostState = s; });
  const guests = [];
  let frames = 0;
  let shot;
  for (let i = 2; i <= 4; i++) {
    const address = '127.0.0.' + i;
    const [, server, mode, fingerprint, token] = host.invite(address).split('/');
    let frame = 0;
    const client = joinLobby({
      address, port: host.port, invitation: { host: server, mode, fingerprint, token },
      sample: () => ({ position: { ...local, x: -1000000, y: -1000000, z: -1000000 },
        frame: ++frame, help: 0, life: '123456789012_2147483647', combatReady: true, shot }),
      publish(s) { if (i === 4 && s.started) frames++; }, onClose() {},
    });
    t.after(() => client.close());
    client.setReady(true);
    await waitFor(() => client.status());
    guests.push(client);
  }
  await waitFor(() => host.status().players.every(p => p.ready));
  host.start('estate');
  await waitFor(() => hostState?.targets?.length === 3);
  pose.fire = 12;
  pose.pitch = 75;
  pose.melee = 1;
  await waitFor(() => guests.every(c => c.status().players.every(p => p.position?.pose?.melee === 1)));
  assert.deepEqual(hostState.shots, []);
  shot = [1, 75, 90, 'melee'];
  await waitFor(() => hostState.shots.length === 3);
  assert.ok(hostState.shots.every(s => s[9] === 'melee'));
  assert.ok(Buffer.byteLength(JSON.stringify(hostState)) + 180 < 6144);
  shot = [2, 75, 90];
  await delay(230);
  assert.ok(hostState.shots.every(s => s[1] === 1));
  await waitFor(() => hostState.shots.some(s => s[1] === 2));
  for (let id = 3; id <= 7; id++) {
    await delay(85);
    shot = [id, 75, 90];
    await waitFor(() => hostState.shots.some(s => s[1] === id));
  }
  await waitFor(() => frames >= 25);
  assert.ok(guests.every(c => c.status().players.every(p => p.position.pose.pitch === 75)));
  assert.deepEqual(guests[2].status().combat.enemies, enemies);
  assert.equal(guests[2].status().shots, undefined);
});

test('only Spec Ops fails on the first death, and missing frames are not deaths', () => {
  const first = { slot: 1, sampleTime: 0, position: { ...position, down: true, dead: true } };
  const second = { slot: 2, sampleTime: 0, position: { ...position } };
  const players = new Map([[1, first], [2, second]]);
  const reason = mode => lossReason(mode, players, position.map, 300);
  assert.equal(reason('specops'), 'partner_died');
  for (const mode of ['campaign', 'survival']) {
    second.position = { ...position };
    assert.equal(reason(mode), undefined);
    second.position.down = true;
    assert.equal(reason(mode), 'team_wiped');
    assert.equal(lossReason(mode, players, position.map, 900), undefined);
    second.position.map = 'other';
    assert.equal(reason(mode), undefined);
    second.position = null;
    assert.equal(reason(mode), undefined);
  }
  assert.equal(validPosition({ ...position, dead: true }), false);
  assert.equal(validPosition({ ...position, down: true, dead: 'yes' }), false);
  assert.deepEqual(copyPosition(first.position), first.position);
});

test('polling the same input cannot finish a revive or a purchase', () => {
  for (const buy of [false, true]) {
    const revives = createRevives();
    const a = { slot: 1, position: survivalPosition, help: 2, life: '1_1', buy, cash: 500 };
    const b = { slot: 2, position: { ...survivalPosition, down: true, dead: buy }, life: '1_2' };
    const players = new Map([[1, a], [2, b]]);
    for (const time of [0, 500, 1000, 1600, 1750]) {
      if (time !== 1600) a.sampleTime = time;
      b.sampleTime = time;
      revives.update(players, time, wave, a);
      assert.equal(revives.forSlot(2), null);
      assert.equal(revives.order, undefined);
    }
  }
});

test('a map change cancels a partial hold and a reload cancels an unused revive', () => {
  const revives = createRevives('campaign');
  const a = { slot: 1, position: { ...position }, help: 2, life: '1_1' };
  const b = { slot: 2, position: { ...position, down: true }, life: '1_2' };
  const players = new Map([[1, a], [2, b]]);
  function tick(time) {
    a.sampleTime = b.sampleTime = time;
    revives.update(players, time);
  }
  for (const time of [0, 500, 1000]) tick(time);
  a.position.map = b.position.map = 'trainer';
  for (const time of [1200, 1600, 2050, 2500]) tick(time);
  assert.equal(revives.forSlot(2), null);
  tick(2800);
  assert.equal(revives.forSlot(2).helper, 1);
  b.life = '2_2';
  tick(2850);
  assert.equal(revives.forSlot(2), null);
});

test('Survival buyback needs a wave break, $500 and one host payment for competing helpers', () => {
  const revives = createRevives();
  const players = new Map([1, 2, 3, 4].map(slot => [slot, {
    slot, position: { ...survivalPosition, x: slot * 400 }, life: '100_' + slot, buy: true, help: 1,
  }]));
  const host = players.get(1);
  Object.assign(host.position, { down: true, dead: true });
  let time = 0;
  function advance(intermission, cash, paid, count = 6) {
    for (let i = 0; i < count; i++) {
      time += 400;
      for (const p of players.values()) p.sampleTime = time;
      revives.update(players, time, { number: 3, intermission }, { life: host.life, cash, paid });
    }
  }
  advance(false, 500);
  assert.equal(revives.recall, undefined);
  advance(true, 499);
  assert.equal(revives.order, undefined);
  advance(true, 500, undefined, 4);
  assert.equal(revives.recall, 1);
  assert.equal(revives.order, undefined);
  advance(false, 500);
  advance(true, 500);
  const { id, slot } = revives.order;
  assert.equal(slot, 1);
  advance(true, 500, id + 1);
  assert.equal(revives.order.id, id);
  assert.equal(revives.forSlot(1), null);
  advance(false, 0, id);
  assert.deepEqual(revives.forSlot(1), { id, helper: 2, returned: true });
  assert.equal(revives.order, undefined);
  host.position = { ...survivalPosition };
  advance(true, 500, id);
  assert.equal(revives.forSlot(1), null);
});

test('Campaign offers a free return after a new checkpoint or a 30 second wait', () => {
  for (const checkpoint of [true, false]) {
    const revives = createRevives('campaign');
    const a = { slot: 1, position, checkpoint: 123, help: 2, buy: true };
    const b = { slot: 2, position: { ...position, down: true, dead: true } };
    const players = new Map([[1, a], [2, b]]);
    function tick(time) {
      a.sampleTime = b.sampleTime = time;
      revives.update(players, time);
    }
    tick(0);
    tick(2000);
    assert.equal(revives.recall, undefined);
    if (checkpoint) a.checkpoint++;
    const start = checkpoint ? 2500 : 30000;
    tick(start);
    assert.equal(revives.recall, 2);
    for (let i = 1; i <= 4; i++) tick(start + i * 400);
    assert.equal(revives.forSlot(2).returned, true);
    assert.equal(revives.order, undefined);
  }
});

test('Survival revives require fresh, nearby teammates and a continuous hold', () => {
  const revives = createRevives();
  const helper = { slot: 1, position: { ...survivalPosition, down: false }, help: 2, sampleTime: 0 };
  const downed = { slot: 2, position: { ...survivalPosition, x: 140, down: true }, help: 0, sampleTime: 0 };
  const roster = new Map([[1, helper], [2, downed]]);
  function tick(time, refresh = true) {
    if (refresh) helper.sampleTime = downed.sampleTime = time;
    revives.update(roster, time);
  }

  tick(0);
  tick(800, false);
  assert.equal(revives.forSlot(2), null);
  tick(1000);
  downed.position.x = 250;
  tick(1500);
  assert.equal(revives.forSlot(2), null);
  downed.position.x = 140;
  tick(2000);
  tick(2500);
  tick(3000);
  tick(3400);
  assert.equal(revives.forSlot(2), null);
  tick(3600);
  assert.deepEqual(revives.forSlot(2), { id: 1, helper: 1 });
  assert.equal(revives.forSlot(1), null);
  downed.position.down = false;
  tick(3800);
  assert.equal(revives.forSlot(2), null);
});

test('a guest can buy the host back and the whole lobby sees the final loss', async t => {
  let frame = 0;
  let hostGame;
  let paid;
  let hostOut = true;
  let guestOut = false;
  const host = await startHost(t, 'survival', () => ({
    position: { ...survivalPosition, ...(hostOut ? { down: true, dead: true } : {}) },
    frame: ++frame, help: 0, wave, cash: paid ? 0 : 500, paid, life: '100_1',
  }), snapshot => { hostGame = snapshot; });
  const address = '127.0.0.2';
  const [, server, mode, fingerprint, token] = host.invite(address).split('/');
  const remote = joinLobby({ address, port: host.port, invitation: { host: server, mode, fingerprint, token },
    sample: () => ({
      position: { ...survivalPosition, down: guestOut }, frame: ++frame, life: '100_2', combatReady: true,
      help: hostOut ? 1 : 0, ...(hostOut ? { buy: true } : {}),
    }),
    publish() {}, onClose() {},
  });
  t.after(() => remote.close());
  remote.setReady(true);
  await waitFor(() => host.status().players[1]?.ready);
  host.start(true);
  await waitFor(() => remote.status()?.recall === 1);
  await waitFor(() => hostGame.order);
  assert.equal(remote.status().order, undefined);
  assert.equal(hostGame.revive, null);
  paid = hostGame.order.id;
  await waitFor(() => hostGame.revive?.returned);
  hostOut = false;
  await waitFor(() => hostGame.revive === null && !hostGame.players[0].position.down);
  guestOut = true;
  await waitFor(() => remote.status().players[1].position?.down);
  assert.equal(remote.status().result, null);
  hostOut = true;
  await waitFor(() => remote.status()?.result?.reason === 'team_wiped');
  assert.deepEqual(hostGame.result, remote.status().result);
});

test('Estate combat shares host enemy positions and delivers guest fire requests only to the host', async t => {
  const enemy = [23, 175, 30, -40, 180];
  assert.equal(validEnemies([enemy, enemy]), false);
  assert.equal(validShot([23, 0, -1]), false);

  let hostGame;
  let hits = [];
  let frame = 0;
  let advanceFrame = true;
  let shotId = 7;
  let remotePosition = { ...survivalPosition, pose: { stance: 'crouch', direction: 'move_f', gear: 'rifle', speed: 0 } };
  const host = await startHost(t, 'survival', () => ({ position: survivalPosition, enemies: [enemy], wave, hits }),
    snapshot => { hostGame = snapshot; });
  const address = '127.0.0.2';
  const [, server, mode, fingerprint, token] = host.invite(address).split('/');
  const remote = joinLobby({ address, port: host.port,
    invitation: { host: server, mode, fingerprint, token },
    sample() {
      if (advanceFrame) frame++;
      return { position: remotePosition, frame, help: 0, life: '99_2', combatReady: true, shot: [shotId, 0, 90] };
    },
    publish() {}, onClose() {},
  });
  t.after(() => remote.close());
  remote.setReady(true);
  await waitFor(() => host.status().players[1]?.ready);
  host.start(true);
  await waitFor(() => hostGame?.shots?.length && remote.status()?.combat?.enemies.length);
  assert.ok(hostGame.players[1].frame > 0);
  await waitFor(() => remote.status()?.players[1].frame > 0);
  const firstShot = [2, 1, 0, 90, remotePosition.x, remotePosition.y, remotePosition.z, remotePosition.yaw, 'crouch'];
  assert.deepEqual(hostGame.shots, [firstShot]);
  assert.deepEqual(remote.status().combat, { map: COMBAT_MAP, enemies: [enemy] });
  assert.equal(remote.status().shots, undefined);
  hits = [[2, 10], [2, 1]];
  advanceFrame = false;
  shotId++;
  remotePosition = { ...remotePosition, x: remotePosition.x + 30 };
  await waitFor(() => remote.status()?.hit === 1);
  assert.equal(hostGame.players[1].position.x, firstShot[4]);
  assert.deepEqual(hostGame.shots, [firstShot]);
  await waitFor(() => hostGame.shots.length === 0);
  advanceFrame = true;
  await waitFor(() => hostGame.shots[0]?.[1] === 2);
  assert.equal(hostGame.shots[0][4], remotePosition.x);
  assert.equal(host.status().hit, null);
});

test('a paused host clears the wave and resumes without disconnecting guests', async t => {
  let frame = 1;
  let paused = false;
  let gap = false;
  const host = await startHost(t, 'survival', () => gap ? null : {
    position: survivalPosition, wave, frame: paused ? frame : ++frame, help: 0, life: '1_1',
    enemies: [[23, 175, 30, -40, 180]],
  });
  const address = '127.0.0.2';
  const remote = guest(t, host, address, host.invite(address), {}, () => survivalPosition);
  remote.session.setReady(true);
  await waitFor(() => host.status().players[1]?.ready);
  host.start(true);
  const state = () => remote.session.status();
  await waitFor(() => state()?.wave);
  paused = gap = true;
  await waitFor(() => !state().wave);
  gap = false;
  await waitFor(() => state().wave);
  await waitFor(() => !state().players[0].position);
  assert.equal(state().wave, null);
  assert.deepEqual(state().combat.enemies, []);
  paused = false;
  await waitFor(() => state().wave && state().combat.enemies.length === 1);
  assert.equal(remote.closed(), undefined);
});

test('a skipped game read or host reload cannot replay a guest shot', async t => {
  let hostState;
  let hostLife = '101_1';
  let guestLife = '101_2';
  let frame = 0;
  let gap = false;
  const host = await startHost(t, 'survival', () => ({ position: survivalPosition, life: hostLife, wave }),
    state => { hostState = state; });
  const address = '127.0.0.2';
  const [, server, mode, fingerprint, token] = host.invite(address).split('/');
  const client = joinLobby({
    address, port: host.port, invitation: { host: server, mode, fingerprint, token },
    sample: () => gap ? null : { position: survivalPosition, life: guestLife,
      frame: ++frame, help: 0, combatReady: true, shot: [1, 0, 90] },
    publish() {}, onClose() {},
  });
  t.after(() => client.close());
  client.setReady(true);
  await waitFor(() => host.status().players[1]?.ready);
  host.start('estate');
  await waitFor(() => hostState?.shots?.[0]?.[1] === 1);
  gap = true;
  await waitFor(() => !hostState.players[1].position);
  await delay(210);
  gap = false;
  await waitFor(() => hostState.players[1].position);
  assert.equal(hostState.shots[0]?.[1], 1);
  hostLife = '102_1';
  await waitFor(() => hostState.shots.length === 0);
  await delay(230);
  assert.equal(hostState.shots.length, 0);
  guestLife = '102_2';
  await waitFor(() => hostState.shots[0]?.[1] === 2);
});

test('Estate routes host AI damage only to the matching guest on its current map load', async t => {
  let hostGame;
  let damage = [];
  let hostLife = '100_0';
  let firstLife = '100_1';
  let firstDown = false;
  const host = await startHost(t, 'survival', () => ({ position: survivalPosition, life: hostLife, wave, damage }),
    snapshot => { hostGame = snapshot; });
  function connect(address, getLife, getDown = () => false) {
    const [, server, mode, fingerprint, token] = host.invite(address).split('/');
    let frame = 0;
    const remote = joinLobby({ address, port: host.port, invitation: { host: server, mode, fingerprint, token },
      sample: () => ({ position: { ...survivalPosition, down: getDown() }, life: getLife(), combatReady: true, frame: ++frame, help: 0 }),
      publish() {}, onClose() {},
    });
    remote.setReady(true);
    t.after(() => remote.close());
    return remote;
  }
  const first = connect('127.0.0.2', () => firstLife, () => firstDown);
  await waitFor(() => first.status());
  const second = connect('127.0.0.3', () => '100_2');
  await waitFor(() => host.status().players.length === 3 && host.status().players.every(player => player.ready));
  host.start(true);
  await waitFor(() => hostGame.targets?.length === 2);
  assert.equal(first.status().targets, undefined);

  damage = [[2, '100_1', 16, 25], [3, 'wrong-life', 999, 25], [3, '100_2', -1, 25]];
  await waitFor(() => first.status()?.incoming?.[2] === 16);
  assert.deepEqual(first.status().incoming, [firstLife, hostLife, 16, 25]);
  assert.equal(second.status().incoming, null);
  assert.equal(hostGame.incoming, null);
  firstDown = true;
  await waitFor(() => hostGame.targets?.every(target => target.slot !== 2));

  firstDown = false;
  firstLife = '101_1';
  await waitFor(() => first.status()?.incoming === null && hostGame.targets.some(target => target.life === firstLife));
  damage = [[2, firstLife, 12, 25]];
  await waitFor(() => first.status()?.incoming?.[2] === 12);
  hostLife = '102_0';
  damage = [[2, firstLife, 3, 31]];
  await waitFor(() => first.status()?.incoming?.[1] === hostLife);
  assert.deepEqual(first.status().incoming, [firstLife, hostLife, 3, 31]);
});

test('Estate requires a clean guest map load and reports the final host wave', async t => {
  let hostGame;
  let alive = true;
  let finished = false;
  const enemy = [23, 175, 30, -40, 180];
  const host = await startHost(t, 'survival',
    () => ({ position: alive ? survivalPosition : null, wave: alive ? wave : null, enemies: [enemy], finished }),
    snapshot => { hostGame = snapshot; });
  const address = '127.0.0.2';
  const [, server, mode, fingerprint, token] = host.invite(address).split('/');
  let combatReady = false;
  let frame = 0;
  const remote = joinLobby({ address, port: host.port, invitation: { host: server, mode, fingerprint, token },
    sample: () => ({
      position: survivalPosition, frame: ++frame, help: 0, life: '100_2', combatReady, shot: [1, 0, 90],
    }),
    publish() {}, onClose() {},
  });
  t.after(() => remote.close());
  remote.setReady(true);
  await waitFor(() => host.status().players[1]?.ready);
  host.start(true);
  await waitFor(() => remote.status()?.players[1]?.reload);
  assert.deepEqual(hostGame.targets, []);
  assert.deepEqual(hostGame.shots, []);
  combatReady = true;
  await waitFor(() => hostGame.targets.length === 1 && hostGame.shots.length === 1);
  alive = false;
  await waitFor(() => remote.status().wave === null);
  finished = true;
  await waitFor(() => remote.status()?.result);
  assert.deepEqual(remote.status().result, { reason: 'host_finished', wave });
  assert.equal(remote.status().combat, null);
  assert.ok(remote.status().players.every(player => player.position === null));
  assert.throws(() => host.end(), /no active/);
});

function createUpstreamFixture(root, mode) {
  const mod = join(root, 'mods', mode);
  mkdirSync(join(mod, 'maps'), { recursive: true });
  mkdirSync(join(mod, 'zone'));
  writeFileSync(join(mod, 'info.json'), '{}');
  writeFileSync(join(mod, 'maps', mode === 'specops' ? '_specialops.gsc' : '_so_survival.gsc'), '');
  writeFileSync(join(mod, 'zone', mode === 'specops' ? 'so_killspree_trainer.ff' : 'so_survival_estate.ff'), '');
  return mod;
}

test('Windows game bridge isolates installs, locks each mode and rejects stale or foreign samples', {
  skip: process.platform !== 'win32',
}, async t => {
  const directory = mkdtempSync(join(tmpdir(), 'h2-coop-test-'));
  t.after(() => rmSync(directory, { recursive: true }));
  writeFileSync(join(directory, 'h2-mod.exe'), '');
  const root = gameFolder(directory);
  const campaign = installBridge(root, 'campaign');
  assert.match(campaign, /tds67_campaign/);
  assert.match(readFileSync(campaign, 'utf8'), /local mode = "campaign"/);
  assert.throws(() => installBridge(root, 'specops'), /upstream/);
  const mod = createUpstreamFixture(root, 'specops');
  assert.throws(() => checkBridge(root, 'specops'), /needs an update/);
  const script = installBridge(root, 'specops');
  assert.match(readFileSync(script, 'utf8'), /local mode = "specops"/);
  const ui = join(mod, 'ui_scripts', 'tds67_coop', '__init__.lua');
  assert.match(readFileSync(ui, 'utf8'), /local mode = "specops"/);
  assert.ok(readFileSync(ui, 'utf8').includes(`local release = "${RELEASE}"`));
  assert.match(readFileSync(join(mod, 'scripts', 'tds67_coop_pose.gsc'), 'utf8'), /#using_animtree\("generic_human"\)/);
  writeFileSync(join(mod, 'scripts', 'tds67_coop', 'avatars.lua'), '-- H2 Private Co-op by tds67 / diamondtds\n');
  await assert.rejects(openBridge(root, 'specops'), /needs an update/);
  installBridge(root, 'specops');
  assert.equal(checkBridge(root, 'specops'), mod);

  const bridge = await openBridge(root, 'specops');
  try {
    await assert.rejects(openBridge(root, 'specops'), /already running/);
    bridge.publish({ started: true });
    const runtime = join(mod, 'tds67_coop');
    const { nonce, time } = JSON.parse(readFileSync(join(runtime, 'lobby.json'), 'utf8'));
    const sampleFile = join(runtime, 'position.json');
    const menuFile = join(runtime, 'menu.txt');
    writeFileSync(menuFile, `${nonce} start 12\n`);
    assert.equal(bridge.takeAction(), 'start');
    assert.equal(bridge.takeAction(), null);
    writeFileSync(menuFile, `${nonce} map 13\n`);
    assert.equal(bridge.takeAction(), null);
    writeFileSync(menuFile, `${nonce} combat 14\n`);
    assert.equal(bridge.takeAction(), 'combat');
    writeFileSync(menuFile, `${'a'.repeat(32)} ready 14\n`);
    assert.equal(bridge.takeAction(), null);
    bridge.notice('Ready.');
    bridge.publish({ started: true });
    assert.equal(JSON.parse(readFileSync(join(runtime, 'lobby.json'), 'utf8')).notice, 'Ready.');
    writeFileSync(sampleFile, JSON.stringify({ nonce, time, position }));
    assert.deepEqual(bridge.sample(), { position, wave: null });
    writeFileSync(sampleFile, '{"nonce":');
    assert.deepEqual(bridge.sample(), { position, wave: null });
    await delay(130);
    assert.equal(bridge.sample(), null);
    writeFileSync(sampleFile, JSON.stringify({ nonce, time, position }));
    assert.deepEqual(bridge.sample(), { position, wave: null });
    writeFileSync(sampleFile, JSON.stringify({ nonce: 'foreign', time, position }));
    assert.equal(bridge.sample(), null);
    writeFileSync(sampleFile, JSON.stringify({ nonce, time: String(time), position }));
    assert.equal(bridge.sample(), null);
    writeFileSync(sampleFile, JSON.stringify({ nonce, time: time - 5, position }));
    assert.equal(bridge.sample(), null);
  } finally {
    bridge.close();
  }

  const survivalMod = createUpstreamFixture(root, 'survival');
  installBridge(root, 'survival');
  const survivalBridge = await openBridge(root, 'survival');
  try {
    survivalBridge.publish({ started: false });
    const runtime = join(survivalMod, 'tds67_coop');
    const { nonce } = JSON.parse(readFileSync(join(runtime, 'lobby.json'), 'utf8'));
    writeFileSync(join(runtime, 'menu.txt'), `${nonce} combat 15\n`);
    assert.equal(survivalBridge.takeAction(), 'combat');
    survivalBridge.publish({ started: true });
    const { time } = JSON.parse(readFileSync(join(runtime, 'lobby.json'), 'utf8'));
    writeFileSync(join(runtime, 'position.json'), JSON.stringify({ nonce, time, finished: true, wave }));
    assert.deepEqual(survivalBridge.sample(), { position: null, wave, finished: true });
    survivalBridge.publish({ started: true, result: { reason: 'host_finished' } });
    assert.equal(survivalBridge.sample(), null);
    survivalBridge.publish({ started: false });
    survivalBridge.publish({ started: true });
    const next = JSON.parse(readFileSync(join(runtime, 'lobby.json'), 'utf8'));
    assert.notEqual(next.nonce, nonce);
    assert.equal(survivalBridge.sample(), null);
    writeFileSync(join(runtime, 'position.json'), JSON.stringify({ nonce: next.nonce, time: next.time, position: survivalPosition }));
    assert.deepEqual(survivalBridge.sample(), { position: survivalPosition, wave: null });
  } finally {
    survivalBridge.close();
  }
});

test('a slow game check retries once and matches the right installation', async () => {
  const root = join(tmpdir(), 'H2 Test');
  const timeout = Object.assign(new Error('Scan timed out'), { code: 'ABORT_ERR' });
  let calls = 0;
  const id = await findGame(root, async () => {
    if (++calls === 1) throw timeout;
    return `12|${join(root, 'other', 'h2-mod.exe')}\r\n34|${join(root, 'H2-Mod.exe')}\r\n`;
  });
  assert.equal(id, 34);
  assert.equal(calls, 2);
  calls = 0;
  await assert.rejects(findGame(root, async () => { calls++; throw timeout; }), timeout);
  assert.equal(calls, 2);
});

test('Windows can check for H2 in a folder without a running game', {
  skip: process.platform !== 'win32',
}, async t => {
  const directory = mkdtempSync(join(tmpdir(), 'h2-process-test-'));
  t.after(() => rmSync(directory, { recursive: true }));
  assert.equal(await gameIsRunning(directory), false);
});

test('the game menus can create, join, start and end a shared Pit lobby without terminal input', {
  skip: process.platform !== 'win32',
}, async t => {
  const directory = mkdtempSync(join(tmpdir(), 'h2-menu-test-'));
  const portSocket = createServer();
  portSocket.listen(0, ADDRESS);
  await once(portSocket, 'listening');
  const { port } = portSocket.address();
  await new Promise(resolve => portSocket.close(resolve));

  const services = [];
  t.after(() => {
    for (const service of services) service.close();
    rmSync(directory, { recursive: true });
  });
  let copied = '';
  async function player(id) {
    const root = join(directory, id);
    const mod = createUpstreamFixture(root, 'specops');
    writeFileSync(join(root, 'h2-mod.exe'), '');
    installBridge(root, 'specops');
    const service = await openMenuService(root, 'specops', {
      address: () => id, claim() {}, release() {}, port, deviceAddress: isIPv4,
      clipboard: { read: () => copied, write(value) { copied = value; } },
      decodeInvite(value) {
        const [, host, mode, fingerprint, token] = value.split('/');
        return { host, mode, fingerprint, token };
      },
    });
    services.push(service);
    const statusPath = join(mod, 'tds67_coop', 'control.json');
    const status = () => JSON.parse(readFileSync(statusPath, 'utf8'));
    let idCounter = 0;
    return {
      status,
      send(command, value) {
        const { nonce, ticket } = status();
        const id = `${ticket}_${String(++idCounter).padStart(3, '0')}`;
        writeFileSync(join(mod, 'tds67_coop', 'control-request.json'), JSON.stringify({ nonce, ticket, id, command, value }));
      },
    };
  }
  const host = await player('127.0.0.1');
  const guest = await player('127.0.0.2');
  host.send('host');
  await waitFor(() => host.status().lobby?.you === 1);
  guest.send('copy');
  await waitFor(() => copied === '127.0.0.2');
  copied = '  ' + copied + '\r\n';
  host.send('invite');
  await waitFor(() => copied.startsWith(`h2coop${VERSION}/`));
  assert.ok(!JSON.stringify(host.status()).includes(copied));
  guest.send('join');
  await waitFor(() => guest.status().lobby?.you === 2);
  assert.match(guest.status().message, /Joined/);
  guest.send('ready');
  await waitFor(() => host.status().lobby?.players[1]?.ready);
  host.send('combat', 'pit');
  await waitFor(() => guest.status().lobby?.combat?.map === 'so_killspree_trainer');
  assert.match(guest.status().message, /Load shared map/);
  host.send('end');
  await waitFor(() => guest.status().lobby?.result?.reason === 'host_ended');
  guest.send('leave');
  await waitFor(() => guest.status().role === 'idle');
});

test('the menu resumes after its status directory is temporarily unavailable', {
  skip: process.platform !== 'win32',
}, async t => {
  const root = mkdtempSync(join(tmpdir(), 'h2-menu-retry-'));
  installBridge(root, 'campaign');
  const folder = join(root, 'mods', 'tds67_campaign', 'tds67_coop');
  const service = await openMenuService(root, 'campaign', { release() {} });
  t.after(() => {
    service.close();
    rmSync(root, { recursive: true });
  });
  const status = () => JSON.parse(readFileSync(join(folder, 'control.json'), 'utf8'));
  const initial = status();
  const log = t.mock.method(console, 'error', () => {});
  renameSync(folder, folder + '-offline');
  try {
    await waitFor(() => log.mock.callCount() > 0);
  } finally {
    renameSync(folder + '-offline', folder);
  }
  await waitFor(() => status().ticket !== initial.ticket);
  assert.equal(status().nonce, initial.nonce);
});

test('the Campaign menu passes the local seating request and closes its session', {
  skip: process.platform !== 'win32',
}, async t => {
  const root = mkdtempSync(join(tmpdir(), 'h2-local-menu-'));
  writeFileSync(join(root, 'h2-mod.exe'), '');
  installBridge(root, 'campaign');
  const directory = join(root, 'mods', 'tds67_campaign', 'tds67_coop');
  let request;
  let finish;
  let stops = 0;
  const service = await openMenuService(root, 'campaign', {
    claim() {}, release() {},
    address() { assert.fail('Local play must not require a Tailscale address'); },
    launchLocal(mode, options) {
      request = { mode, options };
      const done = new Promise(resolve => { finish = resolve; });
      return { done, stop() { stops++; finish('Local co-op closed.'); } };
    },
  });
  t.after(() => {
    service.close();
    rmSync(root, { recursive: true });
  });
  const status = () => JSON.parse(readFileSync(join(directory, 'control.json'), 'utf8'));
  function send(command, suffix, value) {
    const { nonce, ticket } = status();
    writeFileSync(join(directory, 'control-request.json'), JSON.stringify({
      nonce, ticket, id: `${ticket}_${suffix}`, command, value,
    }));
  }
  send('local', '001', { players: 2, map: 'trainer' });
  await waitFor(() => status().role === 'local' && Boolean(request));
  assert.deepEqual(request, { mode: 'campaign', options: { players: 2, map: 'trainer' } });
  send('leave', '002');
  await waitFor(() => status().role === 'idle' && stops === 1);
});
