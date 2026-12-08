# herdr-armadai

A Herdr.app mod that shows each agent's live screen, the long commands they run and per-agent metrics, with an extra layer for projects that use [ArmadAI](https://github.com/Dr0drigues/armadai).

## Install

Copy the folder `mods/armadai` of this repository into `~/.config/herdr-app/mods/`, for example `cp -R mods/armadai ~/.config/herdr-app/mods/armadai`. Nothing in this repository installs it for you. The first time Herdr sees the folder it docks the mod on the right (`mod.json`: `place: "right"`, `size: 360`); after that, your layouts decide. Saving a file of the folder reloads the mod.

Herdr also writes `jsconfig.json` and `gpui-kit.d.ts` into the mod's folder. They are not part of this repository.

The Herdr interface the mod relies on was measured with herdr-app 0.1.20 and hc 0.1.23. It is not versioned by Herdr and may change in an update: run `herdr-app check ~/.config/herdr-app/mods/armadai` after updating Herdr.

## What it reads and runs

The mod is trusted code that runs with your rights and is not isolated. This is everything the core does outside its own folder:

- It reads Herdr's live lists (`agents()`, `terminals()`, `panes()`) and the theme. It rereads them every 3 seconds, in memory, without starting any program.
- It runs `hc read <terminal> --lines 40`, every 3 seconds, for each long command that is running (at most 8), to show its last lines. It does so only while the Herdr window is visible.
- While a terminal's window is open, it also runs `hc read <terminal> --lines 40` every 3 seconds for that terminal (an agent or a command), to show its last lines under it, only while the Herdr window is visible, and stops when you close the window.
- It opens a window (`openOverlay`) with the terminal you clicked, and closes it with its `Close` button.
- For an agent that runs Claude Code, it reads `~/.claude/sessions/<pid>.json` for the pid in the foreground of the agent's terminal (to get the session id and folder), then runs `tail -c 4194304` on that session's transcript in `~/.claude/projects/`. It keeps only numbers (token counts, cost), the model name and the Claude Code version; the text of the conversation is not kept or shown. The format of transcripts is not documented by Anthropic and changes between Claude Code versions: a key it does not find shows as the absent value. Only sessions under `~/.claude` are found: a Claude Code started with another `CLAUDE_CONFIG_DIR` shows as `no session found in ~/.claude`. Tried with Claude Code 2.1.337.
- It keeps the time each agent spends in each state in memory, since the mod started. Nothing is written to disk.

It writes no file, uses no network, and starts no program other than `hc`, with the verbs `ls`, `get` and `read` only, `tail -c 4194304` on a transcript, and `armadai` with `--version` and `flow status --json` only (see ArmadAI layer). A test of the content of `mods/armadai` refuses anything else. This test reads the source text: it guards against an accidental drift, not against a hostile change, and it cannot see values computed while the mod runs. Read the code before installing a version you did not review.

## ArmadAI layer

The layer only shows for an agent whose folder, or one of its parents (at most 12 levels up, and not above your home folder), holds `.armadai/project.yaml`, and only when an `armadai` binary is in your `PATH`. Otherwise nothing of it is visible and it runs nothing. It calls the `armadai` binary, which has its own license and is not redistributed by this mod: `armadai --version` once (after the first project is found), then `armadai flow status --json` every 3 seconds and when its state folder changes, once per project root, in that root (a change within a second after a cycle waits for the next 3 second cycle). It reads `<ancestor of the agent's folder>/.armadai/project.yaml` (existence only) and watches `<root>/.armadai/state/claude` for changes. It shows the flows (runs, steps, loops), a `<flow>/<step>` badge from the labels of the agent's terminal, and the name of a long command from its `armadai.job` label. The names it relies on (labels, keys of `flow status --json`) come from `contract/contract.json`, copied from armadai at the commit named in the changelog.

While Herdr's window is hidden, the layer runs nothing and watches nothing.

An agent working in a git worktree that has no `.armadai` folder of its own shows no badge and no flows: in this version, the layer does not follow a worktree back to its main checkout.

## Look

The images are drawn from scratch for this mod and are under its MIT license; none is copied from, traced from or based on another mod, an artist's work or a franchise.

Only a ship under sail moves, and so does the spark of a running command: at each refresh of the 3 second data cycle the hull moves up or down by 2 px and the waves under it shift by half a wavelength, and the spark lights or goes out. There is no continuous animation (it costs about 13 points of CPU, because Herdr redraws the whole window while any animation runs), so nothing moves between two refreshes, and nothing moves when the panel is hidden, as the data cycle stops. A ship at anchor, in port or with its flag up is still (the flag-up ship says it needs you by its red hanging sail with a white "!"). The motion cannot be turned off in this version: no reduced-motion setting that a mod can read was found in Herdr's documentation, and the mod has no settings. Each ship keeps its state word and a still image that tells its state apart.

## License

MIT, see [LICENSE](LICENSE).
