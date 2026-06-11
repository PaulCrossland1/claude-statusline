#!/usr/bin/env bash
# Installs statusline.ts into ~/.claude and wires it up in settings.json.
set -euo pipefail

CLAUDE_DIR="$HOME/.claude"
SETTINGS="$CLAUDE_DIR/settings.json"
SCRIPT_SRC="$(cd "$(dirname "$0")" && pwd)/statusline.ts"

if ! command -v bun >/dev/null 2>&1 && [ ! -x "$HOME/.bun/bin/bun" ]; then
  echo "Bun is required but not found. Install it first:"
  echo "  curl -fsSL https://bun.sh/install | bash"
  exit 1
fi

mkdir -p "$CLAUDE_DIR"
cp "$SCRIPT_SRC" "$CLAUDE_DIR/statusline.ts"
echo "Copied statusline.ts -> $CLAUDE_DIR/statusline.ts"

STATUSLINE_CMD="~/.bun/bin/bun ~/.claude/statusline.ts"

if [ -f "$SETTINGS" ]; then
  if grep -q '"statusLine"' "$SETTINGS"; then
    echo "settings.json already has a statusLine entry — leaving it as is."
    echo "Make sure it points at: $STATUSLINE_CMD"
  elif command -v jq >/dev/null 2>&1; then
    tmp="$(mktemp)"
    jq --arg cmd "$STATUSLINE_CMD" '. + {statusLine: {type: "command", command: $cmd}}' "$SETTINGS" > "$tmp"
    mv "$tmp" "$SETTINGS"
    echo "Added statusLine entry to $SETTINGS"
  else
    echo "jq not found — add this to $SETTINGS manually:"
    echo "  \"statusLine\": { \"type\": \"command\", \"command\": \"$STATUSLINE_CMD\" }"
  fi
else
  cat > "$SETTINGS" <<EOF
{
  "statusLine": {
    "type": "command",
    "command": "$STATUSLINE_CMD"
  }
}
EOF
  echo "Created $SETTINGS with statusLine entry"
fi

echo "Done. Restart Claude Code (or start a new session) to see it."
