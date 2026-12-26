import { execFileSync } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { checkBridge, gameFolder, installBridge, modFolder, openBridge, RELEASE } from './src/bridge.mjs';
import { hostLobby, joinLobby, makeCredentials } from './src/lobby.mjs';
import { findGame, gameIsRunning, launchGame, openMenuService } from './src/menu-service.mjs';
import { connectedControllers, startLocalSession } from './src/local-play.mjs';
import { isTailnetIp, modeLimit, MODES, parseInvite, sharedMap, PORT, ROUND_RESULTS, MENU_MS, VERSION } from './src/protocol.mjs';

const HOST_MENU = `
  invite <Tailscale IPv4>   Reserve a guest slot and create an invite
  revoke <Tailscale IPv4>   Cancel an unused invite
  kick <slot>              Disconnect a guest
  players                  Show the roster and loaded maps
  start                    Lock the roster and start position sharing
  start combat [map]       Start a supported shared mission
  end                      End the active shared round for everyone
  quit                     Close the lobby
`;
const GUEST_MENU = `
  ready                    Mark yourself ready
  unready                  Clear your ready status
  players                  Show the roster and loaded maps
  quit                     Leave the lobby
`;

function tailnetAddress() {
  let ip;
  try {
    ip = execFileSync('tailscale', ['ip', '-4'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, timeout: 5000,
    }).trim();
  } catch {
    throw new Error('Open Tailscale and connect to your private tailnet before hosting or joining.');
  }
  const adapter = Object.entries(networkInterfaces()).some(([name, addresses]) =>
    /tailscale/i.test(name) && addresses.some(address => address.family === 'IPv4' && address.address === ip));
  if (!isTailnetIp(ip) || !adapter) throw new Error('A local Tailscale IPv4 adapter is required.');
  return ip;
}

function checkSetup(root) {
  console.log(`H2 Private Co-op ${RELEASE}  |  Protocol ${VERSION}  |  Node.js ${process.versions.node}`);
  let issues = 0;
  for (const file of ['MW2CR.exe', 'Data']) {
    if (!existsSync(resolve(root, file))) {
      console.log('[Fix] Missing ' + file + '. Check your game folder.');
      issues++;
    }
  }
  for (const [mode, label] of Object.entries({ campaign: 'Campaign', specops: 'Spec Ops', survival: 'Survival' })) {
    if (mode !== 'campaign' && !existsSync(resolve(root, 'mods', mode))) {
      console.log('[Optional] ' + label + ' is not installed.');
      continue;
    }
    try {
      checkBridge(root, mode);
      console.log('[OK] ' + label + ' co-op files match this version.');
    } catch (error) {
      issues++;
      console.log(error.message);
      console.log('[Fix] Check the ' + label + ' folder and run Install H2 Private Co-op.cmd again.');
    }
  }
  if (issues) process.exitCode = 1;
  console.log('\nPlaying on one PC');
  try {
    const count = connectedControllers().length;
    console.log('XInput controllers found: ' + count + '. Connect one per extra player.');
  } catch (error) { console.log(error.message); }
  console.log('\nHosting online or playing on one PC');
  try {
    makeCredentials();
    console.log('[OK] OpenSSL works.');
  } catch { console.log('Install Git for Windows with the default settings for OpenSSL.'); }
  console.log('\nPlaying on separate PCs');
  try {
    tailnetAddress();
    console.log('[OK] Found a local Tailscale address. This does not test the connection to your friend.');
  } catch { console.log('Install Tailscale and sign in. Skip this for local play.'); }
}

function showPlayers(snapshot) {
  if (!snapshot) {
    console.log('Waiting for the host to accept the invite.');
    return;
  }
  const { players, mode, started, you } = snapshot;
  if (snapshot.result) {
    console.log(ROUND_RESULTS[snapshot.result.reason]);
    if (snapshot.result.wave) console.log(`Last host wave ${snapshot.result.wave.number}`);
    return;
  }
  console.log(`${players.length}/${modeLimit(mode)} players · ${started ? 'In session' : 'In lobby'}`);
  if (snapshot.wave) console.log(`Host wave ${snapshot.wave.number}${snapshot.wave.intermission ? ' (intermission)' : ''}`);
  for (const { slot, ready, position, reload } of players) {
    const name = slot === 1 ? 'Host (P1)' : `Guest P${slot}`;
    const status = started ? (reload ? 'Reload shared map' : position?.map ?? 'Waiting for host map') : (ready ? 'Ready' : 'Not ready');
    console.log(`  ${name}${slot === you ? ' (you)' : ''}  ${status}`);
  }
}

async function menu(input, signal, commands, help, receive) {
  console.log(help);
  while (!input.closed) {
    const line = await input.question('Co-op > ', { signal });
    const [command, ...args] = line.trim().split(/\s+/);
    if (command === 'quit') return;
    if (command === 'help') {
      console.log(help);
    } else if (commands.includes(command)) {
      try { receive(command, args.join(' ')); } catch (error) { console.log(error.message); }
    } else if (command) {
      console.log('Unknown command. Type help to see the menu.');
    }
  }
}

async function play(root) {
  let owner;
  const services = [];
  const stop = () => {
    for (const service of services.splice(0)) service.close();
  };
  process.once('SIGINT', stop);
  try {
    for (const mode of Object.keys(MODES)) {
      try {
        if (!existsSync(resolve(modFolder(root, mode), 'scripts', 'tds67_coop', '__init__.lua'))) continue;
      } catch { continue; }
      services.push(await openMenuService(root, mode, {
        address: tailnetAddress,
        claim(requested) {
          if (owner && owner !== requested) throw new Error('Close the lobby in the other game mode first.');
          owner = requested;
        },
        release(requested) { if (owner === requested) owner = undefined; },
        async launchLocal(requested, options) {
          const launcher = await findGame(root);
          if (!services.length) throw new Error('The co-op launcher closed.');
          return startLocalSession(root, requested, { players: options?.players, map: options?.map, launcher });
        },
      }));
    }
    if (!services.length) throw new Error('Install at least one co-op bridge first.');
    const running = await gameIsRunning(root);
    if (!services.length) return;
    if (!running) {
      const game = launchGame(root);
      await new Promise((done, reject) => { game.once('error', reject); game.once('exit', done); });
    }
    // H2 can replace its own process while loading a mod.
    let absent = 0;
    while (services.length && absent < 8) {
      await delay(1500);
      absent = (await gameIsRunning(root)) ? 0 : absent + 1;
    }
  } finally {
    stop();
    process.removeListener('SIGINT', stop);
  }
}

async function main() {
  const [command, ...arguments_] = process.argv.slice(2);
  if (!command || command === 'help' || command === '--help') {
    console.log(`H2 Private Co-op ${RELEASE} by tds67 / diamondtds\n\n` +
      '  node coop.mjs install <campaign|specops|survival> <game directory>\n' +
      '  node coop.mjs check <campaign|specops|survival> <game directory>\n' +
      '  node coop.mjs doctor <game directory>\n' +
      '  node coop.mjs play <game directory>\n' +
      '  node coop.mjs local <campaign|specops|survival> <players> <game directory> [map]\n' +
      '  node coop.mjs host <campaign|specops|survival> <game directory>\n' +
      '  node coop.mjs join <game directory>');
    return;
  }
  if (Number.parseInt(process.versions.node, 10) < 22) throw new Error('H2 Private Co-op requires Node.js 22 or newer.');
  if (command === 'local') {
    const [mode, count, folder, map] = arguments_;
    if (!folder || !modeLimit(mode) || arguments_.length > 4) throw new Error('Run node coop.mjs help for usage.');
    const root = gameFolder(folder);
    const session = await startLocalSession(root, mode, { players: Number(count), map: map === 'positions' ? false : map, launcher: await findGame(root) });
    const stop = () => session.stop();
    process.once('SIGINT', stop);
    try { console.log(await session.done); } finally { process.removeListener('SIGINT', stop); }
    return;
  }
  if (!['install', 'check', 'host', 'join', 'play', 'doctor'].includes(command)) throw new Error('Unknown command. Run node coop.mjs help.');
  const noMode = command === 'join' || command === 'play' || command === 'doctor';
  const [mode, folder] = noMode ? [null, arguments_[0]] : arguments_;
  if (arguments_.length !== (noMode ? 1 : 2) || !folder || (mode !== null && !modeLimit(mode))) {
    throw new Error('Run node coop.mjs help for usage.');
  }
  const root = gameFolder(resolve(folder));
  if (command === 'doctor') return checkSetup(root);
  if (command === 'play') return play(root);
  if (command === 'install') {
    console.log(`Installed bridge at ${installBridge(root, mode)}`);
    return;
  }
  if (command === 'check') {
    console.log(`Bridge files verified for protocol ${VERSION} at ${checkBridge(root, mode)}`);
    return;
  }

  const address = tailnetAddress();
  const input = createInterface({ input: process.stdin, output: process.stdout });
  const promptAbort = new AbortController();
  let bridge;
  let lobby;
  let menuTimer;
  let shownResult;
  function close() {
    promptAbort.abort();
    input.close();
  }
  input.on('SIGINT', close);
  input.once('close', () => promptAbort.abort());
  process.once('SIGINT', close);

  function listenForMenu() {
    menuTimer = setInterval(() => {
      try {
        const action = bridge.takeAction();
        if (!action) return;
        if (command === 'host' && (action === 'start' || action === 'combat')) {
          lobby.start(action === 'combat');
          bridge.notice(action === 'combat' ? 'Load the shared mission on every PC.' : 'Load the same map on each PC.');
        } else if (command === 'join' && (action === 'ready' || action === 'unready') && !lobby.status()?.started) {
          lobby.setReady(action === 'ready');
          bridge.notice(action === 'ready' ? 'Ready.' : 'Readiness cleared.');
        }
      } catch (error) {
        bridge.notice(error.message);
      }
    }, MENU_MS);
  }

  function publish(snapshot) {
    bridge.publish(snapshot);
    if (snapshot.result && !shownResult) {
      shownResult = snapshot.result;
      console.log(`\n${ROUND_RESULTS[shownResult.reason]}`);
    }
  }

  try {
    if (command === 'host') {
      bridge = await openBridge(root, mode);
      lobby = await hostLobby({ address, mode, credentials: makeCredentials(),
        sample: bridge.sample, publish,
        onError(error) { console.error(error.message); close(); },
      });
      listenForMenu();
      console.log(`Hosting private ${mode} on Tailscale TCP ${PORT}.`);
      await menu(input, promptAbort.signal, ['invite', 'revoke', 'kick', 'players', 'start', 'end'], HOST_MENU, (action, arg) => {
        if (action === 'invite') {
          if (!isTailnetIp(arg)) throw new Error('Enter the guest device’s Tailscale IPv4 address.');
          console.log(`Share this one-use invite privately. It expires in 10 minutes.\n${lobby.invite(arg)}`);
        }
        if (action === 'revoke') console.log(lobby.revoke(arg) ? 'Invite revoked.' : 'No pending invite for that address.');
        if (action === 'kick') console.log(lobby.kick(Number(arg)) ? 'Guest disconnected.' : 'No guest in that slot.');
        if (action === 'players') showPlayers(lobby.status());
        if (action === 'end') lobby.end();
        if (action === 'start') {
          const [kind, map, extra] = arg.split(' ');
          if ((kind && kind !== 'combat') || extra) throw new Error('Use start or start combat [map].');
          lobby.start(kind === 'combat' && (map || true));
          console.log(kind === 'combat' ? `Load ${sharedMap(mode, map || true)} on every PC.` :
            'Position sharing started. Load the same mission and difficulty in H2 on each PC.');
        }
      });
    } else {
      const invite = parseInvite(await input.question('Private invite > ', { signal: promptAbort.signal }));
      bridge = await openBridge(root, invite.mode);
      lobby = joinLobby({ address, invitation: invite, sample: bridge.sample, publish,
        onClose(reason) {
          if (!input.closed) console.log(`\n${reason}`);
          close();
        },
      });
      listenForMenu();
      await menu(input, promptAbort.signal, ['ready', 'unready', 'players'], GUEST_MENU, action => {
        if (action === 'ready' || action === 'unready') {
          lobby.setReady(action === 'ready');
          console.log(action === 'ready' ? 'Ready.' : 'Readiness cleared.');
        }
        if (action === 'players') showPlayers(lobby.status());
      });
    }
  } finally {
    clearInterval(menuTimer);
    close();
    lobby?.close();
    bridge?.close();
    process.removeListener('SIGINT', close);
  }
}

main().catch(error => {
  if (error.code !== 'ABORT_ERR') {
    console.error(error.message);
    process.exitCode = 1;
  }
});
