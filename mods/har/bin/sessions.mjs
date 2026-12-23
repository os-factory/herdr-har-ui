#!/usr/bin/env node
// Which Claude Code / Codex conversation runs in which herdr terminal, so the panel can resume the ones a
// reboot or a herdr-core crash took away.
//   sessions.mjs '[["t194", 44956], …]'        the terminals already on record: [address, root pid]
//   → { sessions: [{ address, root, pid, agent, id, cwd, name }], gone: [address], live: [id] }
// `root` is the terminal's first process (its shell). herdr-core brings a lost terminal back under the same
// address with a new shell, so a recorded root that is gone means the terminal was lost (or closed).
// `gone` lists the recorded terminals whose root is gone; `live` every conversation with a running process.
//
// A process is matched to its terminal by HC_TERMINAL_ID, which herdr-core sets in every terminal.
// Claude Code: ~/.claude/sessions/<pid>.json names the conversation of each running process.
// Codex (Linux): the running process holds its rollout file open (~/.codex/sessions/…/rollout-…-<id>.jsonl).
import { readFileSync, readdirSync, readlinkSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";

const home = homedir(), linux = process.platform === "linux";
const known = (() => { try { return JSON.parse(process.argv[2] ?? "[]"); } catch { return []; } })();
const safeDir = (p) => { try { return readdirSync(p); } catch { return []; } };
const ps = (pid, field) => { try { return execFileSync("ps", ["-o", `${field}=`, "-p", String(pid)], { encoding: "utf8" }).trim(); } catch { return ""; } };

// /proc/<pid>/stat after the command name (which may hold spaces and parentheses): state ppid pgrp session …
function stat(pid) {
  try { const s = readFileSync(`/proc/${pid}/stat`, "utf8"); return s.slice(s.lastIndexOf(")") + 2).split(" "); } catch { return null; }
}
function alive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } }
/** The herdr terminal a process runs in, or null. */
function terminalOf(pid) {
  if (linux) {
    try { return /(?:^|\0)HC_TERMINAL_ID=([^\0]+)/.exec(readFileSync(`/proc/${pid}/environ`, "utf8"))?.[1] ?? null; } catch { return null; }
  }
  try { return /\sHC_TERMINAL_ID=(\S+)/.exec(execFileSync("ps", ["eww", "-o", "command=", "-p", String(pid)], { encoding: "utf8" }))?.[1] ?? null; }
  catch { return null; }
}
/** The terminal's first process: the session leader; without /proc, the topmost ancestor in the same terminal. */
function rootOf(pid, address) {
  if (linux) return Number(stat(pid)?.[3]) || pid;
  let cur = pid;
  for (let i = 0; i < 32; i++) {
    const up = Number(ps(cur, "ppid"));
    if (!up || up <= 1 || terminalOf(up) !== address) break;
    cur = up;
  }
  return cur;
}

const found = [], live = new Set();

// Claude Code
const dir = join(home, ".claude", "sessions");
for (const f of safeDir(dir)) {
  if (!f.endsWith(".json")) continue;
  let o;
  try { o = JSON.parse(readFileSync(join(dir, f), "utf8")); } catch { continue; }
  if (!o.sessionId || !o.pid || !alive(o.pid)) continue;
  // a stale file whose pid now belongs to another process: the start time differs
  if (linux && o.procStart != null && String(stat(o.pid)?.[19]) !== String(o.procStart)) continue;
  live.add(o.sessionId);
  if ((o.kind ?? "interactive") !== "interactive") continue;
  const address = terminalOf(o.pid);
  if (address) found.push({ address, root: rootOf(o.pid, address), pid: o.pid, agent: "claude", id: o.sessionId, cwd: o.cwd ?? null, name: o.name ?? null, at: Number(o.startedAt) || 0 });
}

// Codex
if (linux) {
  for (const p of safeDir("/proc")) {
    if (!/^\d+$/.test(p)) continue;
    let comm;
    try { comm = readFileSync(`/proc/${p}/comm`, "utf8").trim(); } catch { continue; }
    if (!/^codex/.test(comm)) continue;
    let id = null;
    for (const fd of safeDir(`/proc/${p}/fd`)) {
      let to;
      try { to = readlinkSync(`/proc/${p}/fd/${fd}`); } catch { continue; }
      const m = /\/\.codex\/sessions\/.*rollout-.*-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/.exec(to);
      if (m) { id = m[1]; break; }
    }
    if (!id) continue;
    live.add(id);
    const pid = Number(p), address = terminalOf(pid);
    let cwd = null;
    try { cwd = readlinkSync(`/proc/${p}/cwd`); } catch { /* keep null */ }
    if (address) found.push({ address, root: rootOf(pid, address), pid, agent: "codex", id, cwd, name: null, at: Number(stat(pid)?.[19]) || 0 });
  }
}

// One conversation per terminal: the first one started there (an agent started by another agent comes later).
const byTerminal = new Map();
for (const s of found.sort((a, b) => a.at - b.at)) if (!byTerminal.has(s.address)) byTerminal.set(s.address, s);
const sessions = [...byTerminal.values()].map(({ at, ...s }) => s);

const gone = known.filter(([address, root]) => !(root && alive(root) && terminalOf(root) === address)).map(([address]) => address);

process.stdout.write(JSON.stringify({ sessions, gone, live: [...live] }));
