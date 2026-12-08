# Changelog

## 1.0.2 — 2026-12-08

- Fix SSH login being refused: useradd leaves the workbench account
  locked (a "!" password field), and Debian's sshd with UsePAM no
  refuses even public-key logins for locked accounts. The image now
  sets the password field to "*" (no password, not locked), so the
  key-only login works while password login stays off.

## 1.0.1 — 2026-12-08

- Fix the first install's build failure: hardcode the Debian base image
  in the Dockerfile. The Supervisor had ignored build.yaml's build_from
  and built on its Alpine default, where apt-get does not exist.

## 1.0.0 — 2026-12-08

- First build: adb/fastboot, Python 3, tmux, network diagnostics,
  key-only SSH on port 2223, /data persistence, USB access for frames.
