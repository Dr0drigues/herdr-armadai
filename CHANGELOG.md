# Changelog

All notable changes to this project are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [0.1.0] - 2026-12-08

### Added

- Pirate look: each agent is a ship drawn after its state (`at anchor`, `under sail`, `flag up`, `in port`), a long command is a cannon whose fuse is lit or out, the context and the cost show as a gauge and loot, and the flows as a chart; light and dark images follow Herdr's appearance; only `under sail` ships (the hull and the waves under it change position) move, plus the spark of a running command, and only at each 3 second refresh of the data: there is no continuous animation, so the panel stays light on the CPU; ships at anchor, in port or with the flag up are still, and a `flag up` ship shows it needs you by a red hanging sail with a white `!`. Every ship sits at the same left edge, with no pennant.
- Fleet (agents): each agent's state, time in that state and program; a row is named after the pane name, else the tab name prefixed by its space (`<space> / <tab>`, such as `armadai / 1`), else the terminal title (a plain terminal's title is its id); a tab named after its program, such as `Claude Code`, tells nothing, so the title comes first then; a click opens its live screen in a window.
- Cannons (long commands): terminals started with `hc run` by an agent, with their command, state, duration and last lines.
- Hold (metrics): time per state while the mod runs; for Claude Code agents, model, input, output, cache read and cache created tokens, the context of the last turn and the cost when the transcript has it, read from the end of the transcript, with `no session found in ~/.claude` or `unknown format (Claude Code <version>)` when it cannot read them.
- ArmadAI layer: the Chart section (flows) lists the runs, steps and loops of each project root (refreshed every 3 seconds and when its state folder changes, a change within a second after a cycle waiting for the next one), each agent shows its flow/step badge, and a long command shows its armadai.job name instead of its command line.
- The contract with armadai (`contract/contract.json` and an example of `flow status --json`) is copied from armadai's `master` at commit ea3be15, after 1.0.0-rc.16, because no armadai release contains it yet; a weekly check compares it with the latest release once one does.
