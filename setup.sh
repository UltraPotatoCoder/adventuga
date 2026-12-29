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

# The port the app listens on.
APP_PORT=8080

# The address people use, such as https://adventuga.your-name.ts.net
# Leave it empty while you use the app on your home network only.
PUBLIC_URL=

# Set to true only when every visitor comes through a tunnel or proxy.
TRUST_PROXY=false

# Set to false to stop new people from creating accounts.
SIGNUPS_OPEN=true
EOF
echo "Created .env. Now start the app with: docker compose up -d --build"
