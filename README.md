# claude-statusline

A compact, one-line [Catppuccin Mocha](https://github.com/catppuccin/catppuccin) status line for [Claude Code](https://claude.com/claude-code), powered by [Bun](https://bun.sh).

```
✦ Opus 5.5 · M │ 5h ▱▱▱▱▱ 1% →11% 4h32m │ wk ▰▰▰▱▱ 64% 10h52m │ ctx ▰▱▱▱▱ 17% │ tkn 3.5k/m │ 22.6M/wk │ cache 169.6k │ +275 -6 │ 20m │ ~/project ⎇ main ✓
```

| Segment | What it shows |
|---|---|
| `✦ Opus 5.5 · M` | current model and effort level (`L`, `M`, `H`, `XH`, `MX`, `U`) |
| `5h` / `wk` | 5-hour and weekly rate limits: meter, % used, projection (`→11%`) when trending up, time to reset |
| `ctx` | context window used |
| `tkn` | token burn rate over the last hour, then the 7-day total (computed from your local transcripts) |
| `cache` | tokens the last request read from or wrote to the prompt cache |
| `+275 -6` | lines added / removed this session |
| `20m` | session duration |
| `~/project ⎇ main ✓` | directory and git status (branch, ↑ahead ↓behind, ✗conflicts, +staged, ~modified, ?untracked) |

Vim mode, active agent and output style are added when they apply.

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

- **Render mode** (default): reads the status line JSON from stdin and prints one line. Never blocks — heavy work is cached.
- **Recompute mode** (`--recompute`): scans `~/.claude/projects/**/*.jsonl` transcripts and caches token throughput for the last hour / last 7 days. Spawned in the background from render mode whenever the cache goes stale (60s TTL).
- **Cache**: `context_window.current_usage.cache_read_input_tokens + cache_creation_input_tokens` from the status line input.
- **Projections**: samples your rate-limit percentages roughly once a minute and linearly projects where you'll land at the window reset — shown as `→85%` next to the current value when you're trending upward.

State files live under `~/.claude/cache/`:

| File | Purpose |
|---|---|
| `statusline-usage.json` | token throughput cache |
| `statusline-rate-history.json` | minute-by-minute rate-limit samples for projections |
| `statusline-last-input.json` | last stdin payload, handy for debugging |

## Customizing

Colors are plain RGB triples at the top of `statusline.ts` (Catppuccin Mocha by default) — swap them for any palette. Segments are pushed onto the `line1` / `line2` arrays near the bottom and joined into one line, so reordering or removing a segment is a one-line change.
