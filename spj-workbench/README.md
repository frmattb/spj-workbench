# St Patrick Workbench

Lux's general-purpose workbench on the St Patrick Home Assistant Pi —
the St Patrick counterpart of the `lux-workbench` container on FRMNAS.

**What it is for:** hands at that building. Frame and Android work over
USB or wireless ADB (a frame plugs into the Pi, Lux works on it from
anywhere), network diagnostics on the St Patrick LAN, file staging, and
detached jobs (tmux / nohup) that outlive Lux's connection.

**Tools:** adb, fastboot, Python 3, tmux, ping/DNS/nmap/iproute2,
usbutils, git, curl.

**Access:** SSH, key-only, user `workbench`, on the Pi's port **2223**.
The authorized key can be set in the add-on's Configuration tab
(`authorized_key`); left blank it uses Lux's baked-in public key.
LAN/tailnet only — nothing here is exposed to the internet.

**Deliberately narrow:** no Docker socket, no Home Assistant API, no
Supervisor API, no HA config mounts. USB is the one hardware door.
Anything heavier (builds, bulk compute) stays on the servers.

**Persistence:** everything that matters lives in the add-on's `/data`:
ADB keys (`/data/.android`), SSH host keys (`/data/ssh`), staged files
(`/data/stage`), job output (`/data/work`, `/data/logs`). Rebuilding or
updating the add-on loses none of it. If it isn't in this repo or in
`/data`, it's scratch.

**Rebuild from scratch:** add this repository to the Add-on Store,
install, start. That is the whole recipe.
