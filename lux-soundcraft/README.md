# Lux Soundcraft v0.1

Its own thing (Fr Matt, Dec 19, 2026) — not a probationary tenant of
anything. The container serves the mockup mixer HTML and the scripts API
from one origin; the display worker just points a board slot at it later.
Practically independent: severable, portable, same code at St Patrick
(HA add-on, first) and FRMNAS (compose copy, later).

## Phase A — mockup mixer

Channel strips (fader + dB readout, mute, meter), master, MUTE ALL,
status header. Proves the websocket loop, latency, and read-back before
any preset logic exists. No presets, EQ, aux/FX, or snapshots in v0.1.

- Board: `GET /` — enter the board token once (stored on the panel).
- State: `GET /api/state`, live push on `/ws` (token required).
- Scripts (POST, Bearer token): `/api/scripts/set_level`,
  `mute_channel`, `set_master`, `mute_all`. Named scripts only — callers
  never speak mixer parameters.
- Safety: master/channel ceilings clamped server-side; commands expire
  after 1s and are never replayed on reconnect; every script call is
  audit-logged (`/api/audit`, `audit.jsonl` in the data dir); boot and
  reconnect are read-only sync; failure leaves the mixer untouched.
  No token configured = API closed (fail closed).
- Simulated mode (`simulated: true` / `MIXER_MODE=sim`, or no mixer IP):
  full surface against a fake mixer. `npm test` exercises auth, ceilings,
  expiry, scripts, and audit in sim mode.

## Install at St Patrick (Fr Matt, one-time)

1. HA → Settings → Add-ons → Add-on Store → Lux Soundcraft → Install
   (this repo is already in the store).
2. Configuration: set `board_token` (long random), leave
   `simulated: true` and `mixer_ip` empty for the first look.
3. Enable **auto-update** on the add-on; start it.
4. Open `http://<SPJ HA IP>:8796/` on the panel/phone, paste the token,
   confirm the mockup responds (simulated).
5. Later, with Lux: read-only probe of the real mixer (model/IP/map,
   baseline state), then set `mixer_ip`, `simulated: false`, restart —
   first real writes muted/master-down, Fr Matt listening.

Updates after that are Lux's: push + version bump here, Supervisor
builds aarch64 on the Pi and restarts, preserving options and `/data`.
Rollback is a revert push; disabling the add-on leaves the mixer
untouched.

## FRMNAS copy (later)

`compose/docker-compose.yml` + `.env` — same code, env config instead of
add-on options. Not deployed until St Patrick proves it.
