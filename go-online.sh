#!/bin/sh
# Gives Adventuga a public https address with Tailscale Funnel: sudo ./go-online.sh
set -eu
cd "$(dirname "$0")"

fail() { echo "$1" >&2; exit 1; }

[ "$(id -u)" = 0 ] || fail "Please run this as: sudo ./go-online.sh"
[ -f .env ] || fail "Run ./setup.sh first."
command -v tailscale >/dev/null || fail "Tailscale is not installed yet. See https://tailscale.com/docs/install/linux"
status=$(tailscale status --json --peers=false 2>/dev/null) || fail "Tailscale is not running. Try: sudo tailscale up --hostname=adventuga"
echo "$status" | grep -q '"BackendState": *"Running"' || fail "Log in to Tailscale first: sudo tailscale up --hostname=adventuga"

name=$(echo "$status" | sed -n 's/.*"DNSName": *"\([^"]*\)\.".*/\1/p' | head -n 1)
[ -n "$name" ] || fail "Tailscale did not give this machine a name. Turn on MagicDNS at https://login.tailscale.com/admin/dns"

port=$(sed -n 's/^APP_PORT=//p' .env)
echo "If Tailscale shows a link now, open it and allow Funnel. This script then goes on."
tailscale funnel --bg "${port:-8080}"

# Writes NAME=value into .env, replacing the line if it is there.
setting() {
  if grep -q "^$1=" .env; then
    sed -i "s|^$1=.*|$1=$2|" .env
  else
    echo "$1=$2" >> .env
  fi
}
setting PUBLIC_URL "https://$name"
setting TRUST_PROXY true
# From now on the only way in is the encrypted address.
setting APP_BIND 127.0.0.1

docker compose up -d
echo
echo "Adventuga is online at https://$name"
echo "A new address can take up to 10 minutes to work everywhere."
echo "To take it offline again: sudo tailscale funnel reset"
