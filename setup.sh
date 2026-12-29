#!/bin/sh
# Creates the settings file with a random database password. Safe to run again.
set -eu
cd "$(dirname "$0")"

if [ -e .env ]; then
  echo ".env already exists, so nothing was changed."
  exit 0
fi

password=$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')
umask 077
cat > .env <<EOF
# Database password. It is fixed when the app first starts, so keep this file.
POSTGRES_PASSWORD=$password

# The port the app listens on, and who can reach it directly:
# 0.0.0.0 is your whole home network, 127.0.0.1 is this machine only.
APP_PORT=8080
APP_BIND=0.0.0.0

# The address people use, such as https://adventuga.your-name.ts.net (go-online.sh fills this in).
# Leave it empty while you use the app on your home network only.
PUBLIC_URL=

# Set to true only when every visitor comes through a tunnel or proxy.
TRUST_PROXY=false

# Set to false to stop new people from creating accounts.
SIGNUPS_OPEN=true

# How many days of backups to keep in the backups folder.
KEEP_DAYS=14
EOF
echo "Created .env. Now start the app with: sudo docker compose up -d --build"
