#!/usr/bin/env bash
# tools/install_core_autopilot_launchd.sh — Turn-Key macOS launchd Installer for Zero-Human Core Autopilot
#
# Installs, inspects, prints, or unloads `com.poidowl.ttslabo-core-autopilot.plist` dynamically
# using $HOME and the repository root (zero hardcoded user paths, 100% clean-room compliant).
# Pairs seamlessly with `com.poidowl.ttslabo-carbon-autopush`: Autopilot commits Constitutional-Guard-verified
# discoveries on `core`, and autopush syncs them to `origin/core` within ~120s.
#
# Usage:
#   bash tools/install_core_autopilot_launchd.sh --print      # Print generated plist XML without installing
#   bash tools/install_core_autopilot_launchd.sh --install    # Write plist to ~/Library/LaunchAgents & load
#   bash tools/install_core_autopilot_launchd.sh --status     # Check launchctl status
#   bash tools/install_core_autopilot_launchd.sh --uninstall  # Unload and remove plist

set -euo pipefail

LABEL="com.poidowl.ttslabo-core-autopilot"
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NODE_BIN="/usr/local/bin/node"
if [ ! -x "$NODE_BIN" ]; then
  NODE_BIN="$(command -v node)"
fi
INTERVAL_SEC="${AUTOPILOT_INTERVAL_SEC:-1800}"
EXPLORE_COUNT="${AUTOPILOT_EXPLORE_COUNT:-2}"
PLIST_DIR="$HOME/Library/LaunchAgents"
PLIST_PATH="$PLIST_DIR/${LABEL}.plist"
LOG_DIR="$REPO_DIR/.git/autopilot-logs"

render_plist() {
  cat <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>WorkingDirectory</key>
  <string>${REPO_DIR}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin</string>
  </dict>
  <key>ProgramArguments</key>
  <array>
    <string>${NODE_BIN}</string>
    <string>${REPO_DIR}/tools/core_autopilot.mjs</string>
    <string>--explore</string>
    <string>${EXPLORE_COUNT}</string>
    <string>--commit</string>
  </array>
  <key>StartInterval</key>
  <integer>${INTERVAL_SEC}</integer>
  <key>RunAtLoad</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${LOG_DIR}/autopilot.out.log</string>
  <key>StandardErrorPath</key>
  <string>${LOG_DIR}/autopilot.err.log</string>
</dict>
</plist>
EOF
}

MODE="${1:---print}"

case "$MODE" in
  --print)
    render_plist
    ;;
  --install)
    mkdir -p "$PLIST_DIR" "$LOG_DIR"
    render_plist > "$PLIST_PATH"
    if command -v plutil >/dev/null 2>&1; then
      plutil -lint "$PLIST_PATH"
    fi
    launchctl unload "$PLIST_PATH" >/dev/null 2>&1 || true
    launchctl load -w "$PLIST_PATH"
    echo "Installed and loaded ${LABEL} (interval=${INTERVAL_SEC}s, explore=${EXPLORE_COUNT})"
    ;;
  --status)
    launchctl list | grep -F "$LABEL" || echo "${LABEL} is not currently loaded"
    ;;
  --uninstall)
    launchctl unload "$PLIST_PATH" >/dev/null 2>&1 || true
    rm -f "$PLIST_PATH"
    echo "Uninstalled ${LABEL}"
    ;;
  *)
    echo "Usage: bash tools/install_core_autopilot_launchd.sh [--print|--install|--status|--uninstall]" >&2
    exit 1
    ;;
esac
