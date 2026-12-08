# CS Server Launcher

A free, open-source launcher and admin panel for **Counter-Strike** and **Source** dedicated servers.
Run private servers for you and your friends, or open them to the public - with settings, mods,
maps, admins, bans and a live console in one place.

No accounts, no subscriptions, no paywalled features. The launcher has **zero npm dependencies** and
uses Valve's free SteamCMD to download the dedicated server files.

![games: CS 1.6, CS:S, CS:GO legacy, CS2, TF2, HL2:DM, DoD:S, L4D2, Garry's Mod, custom](https://img.shields.io/badge/games-CS%201.6%20%7C%20CS%3AS%20%7C%20CS2%20%7C%20TF2%20%7C%20more-f60)

---

## Features

- **One launcher, many games** - Counter-Strike 1.6, CS:S, CS:GO (legacy), CS2, TF2, HL2:DM, DoD:S, L4D2, Garry's Mod, or any custom Source game.
- **Free server installs** - SteamCMD is downloaded automatically and the dedicated server files are fetched anonymously for most games.
- **Server profiles** - run as many servers as you want, each with its own folder, port, config and plugins.
- **Settings editor** - name, map, slots, port, password, LAN/public mode, tickrate, GSLT, workshop collection, custom cvars, raw extra config and MOTD.
- **Mods & plugins** - install SourceMod / MetaMod / AMX Mod X and other addons from a `.zip` file or URL, manage addons, maps and the map cycle.
- **Admin tools** - players list, kick, ban, unban, ban list, admin list editor (SourceMod `admins.cfg` / AMXX `users.ini`), RCON console.
- **Live console** - watch server output, send commands, with an RCON console as a fallback.
- **Private or public** - LAN mode, join passwords, port/connect info, firewall hints, and GSLT support for public listing.
- **File editor** - browse and edit any config file under the server folder.
- **Cross-platform** - Windows, Linux and macOS (Node.js 18+).

---

## Supported games

The SteamCMD **dedicated server app id** is not the same as the game's store app id.
The launcher fills these in for you; they can be overridden per profile in **Settings → Advanced**.

| Game | Dedicated server app | Notes |
| --- | --- | --- |
| Counter-Strike 1.6 | `90` (+ `mod cstrike`) | HLDS. Add AMX Mod X for admin menus. |
| Counter-Strike: Source | `232330` | SourceMod + MetaMod recommended. |
| Counter-Strike: Global Offensive (legacy) | `740` | Valve replaced it with CS2; files may no longer be available. |
| Counter-Strike 2 | `730` | Public servers need a free GSLT. |
| Team Fortress 2 | `232250` | |
| Half-Life 2: Deathmatch | `232370` | |
| Day of Defeat: Source | `232290` | |
| Left 4 Dead 2 | `222860` | |
| Garry's Mod | `4020` | Some regions require an account that owns the game. |
| Custom Source / Source 2 | your app id | Set app id, executable, game folder and config path in Settings. |

For a **Steam Game Server Login Token (GSLT)** create it at
[steamcommunity.com/dev/managegameservers](https://steamcommunity.com/dev/managegameservers)
using the game's app id (for example `730` for CS2, `240` for CS:S, `440` for TF2, `4000` for Garry's Mod).
CS 1.6/HLDS does not need one.

---

## Requirements

- **Node.js 18 or newer** - free from [nodejs.org](https://nodejs.org/).
- A 64-bit OS. Windows 10/11, modern Linux or macOS.
- Disk space for the game server files (several GB, game dependent).
- Internet access for the first install.

No `npm install` is needed - there are no dependencies.

---

## Quick start

**Windows:** double-click `launcher.bat` (or run `node server.js`).

**Linux / macOS:**

```sh
./launcher.sh
# or
node server.js
```

The launcher opens `http://127.0.0.1:27100` in your browser. If the port is busy it tries the next
ones automatically. Use `node server.js --no-open` to skip opening a browser, or set `PORT=...`.

### Create and run your first server

1. Click **+ New server**, pick a game and give the profile a name.
2. On **Overview**, click **Install server files**. SteamCMD downloads the dedicated server
   (the first run also updates SteamCMD itself). Watch the log; it can take a while.
3. Open **Settings** and set at least:
   - an **RCON password** (required for admin features),
   - the **map**, **slots**, **port** and **server name**,
   - **LAN mode** on for a private server, or off for internet play.
4. Click **Save settings** (this writes `server.cfg`).
5. Click **Start**. Watch the **Console** tab. If the server exits immediately, the console shows why.

The default install folder is `servers/<profile-name>/` inside the launcher folder.

---

## Private vs public servers

### Private / LAN (default)

`sv_lan 1` - the server is not announced publicly. People on your network can join using your LAN
address shown on the Overview tab. Good for a quick match with friends on the same network.

### Private over the internet

- Turn **LAN mode** off, set a **join password**, and optionally a GSLT.
- Forward the game port on your router (see below).
- Share your public IP + port and the password.

### Public server

- Turn **LAN mode** off and leave the join password empty.
- For **CS2** you need a GSLT, otherwise players cannot find or join the server.
- Forward the port and allow it in your firewall.

### Ports

| Port | Protocol | Purpose |
| --- | --- | --- |
| game port (default `27015`) | **UDP** | game traffic - required |
| game port | **TCP** | RCON / admin console (Source, CS2) |
| game port + 1 | UDP | HLTV / SourceTV (optional) |

Forward **UDP and TCP** for the game port on your router, to your PC's LAN IP.
Windows firewall (run in an admin terminal, replace the port if you changed it):

```bat
netsh advfirewall firewall add rule name="CS Server 27015 UDP" dir=in action=allow protocol=UDP localport=27015
netsh advfirewall firewall add rule name="CS Server 27015 TCP" dir=in action=allow protocol=TCP localport=27015
```

The launcher's web UI only listens on `127.0.0.1`, so you never need to expose port 27100.

---

## Admin, admins and bans

1. Set an **RCON password** in Settings and start the server.
2. **Admin → Test RCON** should say it connected. The Admin tab then gives you:
   - **Players** - kick or ban connected players.
   - **RCON console** - run any server command (`status`, `changelevel`, `say ...`, ...).
   - **Bans** - read the engine ban files and unban entries.
   - **Admins** - edit SourceMod `admins.cfg` or AMXX `users.ini` from a table, save, then
     **Reload on server**.

For a real in-game admin menu install an admin plugin from **Mods & maps**:

- **Source games (CS:S, CS2, TF2, ...)**: [MetaMod:Source](https://www.sourcemm.net/downloads.php) + [SourceMod](https://www.sourcemod.net/downloads.php).
- **CS 1.6**: [AMX Mod X](https://www.amxmodx.org/downloads.php).

Download the `.zip`, then paste its path (or a URL) into **Mods & maps → Install a .zip addon**.
The archive is extracted into the game folder, so packages containing `addons/sourcemod` or
`addons/amxmodx` land where they belong. Only install addons you trust.

Admin entries need a SteamID (`STEAM_0:1:123456`). In SourceMod, flag `z` is full root admin.

---

## Mods, maps and workshop

- **Plugins / addons** - install `.zip` packages as above, or drop files in manually. The addons list
  shows what is installed and has a button to open the folder.
- **Maps** - add a `.bsp` or `.bsp.bz2` file by path, tick maps to build the map cycle, then save.
- **Map changes** - use the RCON console or the quick action on the Overview.
- **Workshop** - enter a workshop collection id in Settings; it is passed as
  `+host_workshop_collection` for games that support it.
- **FastDL** - host `maps/`, `materials/`, `models/`, `sound/` on a web server and set
  `sv_downloadurl` in **Custom cvars**. Clients then download custom content from there.

---

## Where things are stored

```
cs-server-launcher/
  data/profiles.json       server profiles and settings (includes RCON passwords)
  data/logs/<id>.log       captured server console output
  servers/<profile>/       downloaded game server files
  steamcmd/                SteamCMD itself
```

Delete a profile in the launcher to forget it; the downloaded server files stay in `servers/` so you
can reuse disk space intentionally. Back up `data/` if you want to keep your profiles.

---

## Security notes

- The launcher UI is bound to `127.0.0.1` and is meant for your own machine. It can run programs and
  edit files - never expose it to the internet or run it as a remote admin panel.
- RCON passwords are stored in plain text in `data/profiles.json` (like `server.cfg` itself). Use a
  unique password and do not share the data folder.
- Use a strong RCON password on public servers. RCON over the internet is not encrypted by the game.
- Addons and plugins run with the server's privileges - only install things you trust.
- Server installs come from Valve's SteamCMD; the launcher only downloads the official SteamCMD URL.

---

## Troubleshooting

**"Server files are not installed yet"** - click Install / Update. If you use an executable override,
make sure the path is correct (Settings → Advanced).

**SteamCMD fails or hangs** - check disk space and your connection. Some games (for example Garry's
Mod in some regions) need a Steam account that owns the game: set the SteamCMD login in Settings, or
run `steamcmd` manually once to cache the login. The full SteamCMD output is shown in the install window.

**"Port is already in use"** - another server or program uses that port. Stop it or change the port in
Settings (each profile needs its own port).

**RCON errors** - the server must be running, the RCON password must match the one in `server.cfg`
(restart after changing it), and the TCP port must not be blocked.

**Server exits immediately** - read the Console tab. Common causes: a map that is not installed, a bad
extra launch argument, missing server files, or a wrong executable override.

**CS2 is not visible publicly** - create a GSLT for app `730`, paste it in Settings, turn LAN mode
off, restart, and forward the UDP port. Also check that the token is not already used by another
server (each running server needs its own token).

**CS2 slots look wrong** - CS2 is driven by `game_type` / `game_mode`; `+maxplayers` may be ignored
for some modes. Set those cvars in Custom cvars.

**Plugins do not load** - install MetaMod *and* SourceMod for Source games, check the Console for
plugin errors, and use the correct game folder. Save admins and run "Reload on server" afterwards.

---

## Extending the game list

Games live in `lib/games.js` as plain data (`GAMES` array). Copy an entry and adjust the SteamCMD app
id, executable, game folder, config path, map folder and admin type. Restart the launcher and the new
game appears in the New server dialog. The **Custom Source** entry lets you try a game without
touching code by overriding the app id, executable and folders per profile.

---

## Development

```sh
node server.js --no-open     # run the launcher
npm test                     # or: node --test   (32 tests, no dependencies)
```

Layout: `server.js` (HTTP API), `lib/` (rcon, steamcmd, server process manager, config and admin file
helpers, zip extractor), `public/` (vanilla JS UI). No build step.

---

## License

MIT. Free to use, modify and share.
