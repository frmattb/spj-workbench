# St Patrick Workbench — Lux's hands at St Patrick.
#
# A deliberately boring Debian userland in the shape of an HA add-on:
# adb/fastboot for frame and Android work, Python for scripting, network
# diagnostics, tmux so jobs can outlive a dropped connection. Everything
# persistent lives in the add-on's /data (ADB keys, SSH host keys, staged
# files, job output); the image itself is disposable and rebuildable from
# this repo alone.
#
# Narrow privileges by design: no Docker socket, no Home Assistant API,
# no Supervisor API, no HA config mounts. USB is the one hardware door,
# for plugging frames into the Pi.

# The base image is hardcoded on purpose: at the first install the
# Supervisor ignored build.yaml's build_from and built on its default
# Alpine base, where apt-get does not exist. The Debian slim images are
# multi-arch (aarch64, armv7, amd64), so no per-arch selection is
# needed and the build no longer depends on build.yaml being honored.
#
# Trixie, not Bookworm: Bookworm's android-tools is 29.0.6, too old for
# modern wireless debugging (no "adb pair", no TLS connect — every
# Android 11+ device needs both). Trixie's android-tools is 34.x.
FROM debian:trixie-slim

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
      openssh-server \
      android-tools-adb android-tools-fastboot \
      python3 python3-pip \
      tmux \
      usbutils procps iproute2 iputils-ping dnsutils nmap \
      git curl wget unzip ca-certificates jq \
      vim-tiny less \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /run/sshd /data

# The workbench user lives in /data so its home (ADB keys, staged work)
# persists across add-on rebuilds and updates. The usermod matters:
# useradd leaves the account locked ("!" password field), and Debian's
# sshd with UsePAM no then refuses even public-key logins. "*" means
# no password login is possible, but the account is not locked.
RUN useradd --home-dir /data --shell /bin/bash --uid 1000 workbench \
    && usermod -p '*' workbench \
    && chown workbench:workbench /data

COPY run.sh /run.sh
RUN chmod +x /run.sh

CMD ["/run.sh"]
