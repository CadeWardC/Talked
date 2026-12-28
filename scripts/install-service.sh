#!/usr/bin/env bash
# Runs the bot in the background and starts it whenever this computer boots.
# Run it as your normal user, not with sudo.
set -euo pipefail

if [ "$(id -u)" = 0 ]; then echo "Run this without sudo."; exit 1; fi

dir="$(cd "$(dirname "$0")/.." && pwd)"
node="$(readlink -f "$(command -v node)")"
unit="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/talked.service"

if ! grep -q '^DISCORD_TOKEN=.' "$dir/.env" 2>/dev/null; then
  echo "Paste your bot token into $dir/.env first."; exit 1
fi

mkdir -p "$(dirname "$unit")"
cat > "$unit" <<UNIT
[Unit]
Description=Talked Discord bot

[Service]
WorkingDirectory=$dir
ExecStart="$node" src/index.js
Restart=always
RestartSec=30
TimeoutStopSec=15
Nice=5

[Install]
WantedBy=default.target
UNIT

systemctl --user daemon-reload
systemctl --user enable talked
systemctl --user restart talked
loginctl enable-linger "$USER" || echo "Could not turn on start-at-boot. Try: sudo loginctl enable-linger $USER"

echo "Talked is running in the background."
echo "See what it's doing:  journalctl --user -u talked -f"
echo "Stop it for good:     systemctl --user disable --now talked"
