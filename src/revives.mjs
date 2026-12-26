const REVIVE_DISTANCE = 96;
const HOLD_MS = 1600;
export const INPUT_TIMEOUT_MS = 700;
const REVIVE_TIMEOUT_MS = 1200;

function fresh(player, time) {
  return player?.position && time - player.sampleTime <= INPUT_TIMEOUT_MS;
}

function near(a, b, map) {
  return a.map === map && b.map === map &&
    (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2 <= REVIVE_DISTANCE ** 2;
}

export function lossReason(mode, players, map, time) {
  const team = [...players.values()];
  if (!map || !team.every(p => fresh(p, time) && p.position.map === map)) return;
  if (mode === 'specops') return team.some(p => p.position.dead) ? 'partner_died' : undefined;
  if (team.every(p => p.position.down)) return 'team_wiped';
}

export function createRevives(mode = 'survival') {
  const held = new Map();
  const issued = new Map();
  const waiting = new Map();
  let id = 0;
  let order;
  let recall;

  return {
    update(players, time, wave, local) {
      const map = players.get(1)?.position?.map;
      recall = undefined;
      // Only host Lua can charge the Survival wallet. Keep one order in flight
      // and repeat its number until a game frame confirms the deduction.
      if (order && local) {
        const target = players.get(order.slot);
        const helper = players.get(order.helper);
        if (!target || !helper || target.life !== order.life || order.host !== local?.life ||
            (target.position && !target.position.dead)) {
          order = undefined;
        } else if (local?.paid === order.id) {
          issued.set(target.slot, { ...order, returned: true });
          order = undefined;
        } else if (!wave?.intermission || wave.number !== order.wave || !fresh(target, time) ||
            !fresh(helper, time) || helper.position.down || local?.cash < 500) {
          order = undefined;
        }
      }
      for (const [slot, ticket] of issued) {
        const player = players.get(slot);
        const helper = players.get(ticket.helper);
        if (ticket.returned) {
          if (!player || player.life !== ticket.life || (player.position && !player.position.dead)) issued.delete(slot);
        } else if (!fresh(player, time) || !fresh(helper, time) || player.life !== ticket.life ||
            helper.life !== ticket.helperLife || ticket.map !== map || helper.position.down || !player.position.down || player.position.dead ||
            !near(helper.position, player.position, map) || time >= ticket.expires) {
          issued.delete(slot);
        }
      }
      for (const target of players.values()) {
        if (!fresh(target, time) || target.position.map !== map) continue;
        if (!target.position.dead) {
          waiting.delete(target.slot);
          continue;
        }
        if (issued.has(target.slot) || order || recall) continue;
        if (mode === 'survival') {
          if (wave?.intermission && local?.cash >= 500) recall = target.slot;
        } else {
          const survivor = [...players.values()].find(p => fresh(p, time) && !p.position.down && p.position.map === map);
          if (!survivor) continue;
          let start = waiting.get(target.slot);
          if (!start || start.life !== target.life || start.map !== map || start.survivorLife !== survivor.life) {
            start = { life: target.life, map, survivorLife: survivor.life, time, checkpoint: survivor.checkpoint ?? 0 };
            waiting.set(target.slot, start);
          }
          if (time - start.time >= 30000 || survivor.checkpoint > start.checkpoint) recall = target.slot;
        }
      }
      for (const slot of held.keys()) {
        if (!players.has(slot)) held.delete(slot);
      }

      for (const helper of players.values()) {
        const target = players.get(helper.help);
        const buy = helper.buy === true;
        if (!fresh(helper, time) || !fresh(target, time) || helper.position.down || !target.position.down ||
            issued.has(target.slot) || (buy ? target.slot !== recall || helper.position.map !== map :
              target.position.dead || !near(helper.position, target.position, map))) {
          held.delete(helper.slot);
          continue;
        }

        // The lobby keeps ticking when a game pauses. Only new input counts.
        const inputTime = helper.sampleTime;
        const start = held.get(helper.slot);
        if (!start || start.target !== target.slot || start.buy !== buy || start.life !== target.life ||
            start.helperLife !== helper.life || start.map !== map || inputTime - start.last > INPUT_TIMEOUT_MS) {
          held.set(helper.slot, { target: target.slot, map, time: inputTime, last: inputTime, buy,
            life: target.life, helperLife: helper.life });
        } else if (inputTime - start.time >= HOLD_MS) {
          const ticket = { id: ++id, helper: helper.slot, life: target.life };
          if (buy && mode === 'survival') {
            order = { ...ticket, slot: target.slot, host: local.life, wave: wave.number };
          } else {
            issued.set(target.slot, { ...ticket, map, helperLife: helper.life, returned: buy, expires: time + REVIVE_TIMEOUT_MS });
          }
          if (buy) recall = undefined;
          held.delete(helper.slot);
        } else {
          start.last = inputTime;
        }
      }
    },
    get order() { return order; },
    get recall() { return recall; },
    forSlot(slot) {
      const ticket = issued.get(slot);
      return ticket ? { id: ticket.id, helper: ticket.helper, ...(ticket.returned ? { returned: true } : {}) } : null;
    },
  };
}
