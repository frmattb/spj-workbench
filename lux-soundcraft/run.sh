#!/bin/sh
# HA add-on: options land in /data/options.json, server reads them directly.
# Compose: env vars carry the same settings. One code path either way.
exec node /app/server.js
