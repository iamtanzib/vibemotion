#!/bin/bash
# macOS launcher: double-click in Finder (same as Start Review.bat on Windows).
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Node.js is not installed. Get it free from https://nodejs.org"; read -n1 -p "Press any key..."; exit 1; }
node -e "if (Number(process.versions.node.split('.')[0]) < 22) process.exit(1)" || { echo "VibeMotion needs Node.js 22 or later."; read -n1 -p "Press any key..."; exit 1; }
OPEN=--open
export VIBEMOTION_AUTO_PROXY=1  # uploads get a scrub proxy (keyframe every 10 frames) + filmstrip
while true; do
  # Pull the latest version from GitHub and install dependencies if they changed.
  node updater.js || { echo "Installation failed. Check the message above."; read -n1 -p "Press any key..."; exit 1; }
  echo "Starting Vibemotion Review... keep this window open while you review."
  node server.js $OPEN
  [ $? -eq 75 ] || break  # 75 = updated itself, restart
  OPEN=
done
