# claude-statusline

A two-line [Catppuccin Mocha](https://github.com/catppuccin/catppuccin) status line for [Claude Code](https://claude.com/claude-code), powered by [Bun](https://bun.sh).

**Line 1** — model (+ effort level), 5h rate limit, weekly rate limit, and context gauges with bar meters, usage projections (`→85%`), and reset times. Conditionally shows vim mode, active agent, and output style.

**Line 2** — token burn rate (🔥 tokens/min + weekly total, computed from your local transcripts), prompt-cache countdown (⏳, detects 5m vs 1h TTL), session diff stats, session duration, and current directory with rich git status (branch, ahead/behind, staged/modified/untracked/conflicts).

## Requirements

- [Bun](https://bun.sh) — `curl -fsSL https://bun.sh/install | bash`
- Claude Code

## Install

```sh
git clone https://github.com/PaulCrossland1/claude-statusline.git
cd claude-statusline
./install.sh
```

Or manually:

1. Copy `statusline.ts` to `~/.claude/statusline.ts`
2. Add this to `~/.claude/settings.json`:

```json
{
  "statusLine": {
    "type": "command",
    "command": "~/.bun/bin/bun ~/.claude/statusline.ts"
  }
}
```

Restart Claude Code (or start a new session) and the status line appears.

## How it works

- **Render mode** (default): reads the status line JSON from stdin and prints two lines. Never blocks — heavy work is cached.
- **Recompute mode** (`--recompute`): scans `~/.claude/projects/**/*.jsonl` transcripts and caches token throughput for the last hour / last 7 days. Spawned in the background from render mode whenever the cache goes stale (60s TTL).
- **Projections**: samples your rate-limit percentages roughly once a minute and linearly projects where you'll land at the window reset — shown as `→85%` next to the current value when you're trending upward.

State files live under `~/.claude/cache/`:

| File | Purpose |
|---|---|
| `statusline-usage.json` | token throughput cache |
| `statusline-rate-history.json` | minute-by-minute rate-limit samples for projections |
| `statusline-last-input.json` | last stdin payload, handy for debugging |

## Customizing

Colors are plain RGB triples at the top of `statusline.ts` (Catppuccin Mocha by default) — swap them for any palette. Segments are pushed onto `line1` / `line2` arrays near the bottom, so reordering or removing segments is a one-line change.
