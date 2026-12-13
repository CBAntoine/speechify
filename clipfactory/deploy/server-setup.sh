#!/usr/bin/env bash
# Clip Factory on a cloud server (Ubuntu 24.04). Run as root.
#
#   clipfactory-setup install [commit]   set everything up (the server's first boot runs this)
#   clipfactory-setup update             if the branch moved and no job is running: pull, rebuild,
#                                        restart (a timer runs this every 10 minutes)
#   clipfactory-setup status             what's deployed and running
#
# The app is served at https://<this server's name>/ behind a login
# (deploy/auth-gate.mjs). The name is the one the host gives the server's
# address (Akamai/Linode: 1-2-3-4.ip.linodeusercontent.com), so no domain is
# needed; set CF_HOSTNAME to use your own. The login is chosen once, through
# the setup link https://<name>/__setup/<CF_SETUP_TOKEN>.
#
# Root only ever runs a copy of this script fetched from GitHub at an exact
# commit, never a file from the app's checkout (which the app's user owns).
# Logs: /var/log/clipfactory-setup.log. Safe to run again.
set -Eeuo pipefail

_repo=${CF_REPO:-} _branch=${CF_BRANCH:-} _host=${CF_HOSTNAME:-}
CF_CONF=/etc/clipfactory/setup.env
# shellcheck source=/dev/null
[[ -r $CF_CONF ]] && . "$CF_CONF"
CF_REPO=${_repo:-${CF_REPO:-https://github.com/CBAntoine/speechify.git}}
CF_BRANCH=${_branch:-${CF_BRANCH:-ccr-561a527c-v3j58p}}
CF_HOSTNAME=${_host:-${CF_HOSTNAME:-}}
CF_SETUP_TOKEN=${CF_SETUP_TOKEN:-}
[[ $CF_SETUP_TOKEN == __* ]] && CF_SETUP_TOKEN="" # the user-data placeholder, never filled in

CF_USER=clipfactory
CF_HOME=/home/$CF_USER
CF_SRC=$CF_HOME/speechify
CF_APP=$CF_SRC/clipfactory
CF_ETC=/etc/clipfactory
CF_STATE=/var/lib/clipfactory            # the app's user: the login file
CF_DEPLOY=/var/lib/clipfactory-deploy    # root only: what's deployed, what failed
CF_WWW=${CF_WWW:-/var/www/clipfactory}   # the page Caddy shows while the app is down
CF_LOG=${CF_LOG:-/var/log/clipfactory-setup.log}
CADDYFILE=${CADDYFILE:-/etc/caddy/Caddyfile}
SELF=/usr/local/sbin/clipfactory-setup
APP_PORT=3200
GATE_PORT=3201

# ── Logging and the status page ─────────────────────────────────────────

log() { printf '%s  %s\n' "$(date -u +%H:%M:%S)" "$*"; }
die() { log "✕ $*"; exit 1; }

start_log() {
  [[ -n ${CF_LOGGING:-} ]] && return
  install -d -m 0755 "$(dirname "$CF_LOG")"
  touch "$CF_LOG" && chmod 0640 "$CF_LOG"
  exec > >(tee -a "$CF_LOG") 2>&1
  export CF_LOGGING=1
}

lock() {
  [[ -n ${CF_LOCKED:-} ]] && return
  exec 9>/run/clipfactory-setup.lock
  if ! flock -n 9; then
    log "Another setup or update is running"
    exit 0
  fi
  export CF_LOCKED=1
}

TITLE="Setting up Clip Factory"
NOTE="This takes about 20 minutes on a new server. This page refreshes itself."
STEPS=(
  "Memory, firewall and updates"
  "System packages: FFmpeg and Python"
  "Node.js"
  "Caddy, for the padlock"
  "Clip Factory's code"
  "Login and web address"
  "JavaScript packages"
  "Video and AI tools"
  "Speech models"
  "Build"
  "Start"
)
declare -A STATE=()
CURRENT=-1
SHA=""

html_escape() { sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }

render() {
  install -d -m 0755 "$CF_WWW"
  local rows="" i s icon extra=""
  for i in "${!STEPS[@]}"; do
    s=${STATE[$i]:-wait}
    case $s in ok) icon="✓" ;; run) icon="…" ;; fail) icon="✕" ;; *) icon="·" ;; esac
    rows+="<li class=\"$s\"><b>$icon</b> ${STEPS[$i]}</li>"
  done
  if ((CURRENT >= 0)) && [[ ${STATE[$CURRENT]:-} == fail ]]; then
    extra="<p>It stopped at this step and tries again by itself within 10 minutes. The last lines of its log:</p><pre>$(tail -n 40 "$CF_LOG" 2>/dev/null | sed -e 's/\x1b\[[0-9;]*m//g' | html_escape)</pre>"
  fi
  cat >"$CF_WWW/status.html.tmp" <<EOF
<!doctype html><html lang="en" data-cf-status="${STATE[$CURRENT]:-idle}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="15"><title>${TITLE} · Clip Factory</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0b0f;color:#e8e8ef;font:16px/1.5 system-ui,sans-serif}main{max-width:40rem;padding:24px}
h1{font-size:1.3rem;margin:0 0 .25rem;color:#ff5fa2}ul{list-style:none;padding:0;margin:1rem 0}li{padding:.15rem 0;color:#8a8a99}li b{display:inline-block;width:1.4rem}
li.ok{color:#b8f07a}li.run{color:#fff}li.fail{color:#ff6b6b}p{color:#b8b8c6;margin:.25rem 0}pre{white-space:pre-wrap;font-size:12px;background:#15151c;padding:12px;border-radius:6px;color:#c8c8d4}</style></head>
<body><main><h1>${TITLE}</h1><p>${NOTE}</p><ul>${rows}</ul>${extra}<p style="font-size:13px">Updated $(date -u '+%Y-%m-%d %H:%M') UTC</p></main></body></html>
EOF
  mv -f "$CF_WWW/status.html.tmp" "$CF_WWW/status.html"
}

# step <n>: the step before this one finished, this one starts.
step() {
  ((CURRENT >= 0)) && STATE[$CURRENT]=ok
  CURRENT=$1
  STATE[$CURRENT]=run
  log "── ${STEPS[$CURRENT]}"
  render
}

ROLLBACK_TO="" # set while an update has the app stopped

on_error() {
  local code=$? line=$1 old="" n=0
  trap - ERR
  set +e
  log "✕ Stopped at line $line (exit $code)"
  if ((CURRENT >= 0)); then STATE[$CURRENT]=fail; fi
  render
  if [[ -n $SHA ]]; then
    install -d -m 0700 "$CF_DEPLOY"
    read -r old n 2>/dev/null <"$CF_DEPLOY/failed"
    [[ $old == "$SHA" ]] || n=0
    # A failed update is the code's fault: don't try that commit again. A failed
    # install may be the network's: try it up to 3 times.
    [[ -n $ROLLBACK_TO ]] && n=2
    echo "$SHA $((n + 1))" >"$CF_DEPLOY/failed"
  fi
  [[ -n $ROLLBACK_TO ]] && rollback
  exit "$code"
}
trap 'on_error $LINENO' ERR

rollback() {
  log "Going back to ${ROLLBACK_TO:0:7}"
  as_app git -C "$CF_SRC" reset --quiet --hard "$ROLLBACK_TO"
  in_app "npm ci --no-audit --no-fund --loglevel=error"
  in_app "npm run build"
  systemctl restart clipfactory-gate
  systemctl start clipfactory
  log "Back on ${ROLLBACK_TO:0:7}"
}

# ── Helpers ─────────────────────────────────────────────────────────────

apt_install() { DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a apt-get install -y -q --no-install-recommends "$@"; }

# Commands as the app's user, with a clean environment (no setup token in it).
as_app() { runuser -u "$CF_USER" -- env -i HOME="$CF_HOME" USER="$CF_USER" PATH=/usr/local/bin:/usr/bin:/bin LANG=C.UTF-8 NEXT_TELEMETRY_DISABLED=1 "$@"; }
in_app() { as_app bash -c "cd '$CF_APP' && $1"; }

raw_url() { # raw_url <commit> <path in the repo>
  local base=${CF_REPO%.git}
  echo "${base/https:\/\/github.com\//https://raw.githubusercontent.com/}/$1/$2"
}

branch_head() {
  local sha i
  for i in 1 2 3; do
    sha=$(git ls-remote "$CF_REPO" "refs/heads/$CF_BRANCH" 2>/dev/null | cut -f1) && [[ $sha =~ ^[0-9a-f]{40}$ ]] && { echo "$sha"; return 0; }
    sleep 5
  done
  return 1
}

# The server's public name: CF_HOSTNAME, else the name its address has in DNS
# (both ways), else Akamai/Linode's own name for the address if it points back
# here, else <a-b-c-d>.sslip.io.
detect_host() {
  if [[ -n $CF_HOSTNAME ]]; then
    echo "$CF_HOSTNAME"
    return
  fi
  local ip name i
  ip=$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i = 1; i < NF; i++) if ($i == "src") {print $(i + 1); exit}}')
  [[ -n $ip ]] || die "No public IPv4 address"
  for i in 1 2 3 4 5 6; do
    for name in "$(getent hosts "$ip" | awk '{print $2; exit}')" "${ip//./-}.ip.linodeusercontent.com"; do
      name=${name%.}
      # A full name (not a short one from /etc/hosts) that resolves back to this address
      if [[ $name == *.* && $name != "$ip" ]] && getent ahostsv4 "$name" | awk '{print $1}' | grep -qxF "$ip"; then
        echo "$name"
        return
      fi
    done
    sleep 5
  done
  log "No DNS name for $ip: using ${ip//./-}.sslip.io (set CF_HOSTNAME for your own domain)" >&2
  echo "${ip//./-}.sslip.io"
}

busy() { # true while a job is queued or running
  local jobs
  jobs=$(curl -fsS --max-time 10 "http://127.0.0.1:$APP_PORT/api/jobs" 2>/dev/null) || return 1
  jq -e '[.jobs[]? | select(.status == "running" or .status == "queued")] | length > 0' >/dev/null <<<"$jobs"
}

# ── Steps ───────────────────────────────────────────────────────────────

base_system() {
  step 0
  local swap_kb
  swap_kb=$(awk '/^SwapTotal/ {print $2}' /proc/meminfo)
  if ((swap_kb < 2 * 1024 * 1024)) && [[ ! -e /swapfile ]]; then
    fallocate -l 4G /swapfile
    chmod 600 /swapfile
    mkswap /swapfile >/dev/null
    swapon /swapfile
    grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
    log "Added 4 GB of swap"
  fi
  # Only the web ports are open. No SSH passwords (the host's web console still works).
  install -d /etc/ssh/sshd_config.d
  printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\n' >/etc/ssh/sshd_config.d/60-clipfactory.conf
  systemctl reload ssh 2>/dev/null || systemctl reload sshd 2>/dev/null || true
  DEBIAN_FRONTEND=noninteractive apt-get update -q
  apt_install ufw unattended-upgrades
  ufw default deny incoming >/dev/null
  ufw default allow outgoing >/dev/null
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
  ufw allow 443/udp >/dev/null
  ufw --force enable >/dev/null
  # The update timer goes on first, so a setup that stops halfway tries again by itself.
  install -d -m 0700 "$CF_DEPLOY"
  id -u "$CF_USER" >/dev/null 2>&1 || useradd --create-home --shell /bin/bash "$CF_USER"
  write_units
  systemctl enable --now clipfactory-update.timer
}

packages_quiet() {
  # FFmpeg, Python for the tools, and the libraries OpenCV and MediaPipe load on a server without a screen.
  apt_install ca-certificates curl git gnupg jq xz-utils ffmpeg python3 python3-venv python3-dev build-essential \
    libegl1 libgl1 libgles2 libglib2.0-0t64 libsm6 libxext6 fontconfig
}

packages() {
  step 1
  packages_quiet
}

node_js() {
  step 2
  if command -v node >/dev/null && (($(node -p 'process.versions.node.split(".")[0]') >= 22)); then
    log "Node.js $(node -v) is here already"
    return
  fi
  local arch base sums file sum
  case $(dpkg --print-architecture) in
    amd64) arch=x64 ;;
    arm64) arch=arm64 ;;
    *) die "No Node.js build for $(dpkg --print-architecture)" ;;
  esac
  base=https://nodejs.org/dist/latest-v22.x
  sums=$(curl -fsSL "$base/SHASUMS256.txt")
  file=$(awk -v want="linux-$arch.tar.xz" 'substr($2, length($2) - length(want) + 1) == want {print $2; exit}' <<<"$sums")
  sum=$(awk -v f="$file" '$2 == f {print $1}' <<<"$sums")
  [[ -n $file && -n $sum ]] || die "Couldn't find Node.js for linux-$arch"
  curl -fsSL -o /tmp/node.tar.xz "$base/$file"
  echo "$sum  /tmp/node.tar.xz" | sha256sum -c --quiet -
  tar -xJf /tmp/node.tar.xz -C /usr/local --strip-components=1 --no-same-owner \
    --exclude='*/CHANGELOG.md' --exclude='*/LICENSE' --exclude='*/README.md'
  rm -f /tmp/node.tar.xz
  log "Node.js $(node -v)"
}

caddy_install() {
  step 3
  if ! command -v caddy >/dev/null; then
    # Caddy's own repository (current releases), else Ubuntu's older package.
    if curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg &&
      curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt -o /etc/apt/sources.list.d/caddy-stable.list &&
      chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list &&
      DEBIAN_FRONTEND=noninteractive apt-get update -q && apt_install caddy; then
      :
    else
      log "Caddy's repository didn't work: installing Ubuntu's Caddy"
      rm -f /etc/apt/sources.list.d/caddy-stable.list
      DEBIAN_FRONTEND=noninteractive apt-get update -q
      apt_install caddy
    fi
  fi
  log "$(caddy version | head -1)"
}

app_code() { # app_code <commit>
  step 4
  id -u "$CF_USER" >/dev/null 2>&1 || useradd --create-home --shell /bin/bash "$CF_USER"
  if [[ ! -d $CF_SRC/.git ]]; then
    as_app git clone --quiet --depth 50 --branch "$CF_BRANCH" "$CF_REPO" "$CF_SRC"
  fi
  as_app git -C "$CF_SRC" fetch --quiet --depth 50 origin "$1"
  as_app git -C "$CF_SRC" reset --quiet --hard "$1"
  log "Code at $(as_app git -C "$CF_SRC" log -1 --format='%h %s')"
}

write_units() {
  cat >/etc/systemd/system/clipfactory-gate.service <<EOF
[Unit]
Description=Clip Factory login gate
After=network.target

[Service]
User=$CF_USER
Group=$CF_USER
EnvironmentFile=$CF_ETC/gate.env
Environment=CF_GATE_PORT=$GATE_PORT
ExecStart=/usr/local/bin/node $CF_APP/deploy/auth-gate.mjs
Restart=always
RestartSec=2
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=read-only
ReadWritePaths=$CF_STATE
PrivateTmp=yes

[Install]
WantedBy=multi-user.target
EOF
  cat >/etc/systemd/system/clipfactory.service <<EOF
[Unit]
Description=Clip Factory
After=network-online.target clipfactory-gate.service
Wants=network-online.target

[Service]
User=$CF_USER
Group=$CF_USER
WorkingDirectory=$CF_APP
EnvironmentFile=$CF_ETC/app.env
Environment=NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOME=$CF_HOME PATH=/usr/local/bin:/usr/bin:/bin
ExecStart=/usr/local/bin/node node_modules/next/dist/bin/next start --port $APP_PORT --hostname 127.0.0.1
Restart=always
RestartSec=5
TimeoutStopSec=30
LimitNOFILE=65536
NoNewPrivileges=yes

[Install]
WantedBy=multi-user.target
EOF
  cat >/etc/systemd/system/clipfactory-update.service <<EOF
[Unit]
Description=Update Clip Factory when its branch moves
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=$SELF update
TimeoutStartSec=3h
Nice=5
EOF
  cat >/etc/systemd/system/clipfactory-update.timer <<EOF
[Unit]
Description=Check for Clip Factory updates every 10 minutes

[Timer]
OnBootSec=5min
OnUnitActiveSec=10min
RandomizedDelaySec=60

[Install]
WantedBy=timers.target
EOF
  systemctl daemon-reload
}

write_caddyfile() { # write_caddyfile <site address>
  cat >"$CADDYFILE" <<EOF
# Clip Factory, written by clipfactory-setup (changes here are replaced).
$1 {
	@setup path /__setup/*
	handle @setup {
		reverse_proxy 127.0.0.1:$GATE_PORT
	}
	handle {
		forward_auth 127.0.0.1:$GATE_PORT {
			uri /check
		}
		reverse_proxy 127.0.0.1:$APP_PORT {
			flush_interval -1
		}
	}
	handle_errors {
		@down expression \`{err.status_code} in [502, 503, 504]\`
		handle @down {
			root * $CF_WWW
			rewrite * /status.html
			header Cache-Control "no-store"
			file_server
		}
		respond "{err.status_code} {err.status_text}"
	}
	header {
		Strict-Transport-Security "max-age=31536000"
		-Server
	}
}
EOF
}

login_and_address() {
  step 5
  install -d -m 0750 -o root -g "$CF_USER" "$CF_ETC"
  install -d -m 0700 -o "$CF_USER" -g "$CF_USER" "$CF_STATE"
  local host token=$CF_SETUP_TOKEN
  host=$(detect_host)
  printf 'CF_REPO=%q\nCF_BRANCH=%q\nCF_HOSTNAME=%q\n' "$CF_REPO" "$CF_BRANCH" "$host" >"$CF_CONF"
  if [[ -z $token && ! -s $CF_ETC/gate.env ]]; then
    token=$(head -c 24 /dev/urandom | base64 | tr '+/' '-_' | tr -d '=')
    printf 'https://%s/__setup/%s\n' "$host" "$token" >/root/clipfactory-setup-link.txt
    chmod 0600 /root/clipfactory-setup-link.txt
    log "No CF_SETUP_TOKEN given: the setup link is in /root/clipfactory-setup-link.txt"
  fi
  if [[ -n $token ]]; then
    printf 'CF_SETUP_TOKEN=%s\nCF_LOGIN_FILE=%s\n' "$token" "$CF_STATE/login.json" >"$CF_ETC/gate.env"
  fi
  touch "$CF_ETC/app.env"
  sed -i '/^CF_ALLOWED_HOSTS=/d' "$CF_ETC/app.env"
  echo "CF_ALLOWED_HOSTS=$host" >>"$CF_ETC/app.env"
  chown root:"$CF_USER" "$CF_ETC/gate.env" "$CF_ETC/app.env"
  chmod 0640 "$CF_ETC/gate.env" "$CF_ETC/app.env"

  systemctl enable clipfactory-gate
  systemctl restart clipfactory-gate
  local i
  for i in $(seq 1 30); do curl -fsS -o /dev/null "http://127.0.0.1:$GATE_PORT/health" && break || sleep 1; done
  curl -fsS -o /dev/null "http://127.0.0.1:$GATE_PORT/health"

  write_caddyfile "$host"
  caddy validate --config "$CADDYFILE" --adapter caddyfile >/dev/null
  systemctl enable caddy
  systemctl reload-or-restart caddy
  log "Serving https://$host/"
}

js_packages() {
  step 6
  in_app "npm ci --no-audit --no-fund --loglevel=error"
}

video_tools() {
  step 7
  in_app "npm run setup"
}

speech_models() {
  step 8
  in_app ".venv/bin/python -c \"from faster_whisper.utils import download_model as d; [print(m, d(m)) for m in ('base', 'large-v3-turbo')]\"" ||
    log "Couldn't fetch the speech models now: the first job will"
}

build_app() {
  step 9
  in_app "npm run build"
}

start_app() {
  step 10
  systemctl enable clipfactory
  systemctl restart clipfactory
  local i
  for i in $(seq 1 90); do curl -fsS -o /dev/null "http://127.0.0.1:$APP_PORT/api/jobs" && break || sleep 2; done
  curl -fsS -o /dev/null "http://127.0.0.1:$APP_PORT/api/jobs"
  in_app "npm run -s doctor" >"$CF_DEPLOY/doctor.txt" 2>&1 || true
}

finished() {
  STATE[$CURRENT]=ok
  echo "$SHA" >"$CF_DEPLOY/deployed"
  rm -f "$CF_DEPLOY/failed"
  TITLE="Clip Factory is restarting"
  NOTE="It'll be back in a moment. This page refreshes itself."
  STEPS=()
  CURRENT=-1
  render
  log "✓ Clip Factory is running at https://$(. "$CF_CONF" && echo "$CF_HOSTNAME")/"
}

# ── Commands ────────────────────────────────────────────────────────────

cmd_install() {
  [[ $EUID -eq 0 ]] || die "Run this as root"
  start_log
  lock
  SHA=${1:-}
  log "Clip Factory setup: $CF_REPO, branch $CF_BRANCH"
  base_system
  packages
  [[ -n $SHA ]] || SHA=$(branch_head) || die "Couldn't read branch $CF_BRANCH"
  node_js
  caddy_install
  app_code "$SHA"
  login_and_address
  js_packages
  video_tools
  speech_models
  build_app
  start_app
  touch "$CF_DEPLOY/installed"
  finished
}

cmd_update() {
  [[ $EUID -eq 0 ]] || die "Run this as root"
  lock
  local sha n=0 old=""
  sha=$(branch_head) || exit 0
  if [[ -f $CF_DEPLOY/installed && $(cat "$CF_DEPLOY/deployed" 2>/dev/null) == "$sha" ]]; then exit 0; fi
  read -r old n 2>/dev/null <"$CF_DEPLOY/failed" || true
  if [[ ${old:-} == "$sha" ]] && ((${n:-0} >= 3)); then exit 0; fi # given up on this commit: wait for the next one
  if [[ -f $CF_DEPLOY/installed ]] && busy; then
    log "A job is running: updating to ${sha:0:7} later"
    exit 0
  fi
  start_log
  log "Branch $CF_BRANCH is at ${sha:0:7}: fetching its setup script"
  local new
  new=$(mktemp)
  curl -fsSL -o "$new" "$(raw_url "$sha" clipfactory/deploy/server-setup.sh)"
  bash -n "$new"
  install -m 0755 "$new" "$SELF"
  rm -f "$new"
  exec "$SELF" apply "$sha"
}

cmd_apply() { # apply <commit>: the full install if it never finished, else new code
  [[ $EUID -eq 0 ]] || die "Run this as root"
  start_log
  lock
  SHA=$1
  if [[ ! -f $CF_DEPLOY/installed ]]; then
    cmd_install "$SHA"
    return
  fi
  TITLE="Updating Clip Factory"
  NOTE="A new version is going in. It's back in a few minutes; this page refreshes itself."
  STEPS=("Stop" "New code" "Packages and tools" "Build" "Start")
  local before changed host
  before=$(as_app git -C "$CF_SRC" rev-parse HEAD)
  host=$(. "$CF_CONF" && echo "$CF_HOSTNAME")

  step 0
  systemctl stop clipfactory

  step 1
  as_app git -C "$CF_SRC" fetch --quiet --depth 50 origin "$SHA"
  as_app git -C "$CF_SRC" reset --quiet --hard "$SHA"
  changed=$(as_app git -C "$CF_SRC" diff --name-only "$before" "$SHA" 2>/dev/null || echo "clipfactory/package-lock.json clipfactory/scripts/setup.mjs clipfactory/deploy/auth-gate.mjs")
  log "Code at $(as_app git -C "$CF_SRC" log -1 --format='%h %s')"

  step 2
  ROLLBACK_TO=$before
  packages_quiet
  write_units
  write_caddyfile "$host"
  caddy validate --config "$CADDYFILE" --adapter caddyfile >/dev/null
  systemctl reload-or-restart caddy
  systemctl restart clipfactory-gate
  if grep -q 'clipfactory/package\(-lock\)\?\.json' <<<"$changed"; then in_app "npm ci --no-audit --no-fund --loglevel=error"; fi
  if grep -q 'clipfactory/scripts/setup\.mjs' <<<"$changed"; then in_app "npm run setup"; fi

  step 3
  in_app "npm run build" # on failure: on_error puts the last version back

  step 4
  systemctl start clipfactory
  local i
  for i in $(seq 1 90); do curl -fsS -o /dev/null "http://127.0.0.1:$APP_PORT/api/jobs" && break || sleep 2; done
  curl -fsS -o /dev/null "http://127.0.0.1:$APP_PORT/api/jobs"
  ROLLBACK_TO=""
  finished
}

cmd_status() {
  trap - ERR
  set +e
  local host deployed
  host=$([[ -r $CF_CONF ]] && . "$CF_CONF" && echo "$CF_HOSTNAME")
  deployed=$(cat "$CF_DEPLOY/deployed" 2>/dev/null || echo "nothing yet")
  echo "Address:   https://${host:-?}/"
  echo "Branch:    $CF_BRANCH, deployed ${deployed:0:12}"
  [[ -f $CF_DEPLOY/installed ]] && echo "Installed: yes" || echo "Installed: not finished (see $CF_LOG)"
  [[ -s $CF_DEPLOY/failed ]] && echo "Failed:    $(cat "$CF_DEPLOY/failed") (commit, tries)"
  local u
  for u in clipfactory clipfactory-gate caddy clipfactory-update.timer; do
    printf '%-26s %s\n' "$u" "$(systemctl is-active "$u" 2>/dev/null || true)"
  done
}

main() {
  case ${1:-} in
    install) shift; cmd_install "$@" ;;
    update) cmd_update ;;
    apply) shift; cmd_apply "$@" ;;
    status) cmd_status ;;
    *) echo "Usage: $0 install [commit] | update | status" >&2; exit 2 ;;
  esac
}

if [[ ${BASH_SOURCE[0]} == "$0" ]]; then main "$@"; fi
