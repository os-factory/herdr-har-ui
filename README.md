# herdr-har-ui

A [herdr](https://herdr.dev) layout for [HAR](https://github.com/os-factory/har). It puts your HAR projects, their agent slots, the coding agents running in them, the verification pipeline and OTel cost right next to your terminals.

![The HAR layout in herdr: project tree on the left, project overview on the right](docs/screenshots/default-view.png)

- **Left:** every HAR project, with its slots listed underneath, one line per slot.
- **Right:** the selected project's overview (usage, pipeline health, factory lines, work units) or the selected slot.
- **Bottom:** a status bar for the selected project.
- herdr's own pieces stay: its sidebar footer (**Settings**, **Add machine**), the tab bar, its space menu (right-click a space in Open spaces) and the command palette (`Ctrl+Shift+P`, hinted in the status bar).

## Features

### Project tree

- Each project is one line: name, path, slots in use, a chat icon that starts the agent in the project itself (no slot), and, on hover, a **×** that removes the project from the sidebar.
- Each slot is one line: a status dot, `#id`, work unit, PR number, `↑` unpushed commits, `●` uncommitted changes, `stale`, and the last verify result.
- Under the slots, the **new slot** bar names the next available slot; its **+** starts a new discussion in it. In detailed view, or with the next slot hidden in Settings, the **+** is on the project line instead.
- Below that, the project's Claude Code and Codex conversations that didn't run in a slot: 4 at first, **Load more** for the rest. Click one to resume it.
- One search box covers projects, slots, work units, branches, PRs, commits and agent prompts. It also finds HAR projects on this machine that you haven't added yet.
- The right panel switches between **Mission Control** (the HAR panel), **Files** and **Changes** with the buttons at the right of the tab row. Click the active button to hide it. Gaps between panes are off by default (Settings → Spacing).
- A header button switches to detailed cards, which show the branch, ahead/behind, PR state and a strip with one cell per verification stage.

### New discussion

**+** opens a dialog for the work unit, title and first message, with the next available slot picked, then launches it and starts your agent CLI (Claude Code or Codex) inside the new worktree. The next available slot is the first one after the slot launched last, starting again from 1 after the highest, that is free, isn't already being launched, and whose ports nothing else holds. Settings → New discussion → Quick skips the dialog.

How many slots a project can have is the harness's `agentSlots.max` (`.har/stages.json`). Set it well above what you run at once and you never hit it; each free slot adds about 50 ms to a status read.

When the harness has no slot left, a dialog ranks the slots from safest to free to riskiest. Each slot shows PR state, push state, uncommitted changes, last verify, open agents, cost and last commit. You choose to free it with **Teardown** or **Complete**.

![Slot chooser when every slot is taken](docs/screenshots/free-slot-popup.png)

### Chat without a slot

The chat icon on a project row, or **Chat in repo**, starts Claude Code or Codex in the project's own checkout: no worktree, no `har env launch`. Use it to ask questions, read code or plan. Each chat is a tab in the project's `<project> · chat` space.

### Chat view

[herdr-claude-chat](https://github.com/adamentwistle/herdr-claude-chat) turns any Claude Code terminal into a chat with bubbles, tool cards, permission prompts and a composer. Press `ctrl-shift-j` or use the toggle at the right of the tab row to swap between the terminal and the chat. The session keeps running throughout.

### Overview and slot view

The **project overview** shows:
- **OTel usage:** the repo total, each model and each slot.
- **Pipeline health:** the last 16 verifies per stage, with pass rate, median duration and flaky stages.
- **Factory lines:** stations shown as pills.
- **Work units:** the slot working on each, attempts, cost and last activity.

![Detailed slot cards, factory lines and work units](docs/screenshots/detail-view.png)

Clicking a slot takes you back to its agent, or resumes its last Claude Code or Codex conversation when none is running. The slot view lists all of its conversations.

After a reboot or a herdr-core crash, herdr brings each terminal back as a plain shell. The panel remembers which Claude Code or Codex conversation ran in which terminal and offers to resume them in place (**Settings → After a restart**: Ask, Auto or Off).

**Settings → Terminal look → Match my terminal** (or `./install.sh --match-terminal`) gives herdr's terminals the shell, font and colors of the terminal you already use: kitty, Ghostty, Alacritty or foot.

The **slot view** shows the work unit, branch and base, Git & PR state with a "safe to free" verdict, and usage. It also lists previews, the herdr agents in the worktree, readiness warnings and recent runs. Its verification pipeline updates live while `har env verify` runs in its tab. Its buttons are Verify --full, Verify, Open space, Start agent, Mission Control, Complete… and Teardown….

![Work units with their slot, attempts and cost](docs/screenshots/work-unit-view.png)

## Requirements

- herdr desktop app (`herdr-app`)
- [`@osfactory/har`](https://www.npmjs.com/package/@osfactory/har) installed globally (`npm i -g @osfactory/har`). The panel finds it through your login or interactive shell (bash, zsh, fish, nu) or the usual nvm/volta/fnm/mise/asdf/Homebrew folders. You can also set its path in Settings.
- Optional, installed by default: [herdr-web-browser](https://github.com/MattJColes/herdr-web-browser), so panel links open in a browser pane inside herdr. It's built from source, which needs Rust (`cargo`) and git. Skip it with `--no-browser`.
- Optional, installed by default: [herdr-claude-chat](https://github.com/adamentwistle/herdr-claude-chat), the chat view of a Claude Code terminal. It needs git and python3. Skip it with `--no-chat`.
- Optional: `gh`, logged in, for PR state
- Optional: Mission Control (`har control up`) for OTel cost and tokens

## Install

```bash
git clone https://github.com/os-factory/herdr-har-ui
cd herdr-har-ui
./install.sh
```

Then switch to the layout in herdr with `ctrl-shift-l` → **HAR**. On first run, the project list starts with the projects HAR already knows (`~/.har/repos.json`). Add more with **+** in the header or from the search results.

### What `install.sh` sets up

| Piece | What it is | Where |
|---|---|---|
| **HAR layout + mod** | the project tree, slot panel and status bar | `~/.config/herdr-app/layouts/har.json`, `mods/har/` |
| **[herdr-web-browser](https://github.com/MattJColes/herdr-web-browser)** | a browser that opens as a pane inside herdr. The HAR panel opens preview URLs, PRs and Mission Control in it, beside your agent, instead of switching to another app. It also adds **Browser** to herdr's **+** menu. | built from source in `~/.local/src/herdr-web-browser`, linked as `~/.local/bin/herdr-web-browser`, with its own Chrome for Testing (~200 MB) |
| **[herdr-claude-chat](https://github.com/adamentwistle/herdr-claude-chat)** | a chat view of a live Claude Code session, swapped with its terminal by `ctrl-shift-j` or the toggle in the tab row | a pinned version copied to `~/.config/herdr-app/mods/claude-chat`, with `mods/har/patches/claude-chat-linux.patch` applied so it runs on Linux; `ctrl-shift-j` added to `keys.json` if free |

The browser is a separate open-source project by Matt Coles. It needs **Rust (`cargo`) and git** to build. If they're missing, the installer skips it and links open in your normal browser; you can install it later from **Settings → Links → Install browser**.

The chat view is a separate open-source project by Adam Entwistle (MIT), built for macOS. The installer pins a known version and applies a small patch so it also runs on Linux; see the [guide](docs/guide.md#chat-view). It needs **git and python3**, and is also available later from **Settings → Chat view → Install chat**.

The browser's agent-instructions step (a "use this browser" section in Claude Code / Codex / OpenCode / Pi global instructions) is **off** unless you ask for it.

| Option | Does |
|---|---|
| `--link` | symlink instead of copy, so `git pull` updates herdr straight away |
| `--no-browser` | don't install herdr-web-browser |
| `--browser-agents` | also run the browser's agent-instructions step |
| `--no-chat` | don't install herdr-claude-chat, and leave its toggle out of the layout |

## Documentation

The **[user guide](docs/guide.md)** covers:
- every panel, and how to read the compact rows;
- what search matches;
- how slots are ranked for freeing;
- settings and key commands;
- where each number comes from;
- troubleshooting and customising the layout.

## Repository layout

```
install.sh                 copy or link into ~/.config/herdr-app
layouts/har.json           the herdr layout (sidebar tree, work area, right panel, status bar)
mods/har/main.js           views: tree, detail, status, free (dialog), settings
mods/har/data.js           data layer: har CLI, git, gh, Mission Control
mods/har/lanes.js          commit-graph lane layout, from herdr-git-graph (MIT, Rabeeh T A)
mods/har-tabs/main.js      the tab row: herdr's tabs mod with the Mission Control | Files | Changes buttons
mods/har/bin/              launch-agent.sh (free → launch → agent), collect.mjs (git + work units), worktree.mjs (a slot's files and commits), conversations.mjs, sessions.mjs (the conversation in each terminal), terminal-profile.mjs (the look of your own terminal), find-tools.sh (finds har/node/gh),
                           install-browser.sh, install-chat.sh
mods/har/patches/          claude-chat-linux.patch (herdr-claude-chat on Linux and under wrappers)
mods/har/icons/            Lucide icons (ISC)
docs/                      user guide and screenshots
```

## License

Apache-2.0
