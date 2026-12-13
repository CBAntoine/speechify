#!/bin/bash
# Clip Factory: the user data for a new Ubuntu 24.04 server (cloud-init runs it
# once, as root, on first boot). It fetches deploy/server-setup.sh at the
# branch's current commit and runs it: about 20 minutes, then the app is at
# https://<the server's name>/.
#
# Replace __CF_SETUP_TOKEN__ with a long random string before using it: the
# login is chosen through https://<the server's name>/__setup/<that string>.
# Left as it is, the server makes its own and keeps the link in
# /root/clipfactory-setup-link.txt.
set -euo pipefail
export CF_REPO="https://github.com/CBAntoine/speechify.git"
export CF_BRANCH="ccr-561a527c-v3j58p"
export CF_SETUP_TOKEN="__CF_SETUP_TOKEN__"
export DEBIAN_FRONTEND=noninteractive

command -v git >/dev/null || { apt-get update -q && apt-get install -y -q git; }
for try in 1 2 3 4 5 6; do
  sha=$(git ls-remote "$CF_REPO" "refs/heads/$CF_BRANCH" | cut -f1) && [ -n "$sha" ] && break
  echo "Can't reach GitHub yet (try $try)"
  sleep 10
done
raw="${CF_REPO%.git}"
raw="${raw/https:\/\/github.com\//https://raw.githubusercontent.com/}"
curl -fsSL --retry 5 -o /usr/local/sbin/clipfactory-setup "$raw/$sha/clipfactory/deploy/server-setup.sh"
chmod 0755 /usr/local/sbin/clipfactory-setup
/usr/local/sbin/clipfactory-setup install "$sha"
