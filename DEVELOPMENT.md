# Development

Run `node --test` from this directory. The Windows test suite uses temporary folders and loopback connections. It covers private admission, certificate pinning, menu controls, animation data, combat routing, revives, reloads and round results. The largest simulated session has four players and 24 infantry.

Two-window checks on S.S.D.D., The Pit and Estate exercised vertical aim, recoil and knife animations with scripted guest actions. Estate also passed a host keyboard melee check and showed guest-side infantry walking, running, crouching and going prone. The automated tests run without H2 and cannot check the rendered models.

The original MW2 Spec Ops and MW3 Survival installs were references for how the games organize co-op content. The bridge uses locally loaded H2 models and animations. H2 exposes one native player per instance. A targetable teammate model represents each guest in Survival's host simulation.

## Movement checks

H2 applies movement from the animation clip to an animated model. Calling `moveto` on that model let it drift away from the player. The bridge links the character to a plain parent and moves the parent. The source frame number lets the receiving screen distinguish a late update from a player standing still.

Run `lua test/movement.lua` from this folder with Lua 5.1 or newer. This checks the movement math with delayed frames, direction changes, a pause, a single bad position and a confirmed move across the map. Lua is only needed for this developer test.

In two windows, walk and sprint past the other player, turn around, stop and pause. Check that both screens agree on where the character stopped. In Survival, check that soldiers can still hit the guest and that killed soldiers disappear. A real mission teleport or checkpoint reset can still move a player instantly.

## Team checks

Protocol 8 adds weapon model IDs, team losses, checkpoint returns and buybacks. Update all players together. The tests use local TLS connections and sample game frames. Beta 5 keeps protocol 8. The release number comes from `h2/campaign-info.json`. The installer writes it into each mode’s menu.

Pause during a revive and during a buyback. Check that a repeated frame cannot complete the hold, that the host keeps their cash and that a fresh hold still works. Pause the host in Survival and resume. Check that the guest stays connected and sees the wave again.

For a manual test on Estate, move apart and check that soldiers who see both players can split their fire. Take turns going down. Hold F or controller X to revive, then repeat and let 25 seconds pass. Finish the wave, buy back the eliminated player and check that the host loses $500 once. Try buying back the host too. Check that a new shop opens after its wave and that switching from a pistol to a rifle changes the other screen.

The two-window checks used controlled damage events, a simulated controller press, a simulated checkpoint and a forced wave break. Test a natural Campaign checkpoint and a full Survival match on separate PCs before calling this a stable build. Scripted deaths that bypass the death shield can still interrupt a mission.

The Windows x64 local-play helper and controller adapter are included with their source. To rebuild them with MinGW-w64, run these commands from this folder.

```powershell
g++ -O2 -static -shared -o native/xinput9_1_0.dll native/xinput-seat.cpp native/xinput-seat.def
g++ -O2 -static -municode -o native/local-display.exe native/local-display.cpp -luser32
```

## Manual setup

Run these commands from the project folder. Change the game path and skip any modes you do not use.

```powershell
node coop.mjs install campaign 'D:\Games\Call of Duty Modern Warfare 2 Campaign Remastered'
node coop.mjs install specops 'D:\Games\Call of Duty Modern Warfare 2 Campaign Remastered'
node coop.mjs install survival 'D:\Games\Call of Duty Modern Warfare 2 Campaign Remastered'
node coop.mjs play 'D:\Games\Call of Duty Modern Warfare 2 Campaign Remastered'
```

Run `node coop.mjs help` to see the other commands. The setup checker uses `node coop.mjs doctor <game directory>`. It checks the files, looks for controllers, tests OpenSSL in memory and checks the local Tailscale adapter. It does not start a lobby or print the device address.

## Before a release

1. Run the installer and the setup check. Open each mode from the main menu. Check **Private Co-op** in the pause menu too.
2. In two local windows, walk past the other player, aim up and down, fire and use the knife. Watch the other screen. Check standing, crouching and going prone. Close a window and check that the launcher returns.
3. On separate PCs, check a valid invite, a revoked invite and a second attempt to use the same invite. Check Ready, Clear ready, guest removal and a new lobby after the first round.
4. Play The Pit and S.S.D.D. Check target hits on both screens. On Estate, play through a wave, revive a teammate and make sure late shots and damage do not carry into the next match.
5. Check Survival with four players on separate PCs and with four windows on one PC. Include a guest disconnect and a map reload. Record which cases used real players and which used test clients.
6. Extract the ZIP into an empty folder and run the tests there. Include the co-op project only. Leave out game files, upstream mods, local sessions, personal settings and crash reports.
