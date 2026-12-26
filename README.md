# H2 Co-op Mod

Play **Modern Warfare 2 Campaign Remastered** with friends on one Windows PC or online.

**[Download Beta 5 for Windows](https://github.com/tds67/h2-coop-mod/releases/download/v0.4.0-beta.5/H2-Co-op-Mod-0.4.0-beta.5.zip)** · [Setup](#what-to-install) · [Split screen](#play-on-one-pc) · [Online play](#play-on-separate-pcs) · [Help](#help)

| Mode | Players | What you share |
| --- | --- | --- |
| Survival | 2–4 | Waves and enemy soldiers. Try **Estate** first. |
| Spec Ops | 2 | Targets and scores in **The Pit**. |
| Campaign | 2 | Targets and scores at the **S.S.D.D. training range**. |

**Other Campaign and Spec Ops missions have limited co-op.** You can see each other move and shoot, but each player has separate enemies, objectives and checkpoints. In Survival, shops, rewards, dogs and bosses can differ between screens.

All three modes ran in two game windows on one PC. Online play and four-player games still need testing.

## What to install

On each PC, start [MW2 Campaign Remastered](https://www.callofduty.com/mw2campaignremastered) once, then close it. Your game folder is the one that contains `MW2CR.exe`.

1. Download [H2-Mod](https://github.com/alicealys/h2-mod#installation). Choose the **develop** build for Spec Ops or Survival. Put `h2-mod.exe` in your game folder. Run it, let it finish updating, then close it.
2. Install [Node.js](https://nodejs.org/en/download) version 22 or newer. Choose **LTS** and the **Windows x64 installer**.
3. If you’re hosting or playing split screen, install [Git for Windows](https://git-scm.com/install/windows) with the default settings. It includes OpenSSL. Skip this step if you already have OpenSSL.
4. For online play, install [Tailscale](https://tailscale.com/download/windows) on each PC.

### Add Spec Ops or Survival

Skip this section for Campaign. For the other modes, create a `mods` folder in your game folder if it’s missing.

- [Spec Ops](https://github.com/alicealys/h2-specops-mod/releases/tag/v3.0.4) — Click **h2-specops-mod.zip** in the release description.
- [Survival](https://github.com/alicealys/h2-survival-mod/releases/tag/v3.0.7) — Under **Assets**, click **h2-survival-mod.zip**.

Extract the ZIP and put the `specops` or `survival` folder inside `mods`. For example, you should see `mods\survival\info.json`. If your browser shows a certificate warning, stop the download.

### Install the mod

1. Close H2. Extract the Beta 5 ZIP and put the whole `h2-private-coop` folder beside `h2-mod.exe`.
2. Open `h2-private-coop`. Run **Install H2 Private Co-op.cmd**, then **Check H2 Private Co-op.cmd**.
3. To play, run **Play H2 Private Co-op.cmd**. Leave the command window open.
4. In the game, select **Private Co-op** and pick a mode. When it loads, open **Private Co-op** again.

## Play on one PC

1. Player 1 uses the keyboard and mouse. Connect one Xbox or XInput controller for each extra player.
2. Choose **Split screen on this PC**, then pick a map and the number of players.
3. H2 opens one window per player. Click Player 1’s window to use the keyboard and mouse.

For other missions, select **Choose a mission on each screen**. Pick the same mission and difficulty in each window.

Closing one window ends the game for everyone. Split-screen saves and settings are temporary.

## Play on separate PCs

Sign in to Tailscale on each PC. If you’re on different Tailscale networks, the host can [share their PC](https://tailscale.com/docs/features/sharing) with each guest. Accept the Tailscale invite before joining the game.

Only invite people you trust. Sharing a PC can expose other services. Use [Tailscale access rules](https://tailscale.com/docs/reference/examples/grants) to limit guests to **TCP port 42174**. Leave router port forwarding off.

Everyone should open the same mode. Then follow these steps in **Private Co-op**.

1. **Host** — Select **Host a private lobby**.
2. **Guest** — Select **Copy my Tailscale IP** and send it privately to the host.
3. **Host** — Copy the guest’s IP. Select **Lobby controls → Invite copied Tailscale IP**. Paste the invite into a private message to that guest.
4. **Guest** — Copy the invite. Select **Join from clipboard**, then **Lobby controls → Ready**.
5. **Host** — Repeat steps 2–4 for each guest. Once everyone is ready, choose **Lobby controls → Select shared map**.
6. **Everyone** — Select **Lobby controls → Load shared map**.

For other Campaign or Spec Ops missions, the host selects **Play other missions** instead of a shared map. Everyone then picks the same mission and difficulty.

## When a player goes down

In **Campaign and Survival**, the team loses when everyone is down. You have 25 seconds to revive a teammate. Stand next to them and hold **F** on the keyboard or **X** on an Xbox controller until they get up.

If a teammate is marked **OUT**, hold the same button when prompted.

- **Survival** — Bring them back between waves for $500 from the host’s balance.
- **Campaign** — Reach the next checkpoint or wait 30 seconds. Bringing them back is free.

In **Spec Ops**, both players fail the mission if either dies. There are no revives.

## Help

<details>
<summary>Menu, map, controller and invite problems</summary>

- **Missing menu or mode** — Close H2. Check the folder names, run **Install** again and start the game with **Play**.
- **Missing Survival map** — Follow the [extra map guide](https://github.com/alicealys/h2-survival-mod#install-extra-maps) on each PC.
- **Split screen won’t start** — Run **Check** to see how many controllers Windows found and whether OpenSSL works. You can ignore the Tailscale warning for split screen.
- **Invite failed** — Each invite works once and expires after 10 minutes. Ask for a new one. If someone disconnects during a match, the host must make a new lobby.

</details>

<details>
<summary>Update or remove the mod</summary>

Close H2 and the command window first.

To update, replace `h2-private-coop` and run **Install** on every PC. Run **Install** again after updating Spec Ops or Survival.

To uninstall, delete `h2-private-coop`, `mods\tds67_campaign` and `ui_scripts\tds67_coop_main`. Inside `mods\specops` and `mods\survival`, remove only these items.

- `scripts\tds67_coop`
- `scripts\tds67_coop_pose.gsc`
- `ui_scripts\tds67_coop`
- `tds67_coop`

</details>

[Report a bug](https://github.com/tds67/h2-coop-mod/issues/new/choose) with the map, player count and what happened. Keep IP addresses and invites private.

## Credits

- **tds67 / diamondtds** — Creator of H2 Co-op Mod
- **Activision, Beenox and Infinity Ward** — Modern Warfare 2 Campaign Remastered
- **H2-Mod creators and contributors** — [H2-Mod](https://github.com/alicealys/h2-mod)
- **fed (alicealys) and contributors** — [Spec Ops](https://github.com/alicealys/h2-specops-mod) and [Survival](https://github.com/alicealys/h2-survival-mod)
