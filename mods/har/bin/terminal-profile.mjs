#!/usr/bin/env node
// Makes herdr's terminals look like the terminal you already use: its shell, font, text size and colors.
//   terminal-profile.mjs                    show what was found and what would change
//   terminal-profile.mjs --apply            write it (each changed file is backed up beside itself first)
//   terminal-profile.mjs --terminal kitty   read this terminal instead of the detected one
// Reads kitty, Ghostty, Alacritty and foot. The terminal is $TERMINAL, else the first entry of
// xdg-terminals.list, else the first of those four with a config file.
// Writes, and only what the terminal's config sets:
//   ~/.config/herdr-app/settings.json     font, font_size, theme
//   ~/.config/herdr-app/themes/<name>.json   when the config names background, foreground and all 16 colors
//   ~/.config/herdr-core/config.toml      shell = [...], when it differs from $SHELL and none is set there
import { readFileSync, writeFileSync, existsSync, copyFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { join, dirname, basename, isAbsolute } from "node:path";

const home = homedir(), argv = process.argv.slice(2);
const apply = argv.includes("--apply");
const forced = argv.includes("--terminal") ? argv[argv.indexOf("--terminal") + 1] : null;
const config = process.env.XDG_CONFIG_HOME || join(home, ".config");
const appHome = process.env.HERDR_APP_HOME || join(home, ".config", "herdr-app");
const coreConfig = join(home, ".config", "herdr-core", "config.toml");
const read = (p) => { try { return readFileSync(p, "utf8"); } catch { return null; } };
const tilde = (p) => p.replace(/^~(?=\/|$)/, home);
const unquote = (v) => v.trim().replace(/^(["'])(.*)\1$/, "$2");
const hex = (v) => { const m = /^(?:#|0x)?([0-9a-f]{6})$/i.exec(unquote(v ?? "")); return m ? `#${m[1].toLowerCase()}` : null; };

// ---- one reader per terminal: { shell: [argv] | null, font, size (pt), colors: { background, foreground,
//      cursor, selection, ansi: [16] } } -------------------------------------------------------------------
function kitty(path) {
  const kv = {};
  const load = (file, depth = 0) => {
    const text = read(file);
    if (text == null || depth > 8) return;
    for (const raw of text.split("\n")) {
      const m = /^\s*([A-Za-z_][\w]*)\s+(.+?)\s*$/.exec(raw);
      if (!m || raw.trimStart().startsWith("#")) continue;
      if (m[1] === "include") { const f = tilde(m[2]); load(isAbsolute(f) ? f : join(dirname(file), f), depth + 1); }
      else kv[m[1]] = m[2];
    }
  };
  load(path);
  const family = /family=(?:"([^"]+)"|(\S+))/.exec(kv.font_family ?? "");
  return {
    shell: kv.shell && kv.shell !== "." ? kv.shell.split(/\s+/) : null,
    font: family ? family[1] ?? family[2] : kv.font_family && kv.font_family !== "monospace" ? kv.font_family : null,
    size: Number(kv.font_size) || null,
    colors: { background: hex(kv.background), foreground: hex(kv.foreground), cursor: hex(kv.cursor), selection: hex(kv.selection_background),
      ansi: Array.from({ length: 16 }, (_, i) => hex(kv[`color${i}`])) },
  };
}

function ghostty(path) {
  const kv = {}, ansi = Array(16).fill(null);
  for (const raw of (read(path) ?? "").split("\n")) {
    const m = /^\s*([\w-]+)\s*=\s*(.*?)\s*$/.exec(raw);
    if (!m) continue;
    const p = m[1] === "palette" && /^(\d+)=(.+)$/.exec(m[2]);
    if (p && Number(p[1]) < 16) ansi[Number(p[1])] = hex(p[2]);
    else if (m[1] === "font-family" && kv[m[1]]) continue;   // the first one is the main font, the rest fallbacks
    else kv[m[1]] = unquote(m[2]);
  }
  const command = (kv.command ?? "").replace(/^(direct|shell):/, "").trim();
  return { shell: command ? command.split(/\s+/) : null, font: kv["font-family"] || null, size: Number(kv["font-size"]) || null,
    colors: { background: hex(kv.background), foreground: hex(kv.foreground), cursor: hex(kv["cursor-color"]), selection: hex(kv["selection-background"]), ansi } };
}

// The TOML these files use: [tables], key = "string" | number, and one-line { inline = "tables" }.
function toml(text) {
  const out = {};
  let table = "";
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\s+#.*$/, "").trim();
    const t = /^\[([\w.-]+)\]$/.exec(line);
    if (t) { table = t[1]; continue; }
    const m = /^([\w-]+)\s*=\s*(.+)$/.exec(line);
    if (!m) continue;
    const key = table ? `${table}.${m[1]}` : m[1];
    const inline = /^\{(.*)\}$/.exec(m[2]);
    if (inline) for (const part of inline[1].split(/,(?![^\[]*\])/)) { const x = /^\s*([\w-]+)\s*=\s*(.+?)\s*$/.exec(part); if (x) out[`${key}.${x[1]}`] = unquote(x[2]); }
    else out[key] = unquote(m[2]);
  }
  return out;
}
function alacritty(path) {
  const c = toml(read(path) ?? "");
  const program = c["terminal.shell.program"] ?? c["terminal.shell"] ?? c["shell.program"] ?? c.shell;
  const names = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"];
  return { shell: program ? [program] : null, font: c["font.normal.family"] || null, size: Number(c["font.size"]) || null,
    colors: { background: hex(c["colors.primary.background"]), foreground: hex(c["colors.primary.foreground"]), cursor: hex(c["colors.cursor.cursor"]),
      selection: hex(c["colors.selection.background"]), ansi: [...names.map((n) => hex(c[`colors.normal.${n}`])), ...names.map((n) => hex(c[`colors.bright.${n}`]))] } };
}

function foot(path) {
  const c = {};
  let section = "main";
  for (const raw of (read(path) ?? "").split("\n")) {
    const s = /^\s*\[([\w-]+)\]/.exec(raw);
    if (s) { section = s[1]; continue; }
    const m = /^\s*([\w-]+)\s*=\s*(.*?)\s*$/.exec(raw);
    if (m && !raw.trimStart().startsWith("#")) c[`${section}.${m[1]}`] = m[2];
  }
  const font = (c["main.font"] ?? "").split(",")[0], size = /:(?:pixel)?size=([\d.]+)/.exec(font);
  const color = (k) => hex(c[`colors.${k}`]) ?? hex(c[`colors-dark.${k}`]);
  return { shell: c["main.shell"] ? c["main.shell"].split(/\s+/) : null, font: font.split(":")[0] || null, size: size ? Number(size[1]) : null,
    colors: { background: color("background"), foreground: color("foreground"), cursor: null, selection: color("selection-background"),
      ansi: [...Array.from({ length: 8 }, (_, i) => color(`regular${i}`)), ...Array.from({ length: 8 }, (_, i) => color(`bright${i}`))] } };
}

const TERMINALS = {
  kitty: { read: kitty, files: [join(config, "kitty", "kitty.conf")] },
  ghostty: { read: ghostty, files: [join(config, "ghostty", "config"), join(home, "Library", "Application Support", "com.mitchellh.ghostty", "config")] },
  alacritty: { read: alacritty, files: [join(config, "alacritty", "alacritty.toml"), join(home, ".alacritty.toml")] },
  foot: { read: foot, files: [join(config, "foot", "foot.ini")] },
};
const configOf = (name) => TERMINALS[name]?.files.find((f) => existsSync(f)) ?? null;

function detect() {
  const known = (v) => Object.keys(TERMINALS).find((k) => basename(v ?? "").toLowerCase().replace(/\.desktop$/, "").split(/[.\s]/).includes(k)
    || basename(v ?? "").toLowerCase().startsWith(k));
  if (forced) return { name: forced, why: "--terminal" };
  const env = known(process.env.TERMINAL);
  if (env) return { name: env, why: "$TERMINAL" };
  for (const f of [join(config, "xdg-terminals.list"), "/etc/xdg/xdg-terminals.list"]) {
    const first = (read(f) ?? "").split("\n").map((l) => l.trim()).find((l) => l && !l.startsWith("#"));
    const hit = first && Object.keys(TERMINALS).find((k) => first.toLowerCase().includes(k));
    if (hit) return { name: hit, why: f };
  }
  const have = Object.keys(TERMINALS).find((k) => configOf(k));
  return have ? { name: have, why: "its config file is the only one found, or the first" } : null;
}

/** The installed family a config's font name means: kitty accepts "JetBrains Mono Nerd Font" for the family
 *  fontconfig calls "JetBrainsMono Nerd Font". Without fontconfig the name is kept. */
function family(name) {
  let list;
  try { list = execFileSync("fc-list", [":", "family"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split("\n").flatMap((l) => l.split(",")); }
  catch { return { name, installed: null }; }
  const key = (s) => s.toLowerCase().replace(/[\s_-]/g, "");
  const hit = list.map((f) => f.trim()).find((f) => f === name) ?? list.map((f) => f.trim()).find((f) => key(f) === key(name));
  return { name: hit ?? name, installed: Boolean(hit) };
}

// ---- main -------------------------------------------------------------------------------------------------
const found = detect();
if (!found || !TERMINALS[found.name]) {
  console.log(found ? `Don't know how to read "${found.name}". Known: ${Object.keys(TERMINALS).join(", ")}.`
    : `No terminal config found. Looked for: ${Object.keys(TERMINALS).join(", ")} (or pass --terminal <name>).`);
  process.exit(found ? 2 : 0);
}
const file = configOf(found.name);
if (!file) { console.log(`${found.name} (${found.why}) has no config file: it runs on its defaults, nothing to match.`); process.exit(0); }
const profile = TERMINALS[found.name].read(file);
console.log(`Terminal: ${found.name} (${found.why})\nConfig:   ${file}\n`);

const settingsPath = join(appHome, "settings.json");
let settings = {};
try { settings = JSON.parse(read(settingsPath) ?? "{}"); } catch { console.log(`${settingsPath} is not valid JSON: leaving it alone.`); process.exit(1); }
const next = { ...settings }, notes = [], writes = [];

if (profile.font) {
  const f = family(profile.font);
  if (f.installed === false) notes.push(`font  "${profile.font}" is not installed: skipped`);
  else next.font = f.name;
}
if (profile.size) {
  // herdr's font_size is px before its zoom; a terminal's is points (96 dpi; a Mac point is a pixel)
  const px = profile.size * (process.platform === "darwin" ? 1 : 96 / 72) / (Number(settings.zoom) || 1);
  next.font_size = Math.round(px * 10) / 10;
}
const c = profile.colors;
const themed = c.background && c.foreground && c.ansi.every(Boolean);
const themeName = `terminal-${found.name}`, themePath = join(appHome, "themes", `${themeName}.json`);
if (themed) {
  const theme = { background: c.background, foreground: c.foreground, selection: c.selection ?? c.ansi[8], ...(c.cursor ? { cursor: c.cursor } : {}), ansi: c.ansi };
  const text = JSON.stringify(theme, null, 2) + "\n";
  if (read(themePath) !== text) writes.push([themePath, text]);
  next.theme = themeName;
} else notes.push(c.background || c.ansi.some(Boolean)
  ? "colors  the config sets only some of them: theme left as it is"
  : "colors  not set in the config (a named theme, or set by the shell): theme left as it is");

for (const k of ["font", "font_size", "theme"]) {
  if (next[k] === undefined || (k === "theme" && !themed)) continue;
  console.log(`${k.padEnd(10)}${JSON.stringify(settings[k] ?? null)} → ${JSON.stringify(next[k])}${settings[k] === next[k] ? "  (already)" : ""}`);
}
if (JSON.stringify(next) !== JSON.stringify(settings)) writes.push([settingsPath, JSON.stringify(next, null, 2) + "\n"]);

if (profile.shell) {
  const mine = basename(process.env.SHELL ?? ""), core = read(coreConfig) ?? "";
  if (basename(profile.shell[0]) === mine) notes.push(`shell  ${profile.shell[0]} is your login shell already`);
  else if (/^\s*shell\s*=/m.test(core)) notes.push(`shell  ${coreConfig} already sets one: left as it is`);
  else {
    console.log(`${"shell".padEnd(10)}${JSON.stringify(mine || null)} → ${JSON.stringify(profile.shell)}  (new terminals; ${coreConfig})`);
    writes.push([coreConfig, `${core}${core && !core.endsWith("\n") ? "\n" : ""}# The shell ${found.name} starts (written by herdr-har-ui's terminal-profile.mjs).\nshell = ${JSON.stringify(profile.shell)}\n`]);
  }
}
for (const n of notes) console.log(n);

if (!writes.length) { console.log("\nNothing to change."); process.exit(0); }
if (!apply) { console.log(`\nWould write:\n${writes.map(([p]) => `  ${p}`).join("\n")}\nRun again with --apply to do it.`); process.exit(0); }
const stamp = Math.floor(Date.now() / 1000);
for (const [path, text] of writes) {
  mkdirSync(dirname(path), { recursive: true });
  if (existsSync(path)) copyFileSync(path, `${path}.bak.${stamp}`);
  writeFileSync(path, text);
  console.log(`wrote ${path}${existsSync(`${path}.bak.${stamp}`) ? `  (backup: ${basename(path)}.bak.${stamp})` : ""}`);
}
console.log("\nherdr applies the look right away; the shell applies to new terminals.");
