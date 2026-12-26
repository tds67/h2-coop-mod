# H2 Co-op Mod

Play **Modern Warfare 2 Campaign Remastered** with friends on one Windows PC or on separate PCs. Made by **tds67 / diamondtds**.

**[Download Beta 5 for Windows](https://github.com/tds67/h2-coop-mod/releases/download/v0.4.0-beta.5/H2-Co-op-Mod-0.4.0-beta.5.zip)** · [Release notes](https://github.com/tds67/h2-coop-mod/releases/tag/v0.4.0-beta.5) · [Report a bug](https://github.com/tds67/h2-coop-mod/issues/new/choose)

[What you need](#what-to-install) · [Install](#install-the-mod) · [One PC](#play-on-one-pc) · [Online](#play-on-separate-pcs) · [Revives](#when-a-player-goes-down) · [Help](#help)

**This is a beta.** Two local players have been tested in all three modes. Online play and four real players still need testing. For your first match, try **Survival → Estate**.

| Mode | Players | What you can do together |
| --- | --- | --- |
| Survival | 2–4 | Fight the host’s soldiers, follow the host’s wave and revive teammates. |
| Spec Ops | 2 | Hit targets and share the score in The Pit. |
| Campaign | 2 | Hit targets and share the score in the S.S.D.D. training range. |

**Other Campaign and Spec Ops missions have limited co-op.** On the same map, you can see each other move and use weapons. The team rules still apply. Each screen has its own enemies, objectives, cutscenes and checkpoints. Scripted deaths or failed objectives can still restart a mission on one screen. Survival shops, rewards, dogs and bosses can differ between screens.

## What to install

Every PC needs these three things.

1. [Modern Warfare 2 Campaign Remastered](https://www.callofduty.com/mw2campaignremastered) for PC. Start the game once, then close it.
2. [H2-Mod](https://github.com/alicealys/h2-mod#installation). Choose the **develop** build for Spec Ops and Survival. Put `h2-mod.exe` beside `MW2CR.exe`. Open H2, let it finish setup, then close it.
3. [Node.js](https://nodejs.org/en/download). Choose **LTS**, **Windows** and the **x64 installer**. Version 22 or newer works.

| If you want to… | You also need… |
| --- | --- |
| Host a game or play on one PC | [Git for Windows](https://git-scm.com/install/windows) with the default settings. It includes OpenSSL. If **Check** says OpenSSL works, you can skip Git. |
| Play on separate PCs | [Tailscale for Windows](https://tailscale.com/download/windows) on each PC. |
| Play Spec Ops | [Spec Ops v3.0.4](https://github.com/alicealys/h2-specops-mod/releases/tag/v3.0.4). |
| Play Survival | [Survival v3.0.7](https://github.com/alicealys/h2-survival-mod/releases/tag/v3.0.7). It may say 3.0.6 in the game menu. |

Campaign needs no extra mode download. You do not need the original MW2 or MW3.

## Install the mod

**Already have an older version?** Close H2 and the co-op command window. Replace the `h2-private-coop` folder and repeat steps 4 and 5 on each PC. **Check** should show `0.4.0-beta.5`.

**First time?** Follow these steps on each PC. If your browser shows a certificate warning, stop the download. Use the links above to check the creator’s page for help.

1. Close H2. Open the game folder that contains `MW2CR.exe`.
2. If you want Spec Ops or Survival, create a folder called `mods` in the game folder. Skip this step for Campaign.
   - **Spec Ops** — Open the [Spec Ops release](https://github.com/alicealys/h2-specops-mod/releases/tag/v3.0.4). Click **h2-specops-mod.zip** in the release description. Extract it and put the `specops` folder inside `mods`.
   - **Survival** — Open the [Survival release](https://github.com/alicealys/h2-survival-mod/releases/tag/v3.0.7). Under **Assets**, click **h2-survival-mod.zip**. Extract it and put the `survival` folder inside `mods`.
3. [Download H2 Co-op Mod](https://github.com/tds67/h2-coop-mod/releases/download/v0.4.0-beta.5/H2-Co-op-Mod-0.4.0-beta.5.zip). Extract the ZIP. Put the whole `h2-private-coop` folder beside `h2-mod.exe`. The game menu calls it **Private Co-op**.
4. Open `h2-private-coop`. Double-click **Install H2 Private Co-op.cmd**. Then run **Check H2 Private Co-op.cmd** to check your setup.
5. Double-click **Play H2 Private Co-op.cmd** each time you want to play. Leave its command window open while playing.

Your folders should look like this if you have all three modes.

```text
Game folder
├── MW2CR.exe
├── h2-mod.exe
├── h2-private-coop
│   ├── Install H2 Private Co-op.cmd
│   ├── Check H2 Private Co-op.cmd
│   └── Play H2 Private Co-op.cmd
└── mods
    ├── specops
    │   └── info.json
    ├── survival
    │   └── info.json
    └── tds67_campaign
        └── info.json
```

The installer creates `tds67_campaign`. Keep the other files that came with each download.

**Extra Survival maps** are optional. Estate and Favela Escape come with Survival. For Backlot, Broadcast, Chinatown, Crash or Vacant, follow the [Survival map guide](https://github.com/alicealys/h2-survival-mod#install-extra-maps). Each PC needs the same map. Merge the downloaded `zone` folder into `mods\survival`, then restart H2.

## Play on one PC

1. Connect one Xbox or XInput controller for each extra player. Player 1 uses the keyboard and mouse. Four players need three controllers.
2. Start **Play H2 Private Co-op.cmd**. Choose **Private Co-op** and pick a mode.
3. When the mode opens, choose **Private Co-op → Split screen on this PC**.
4. Pick a shared map and the number of players. H2 opens a separate window for each player and arranges them on your screen. Accept any first-run prompts in each window.
5. Click Player 1’s window for keyboard and mouse control. Move a few steps apart if you start in the same spot.

To play a different mission, pick **Choose a mission on each screen** and select the same mission and difficulty in every window. For shared Survival waves, always pick a shared map.

Open **Pause → Private Co-op** to see the players. Closing one game window ends the session for everyone. Local saves and settings are temporary. You can skip Tailscale for this mode.

## Play on separate PCs

### Connect your PCs

Each player signs in to Tailscale. If you already use the same private Tailscale network, check that the guests can reach the host. Otherwise, the host can [share the host PC with a friend](https://tailscale.com/docs/features/sharing). The friend accepts that invitation first.

Tailscale sharing can give access to other services on the host PC. Use [Tailscale access rules](https://tailscale.com/docs/reference/examples/grants) to limit access to trusted guests on **TCP 42174**. Check for broader rules too. Leave router port forwarding off. Only play with people you trust. No mod can guarantee protection against every attack.

### Start a match

Everyone opens **Play H2 Private Co-op.cmd**, picks **Private Co-op** and chooses the same mode. Open **Private Co-op** again when the mode loads.

1. **Host** — Choose **Host a private lobby**.
2. **Guest** — Choose **Copy my Tailscale IP**. Paste it into a private message to the host.
3. **Host** — Copy that address. Choose **Lobby controls → Invite copied Tailscale IP**. The game copies an invite. Paste it into a private message to that guest.
4. **Guest** — Copy the whole invite. Choose **Join from clipboard**. When you see **(you)** in the lobby, select **Lobby controls → Ready**.
5. **Host** — Repeat steps 2–4 for each guest. When everyone is ready, choose **Lobby controls → Select shared map** and pick a map.
6. **Everyone** — Choose **Lobby controls → Load shared map**. Wait for everyone to load before starting the course.

Each game invite works once for one guest and expires after 10 minutes. The host can cancel it under **Revoke a pending invite**. If you get disconnected after the match starts, the host needs to make a new lobby.

For other Campaign or Spec Ops missions, the host picks **Play other missions** in step 5. Everyone then picks the same mission and difficulty from the regular game menu.

### During the game

- In Survival, wait for the wave to end before using newly unlocked shops. Each player buys their own weapons. Guests get an extra $1,000 per completed wave because the host receives the kill rewards.
- In training, follow the host through the course. Guests see the host’s target count and timer.
- Open **Pause → Private Co-op → Lobby controls** to leave or manage the lobby. If the host pauses, wait for them to resume before shooting. The host can use **End shared round** to stop the match.
- To play again, the host closes the old lobby, makes a new one and sends fresh invites.

## When a player goes down

- **Survival and Campaign** keep going while anyone is standing. If everyone goes down, the team loses.
- **Revive** a teammate within 25 seconds. Stand close, with nothing between you, and hold **F** on the keyboard or **X** on an Xbox controller for about 2 seconds. Keep holding until they stand up. If you changed your keys, use your **Use** key.
- If you pause, switch targets or lose the prompt, release the button and hold it again.
- **Survival** lets you buy back a player marked **OUT** between waves. When the prompt appears, hold **F** or **X**. Each return costs **$500 from the host’s balance**, even if a guest buys the host back. Release the button before buying back another player.
- **Campaign** has no cash or wave breaks. After someone is marked **OUT**, reach the next checkpoint or wait 30 seconds. Hold **F** or **X** when prompted to bring them back for free. They get up where they fell.
- **Spec Ops** fails for both players if either dies. There are no revives or buybacks.

## Help

| Problem | What to try |
| --- | --- |
| Private Co-op is missing or says “Companion unavailable” | Close H2. Run **Install**, then start the game with **Play H2 Private Co-op.cmd**. Keep the command window open. |
| A mode is missing | Check the folder layout above. For example, `info.json` belongs in `mods\survival`, one level below `mods`. Run **Install** again. |
| A map is missing | Check the extra map guide above. Make sure every PC has the map. |
| You cannot host or open split screen | Run **Check**. Check OpenSSL and the number of controllers. A Tailscale warning only matters for separate PCs. |
| An invite fails | Check that both PCs have the same mod version and mode. Check Tailscale, then ask for a fresh game invite. |
| A guest sees “Reload map” | Go back to the mode menu. Once the host picks the shared map, use **Lobby controls → Load shared map**. |
| Split screen runs slowly | Lower the graphics settings or use fewer windows. Each window runs a copy of the game. |
| A teammate still jumps while running | Run **Check H2 Private Co-op.cmd** on each PC. Check that everyone has the same version. If the problem continues, tell us which screen saw it and whether it happened after a pause or a checkpoint. |

**After updating Spec Ops or Survival**, run **Install H2 Private Co-op.cmd** again.

**To remove**, close the game and the command window. Delete `h2-private-coop`, `mods\tds67_campaign` and `ui_scripts\tds67_coop_main`. Inside each installed `mods\specops` and `mods\survival` folder, remove only these co-op files and folders.

- `scripts\tds67_coop`
- `scripts\tds67_coop_pose.gsc`
- `ui_scripts\tds67_coop`
- `tds67_coop`

## Check your download (optional)

Open the folder with the ZIP. Right-click an empty space and choose **Open in Terminal**. In PowerShell, run this command.

```powershell
Get-FileHash ".\H2-Co-op-Mod-0.4.0-beta.5.zip" -Algorithm SHA256
```

Compare the **Hash** with the first value in the [checksum file](https://github.com/tds67/h2-coop-mod/releases/download/v0.4.0-beta.5/H2-Co-op-Mod-0.4.0-beta.5.zip.sha256). Uppercase and lowercase letters mean the same thing. If they differ, delete the ZIP and download it again.

## Testing and feedback

If the map lacks a weapon, you may see a different gun in your teammate’s hands. Gun flashes and bullet trails can vary by map. The mod uses simpler rules for damage from guest shots. Bullet marks may look different on each screen.

To [report a bug](https://github.com/tds67/h2-coop-mod/issues/new/choose), include the mode, map, number of players, which screen had the problem and what happened just before it. Keep IP addresses, invites, saves and crash dumps private. See [Development](DEVELOPMENT.md) for tests and build instructions.

## Credits

- **tds67 / diamondtds** — Creator of H2 Co-op Mod.
- **Activision, Beenox and Infinity Ward** — Modern Warfare 2 Campaign Remastered.
- **H2-Mod creators and contributors** — [H2-Mod](https://github.com/alicealys/h2-mod).
- **fed (alicealys) and contributors** — [Spec Ops](https://github.com/alicealys/h2-specops-mod) and [Survival](https://github.com/alicealys/h2-survival-mod).
