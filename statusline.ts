#!/usr/bin/env bun
// Catppuccin Mocha statusline for Claude Code.
//
// Render mode (default): reads the statusline JSON from stdin and prints two lines.
// Recompute mode (--recompute): scans ~/.claude/projects/**/*.jsonl and caches
// token throughput for the last hour / last 7 days. Spawned in the background
// from render mode whenever the cache is stale, so rendering never blocks.
//
// State files (all under ~/.claude/cache/):
//   statusline-usage.json        — token throughput cache
//   statusline-rate-history.json — minute-by-minute rate-limit %, for projections
//   statusline-last-input.json   — last stdin payload, for debugging

import { statSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";

const HOME = homedir();
const CACHE_DIR = `${HOME}/.claude/cache`;
const USAGE_FILE = `${CACHE_DIR}/statusline-usage.json`;
const LOCK_FILE = `${CACHE_DIR}/statusline-usage.lock`;
const HISTORY_FILE = `${CACHE_DIR}/statusline-rate-history.json`;
const CACHE_TTL_MS = 60_000;

// --- Catppuccin Mocha ---
const MAUVE = [203, 166, 247], BLUE = [137, 180, 250], GREEN = [166, 227, 161];
const YELLOW = [249, 226, 175], PEACH = [250, 179, 135], RED = [243, 139, 168];
const TEAL = [148, 226, 213], SKY = [137, 220, 235], LAVENDER = [180, 190, 254];
const PINK = [245, 194, 231], SUBTEXT = [166, 173, 200], OVERLAY = [108, 112, 134];
const SURFACE = [88, 91, 112];

const fg = (c: number[], s: string) => `\x1b[38;2;${c[0]};${c[1]};${c[2]}m${s}\x1b[0m`;
const SEP = fg(SURFACE, " │ ");

const severity = (pct: number) =>
  pct < 50 ? GREEN : pct < 75 ? YELLOW : pct < 90 ? PEACH : RED;

const meter = (pct: number, cells = 10) => {
  const filled = Math.min(cells, Math.round((pct / 100) * cells));
  return fg(severity(pct), "▰".repeat(filled)) + fg(SURFACE, "▱".repeat(cells - filled));
};

const fmtTokens = (n: number) =>
  n < 1000 ? `${n}` : n < 1e6 ? `${(n / 1e3).toFixed(1)}k` : `${(n / 1e6).toFixed(1)}M`;

const fmtClock = (epochSec: number) =>
  new Date(epochSec * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });

// "in 1h21m" when the reset is near, "Fri 18:00" when it's on another day.
const fmtReset = (epochSec: number) => {
  const ms = epochSec * 1000 - Date.now();
  const m = Math.max(0, Math.round(ms / 60_000));
  if (m < 60) return `in ${m}m`;
  if (m < 24 * 60 && new Date(epochSec * 1000).getDate() === new Date().getDate())
    return `in ${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}m`;
  const day = new Date(epochSec * 1000).toLocaleDateString([], { weekday: "short" });
  return `${day} ${fmtClock(epochSec)}`;
};

const fmtDuration = (ms: number) => {
  const m = Math.floor(ms / 60_000);
  return m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}m` : `${m}m`;
};

// --- Token throughput from transcripts ---

async function recompute() {
  const now = Date.now();
  const hourCutoff = now - 3_600_000;
  const weekCutoff = now - 7 * 86_400_000;
  let hour = 0, week = 0;
  const seen = new Set<string>();
  const glob = new Bun.Glob("**/*.jsonl");
  for await (const path of glob.scan({ cwd: `${HOME}/.claude/projects`, absolute: true })) {
    try {
      if (statSync(path).mtimeMs < weekCutoff) continue; // no entries can be in-window
      const text = await Bun.file(path).text();
      for (const line of text.split("\n")) {
        if (!line.includes('"usage"')) continue;
        let entry: any;
        try { entry = JSON.parse(line); } catch { continue; }
        const usage = entry?.message?.usage;
        if (entry?.type !== "assistant" || !usage || !entry.timestamp) continue;
        const id = entry.message.id ?? entry.uuid;
        if (id) {
          if (seen.has(id)) continue; // resumed sessions duplicate history across files
          seen.add(id);
        }
        const ts = Date.parse(entry.timestamp);
        if (!(ts >= weekCutoff)) continue;
        const tokens = (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.output_tokens ?? 0);
        week += tokens;
        if (ts >= hourCutoff) hour += tokens;
      }
    } catch { /* unreadable file — skip */ }
  }
  await Bun.write(USAGE_FILE, JSON.stringify({ ts: now, hour, week }));
}

function readUsage(): { ts: number; hour: number; week: number } | null {
  try { return JSON.parse(readFileSync(USAGE_FILE, "utf8")); } catch { return null; }
}

function kickRecompute() {
  try {
    // Lock file throttles spawns while a recompute is already running.
    try { if (Date.now() - statSync(LOCK_FILE).mtimeMs < 30_000) return; } catch { /* no lock yet */ }
    mkdirSync(CACHE_DIR, { recursive: true });
    writeFileSync(LOCK_FILE, "");
    Bun.spawn([process.execPath, import.meta.path, "--recompute"], {
      stdin: "ignore", stdout: "ignore", stderr: "ignore",
    }).unref();
  } catch { /* never break rendering */ }
}

// --- Rich git status (single porcelain-v2 call) ---

function gitSegment(dir: string): string {
  const res = Bun.spawnSync(["git", "-C", dir, "--no-optional-locks", "status", "--porcelain=v2", "--branch"]);
  if (!res.success) return "";
  let branch = "", ahead = 0, behind = 0, staged = 0, modified = 0, untracked = 0, conflicts = 0;
  for (const line of res.stdout.toString().split("\n")) {
    if (line.startsWith("# branch.head ")) branch = line.slice(14);
    else if (line.startsWith("# branch.ab ")) {
      const m = line.match(/\+(\d+) -(\d+)/);
      if (m) { ahead = +m[1]; behind = +m[2]; }
    } else if (line.startsWith("u ")) conflicts++;
    else if (line.startsWith("1 ") || line.startsWith("2 ")) {
      const xy = line.slice(2, 4);
      if (xy[0] !== ".") staged++;
      if (xy[1] !== ".") modified++;
    } else if (line.startsWith("? ")) untracked++;
  }
  if (!branch) return "";
  const bits: string[] = [];
  if (ahead) bits.push(fg(SKY, `↑${ahead}`));
  if (behind) bits.push(fg(SKY, `↓${behind}`));
  if (conflicts) bits.push(fg(RED, `✗${conflicts}`));
  if (staged) bits.push(fg(GREEN, `+${staged}`));
  if (modified) bits.push(fg(YELLOW, `~${modified}`));
  if (untracked) bits.push(fg(OVERLAY, `?${untracked}`));
  const state = bits.length ? bits.join(" ") : fg(GREEN, "✓");
  return `${fg(GREEN, `⎇ ${branch}`)} ${state}`;
}

// --- Prompt-cache countdown (transcript mtime vs cache TTL) ---

async function cacheSegment(transcriptPath: string | undefined, label: (s: string) => string): Promise<string> {
  if (!transcriptPath) return "";
  let st;
  try { st = statSync(transcriptPath); } catch { return ""; }
  let ttlMs = 5 * 60_000;
  try {
    // Detect a 1h-TTL cache from the tail of the transcript.
    const tail = await Bun.file(transcriptPath).slice(Math.max(0, st.size - 65_536), st.size).text();
    if ([...tail.matchAll(/"ephemeral_1h_input_tokens":\s*(\d+)/g)].some((m) => +m[1] > 0)) ttlMs = 60 * 60_000;
  } catch { /* keep 5m default */ }
  const left = ttlMs - (Date.now() - st.mtimeMs);
  if (left <= 0) return `${label("cache")} ${fg(OVERLAY, "cold")}`;
  const m = Math.floor(left / 60_000), s = Math.floor((left % 60_000) / 1000);
  const txt = m >= 10 ? `${m}m` : `${m}m${String(s).padStart(2, "0")}s`;
  return `${label("cache")} ${fg(left < 60_000 ? PEACH : TEAL, `⏳${txt}`)}`;
}

// --- Main ---

if (process.argv.includes("--recompute")) {
  await recompute();
  process.exit(0);
}

const stdinText = await new Response(Bun.stdin.stream()).text();
let input: any = {};
try { input = JSON.parse(stdinText); } catch { /* render with defaults */ }
// Keep the last payload around for debugging (`cat ~/.claude/cache/statusline-last-input.json`).
Bun.write(`${CACHE_DIR}/statusline-last-input.json`, stdinText).catch(() => {});

const title = (s: string) => fg(SUBTEXT, s);
const nowMs = Date.now();

// --- Rate-limit history sampling + projection ---

type Sample = { t: number; h: number | null; w: number | null };
let history: Sample[] = [];
try { history = JSON.parse(readFileSync(HISTORY_FILE, "utf8")); } catch { /* fresh start */ }

const fiveH = input.rate_limits?.five_hour;
const sevenD = input.rate_limits?.seven_day;
if (fiveH?.used_percentage != null || sevenD?.used_percentage != null) {
  const last = history[history.length - 1];
  if (!last || nowMs - last.t > 55_000) {
    history.push({ t: nowMs, h: fiveH?.used_percentage ?? null, w: sevenD?.used_percentage ?? null });
    history = history.filter((s) => nowMs - s.t < 26 * 3_600_000);
    try { mkdirSync(CACHE_DIR, { recursive: true }); writeFileSync(HISTORY_FILE, JSON.stringify(history)); } catch { /* ignore */ }
  }
}

// Linear projection to the window's reset from the oldest sample in the lookback.
function project(key: "h" | "w", pct: number, resetsAt: number | undefined, lookbackMs: number, minAgeMs: number): number | null {
  if (!resetsAt) return null;
  const sample = history.find((s) => s[key] != null && nowMs - s.t <= lookbackMs && nowMs - s.t >= minAgeMs);
  if (!sample) return null;
  const slopePerH = (pct - (sample[key] as number)) / ((nowMs - sample.t) / 3_600_000);
  if (slopePerH <= 0) return null;
  const proj = Math.min(100, Math.round(pct + (slopePerH * Math.max(0, resetsAt * 1000 - nowMs)) / 3_600_000));
  return proj > Math.round(pct) ? proj : null;
}

// --- Line 1: model + limit/context gauges, each titled with a bar meter ---
const line1: string[] = [];

let modelSeg = fg(MAUVE, `✦ ${input.model?.display_name ?? "Claude"}`);
const effort = input.effort?.level;
if (effort) modelSeg += `${fg(SURFACE, " · ")}${fg(PINK, effort)}`;
line1.push(modelSeg);

const gauge = (label: string, pct: number | null | undefined, proj: number | null, extra = "") =>
  pct == null
    ? `${title(label)} ${fg(OVERLAY, "—")}`
    : `${title(label)} ${meter(pct)} ${fg(severity(pct), `${Math.round(pct)}%`)}` +
      (proj != null ? ` ${fg(severity(proj), `→${proj}%`)}` : "") + extra;

line1.push(gauge("5h limit", fiveH?.used_percentage,
  fiveH?.used_percentage != null ? project("h", fiveH.used_percentage, fiveH.resets_at, 45 * 60_000, 5 * 60_000) : null,
  fiveH?.resets_at ? fg(OVERLAY, ` resets ${fmtReset(fiveH.resets_at)}`) : ""));

line1.push(gauge("weekly", sevenD?.used_percentage,
  sevenD?.used_percentage != null ? project("w", sevenD.used_percentage, sevenD.resets_at, 6 * 3_600_000, 30 * 60_000) : null,
  sevenD?.resets_at ? fg(OVERLAY, ` resets ${fmtReset(sevenD.resets_at)}`) : ""));

line1.push(gauge("context", input.context_window?.used_percentage, null));

// Conditional session-state indicators (usually invisible).
const vim = input.vim?.mode;
if (vim) line1.push(fg(vim === "INSERT" ? GREEN : YELLOW, vim));
const agentName = input.agent?.name;
if (agentName) line1.push(fg(PEACH, `⌖ ${agentName}`));
const styleName = input.output_style?.name;
if (styleName && styleName !== "default") line1.push(`${title("style")} ${fg(LAVENDER, styleName)}`);

// --- Line 2: burn rate + cache + session stats + location ---
const line2: string[] = [];

const usage = readUsage();
if (!usage || nowMs - usage.ts > CACHE_TTL_MS) kickRecompute();
if (usage) {
  const perMin = Math.round(usage.hour / 60);
  const burnCol = perMin < 2000 ? GREEN : perMin < 5000 ? YELLOW : RED;
  line2.push(`${title("tokens")} ${fg(burnCol, `🔥${fmtTokens(perMin)}/m`)}${fg(SURFACE, " · ")}${fg(SKY, `${fmtTokens(usage.week)}/wk`)}`);
} else {
  line2.push(`${title("tokens")} ${fg(OVERLAY, "…")}`);
}

const cacheSeg = await cacheSegment(input.transcript_path, title);
if (cacheSeg) line2.push(cacheSeg);

const added = input.cost?.total_lines_added ?? 0;
const removed = input.cost?.total_lines_removed ?? 0;
if (added || removed) line2.push(`${title("diff")} ${fg(GREEN, `+${added}`)} ${fg(RED, `-${removed}`)}`);

const dur = input.cost?.total_duration_ms;
if (dur) line2.push(`${title("session")} ${fg(PINK, fmtDuration(dur))}`);

const rawDir = input.workspace?.current_dir ?? process.cwd();
const dir = rawDir.startsWith(HOME) ? "~" + rawDir.slice(HOME.length) : rawDir;
const git = gitSegment(rawDir);
line2.push(git ? `${fg(BLUE, dir)} ${git}` : fg(BLUE, dir));

console.log(line1.join(SEP));
console.log(line2.join(SEP));
