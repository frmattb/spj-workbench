#!/bin/bash
# St Patrick Workbench entrypoint.
#
# Prepares everything persistent under /data on first start, then runs
# sshd in the foreground as the add-on's main process. The adb server is
# started once here so USB and wireless ADB are warm when Lux connects.

set -e

mkdir -p /data/.android /data/.ssh /data/ssh /data/stage /data/work /data/logs
chown -R workbench:workbench /data

# --- SSH host keys (persisted in /data so the host identity is stable) ---
if [ ! -f /data/ssh/ssh_host_ed25519_key ]; then
  ssh-keygen -t ed25519 -f /data/ssh/ssh_host_ed25519_key -N ""
fi
if [ ! -f /data/ssh/ssh_host_rsa_key ]; then
  ssh-keygen -t rsa -b 3072 -f /data/ssh/ssh_host_rsa_key -N ""
fi

# --- Authorized key ---
# The add-on option wins; the baked-in default is Lux's current public key
# (a public key is not a secret; the private half never leaves Lux's VM).
DEFAULT_KEY="ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAINKOhoLDd0CDHJjKeIrMgNs9Qx62XoJsAdCiqPfmGo6e hatch"
OPTION_KEY=""
if [ -f /data/options.json ]; then
  OPTION_KEY="$(jq -r '.authorized_key // ""' /data/options.json)"
fi
if [ -n "$OPTION_KEY" ]; then
  echo "$OPTION_KEY" > /data/.ssh/authorized_keys
else
  echo "$DEFAULT_KEY" > /data/.ssh/authorized_keys
fi
chmod 700 /data/.ssh
chmod 600 /data/.ssh/authorized_keys
chown -R workbench:workbench /data/.ssh

# --- sshd config (written fresh each start; nothing here is state) ---
cat > /etc/ssh/sshd_config <<'EOF'
Port 22
Protocol 2
HostKey /data/ssh/ssh_host_ed25519_key
HostKey /data/ssh/ssh_host_rsa_key
PermitRootLogin no
PasswordAuthentication no
PubkeyAuthentication yes
AllowUsers workbench
UsePAM no
PrintMotd no
Subsystem sftp /usr/lib/openssh/sftp-server
EOF

# --- Warm the adb server (keys persist in /data/.android) ---
su workbench -c 'HOME=/data adb start-server' || true

echo "St Patrick Workbench ready: ssh -p 2223 workbench@<this Pi>"
exec /usr/sbin/sshd -D -e
