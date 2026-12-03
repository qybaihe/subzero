#!/usr/bin/env bash
set -euo pipefail

REPO="qybaihe/subzero"
BASE_URL="${SUBZERO_RELEASE_BASE_URL:-https://github.com/${REPO}/releases/latest/download}"
INSTALL_ROOT="${SUBZERO_HOME:-$HOME/.subzero}"
HOST="${1:-}"

usage() {
  cat <<'EOF'
Usage: install.sh <dsh|pi|kimi|codex|all>

One-line install:
  curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- dsh
  curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- pi
  curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- kimi
  curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- codex
EOF
}

if [ -z "$HOST" ]; then
  usage
  exit 1
fi

need_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "error: '$1' is required. Install it first and re-run." >&2
    exit 1
  fi
}

fetch_package() {
  local name="$1"
  local tmp
  tmp="$(mktemp -d)"
  echo "Downloading subzero-${name}.tgz ..." >&2
  curl -fsSL "${BASE_URL}/subzero-${name}.tgz" -o "${tmp}/pkg.tgz"
  mkdir -p "${INSTALL_ROOT}/${name}"
  rm -rf "${INSTALL_ROOT:?}/${name}"
  mkdir -p "${INSTALL_ROOT}/${name}"
  tar -xzf "${tmp}/pkg.tgz" -C "${INSTALL_ROOT}/${name}" --strip-components=1
  rm -rf "${tmp}"
  echo "${INSTALL_ROOT}/${name}"
}

install_dsh() {
  need_cmd curl
  need_cmd tar
  local url="${BASE_URL}/subzero-dsh.tgz"
  if command -v dsh >/dev/null 2>&1; then
    local profile="${DSH_PROFILE:-web}"
    if [ "$profile" != "desktop" ]; then
      echo "Installing Subzero into DeepSeek Harness profile '${profile}' ..."
      dsh plugin --profile "$profile" add "$url"
      echo "Done. Start with: dsh --profile ${profile}   (or: dsh ${profile})"
      return
    fi
  fi
  echo "Open DeepSeek Harness -> Plugins -> Add plugin, paste this URL, and click Install:"
  echo "  ${url}"
  echo "Then start a new session and ask the agent to use subagent_freehand."
}

install_pi() {
  need_cmd curl
  need_cmd tar
  need_cmd pi
  local dir
  dir="$(fetch_package pi)"
  echo "Registering Subzero with Pi ..."
  pi install "$dir"
  echo "Done. Start with: pi"
}

install_kimi() {
  need_cmd curl
  need_cmd tar
  need_cmd node
  local dir
  dir="$(fetch_package kimi)"
  echo "Registering Subzero with Kimi Code ..."
  node "${dir}/scripts/install.mjs" --route-agent
  echo "Done. Start with: kimi   (or run /reload in an open session)"
}

install_codex() {
  need_cmd curl
  need_cmd tar
  need_cmd codex
  local dir market plugin_dir tmp
  mkdir -p "${CODEX_HOME:-$HOME/.codex}"
  market="${INSTALL_ROOT}/codex-marketplace"
  plugin_dir="${market}/plugins/subzero"
  tmp="$(mktemp -d)"
  echo "Downloading subzero-codex.tgz ..." >&2
  curl -fsSL "${BASE_URL}/subzero-codex.tgz" -o "${tmp}/pkg.tgz"
  rm -rf "${plugin_dir:?}"
  mkdir -p "${plugin_dir}"
  tar -xzf "${tmp}/pkg.tgz" -C "${plugin_dir}" --strip-components=1
  rm -rf "${tmp}"
  mkdir -p "${market}/.agents/plugins"
  cat > "${market}/.agents/plugins/marketplace.json" <<EOF
{
  "name": "subzero-local",
  "plugins": [
    { "name": "subzero", "source": { "source": "local", "path": "./plugins/subzero" } }
  ]
}
EOF
  echo "Registering Subzero with OpenAI Codex ..."
  codex plugin marketplace add "${market}" --json || true
  codex plugin add subzero@subzero-local --json
  echo "Done. Start with: codex   (approve the SessionStart hook once in /hooks)"
}

case "$HOST" in
  dsh) install_dsh ;;
  pi) install_pi ;;
  kimi) install_kimi ;;
  codex) install_codex ;;
  all)
    install_dsh
    install_pi
    install_kimi
    install_codex
    ;;
  *)
    usage
    exit 1
    ;;
esac
