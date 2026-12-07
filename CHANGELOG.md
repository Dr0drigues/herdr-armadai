# Changelog

All notable changes to this project are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- Agents: each agent's state, time in that state and program; a click opens its live screen in a window.
- Long commands: terminals started with `hc run` by an agent, with their command, state, duration and last lines.
- Metrics: time per state while the mod runs; for Claude Code agents, model, input, output, cache read and cache created tokens, the context of the last turn and the cost when the transcript has it, read from the end of the transcript, with `no session found in ~/.claude` or `unknown format (Claude Code <version>)` when it cannot read them.
- ArmadAI layer: the Flows section lists the runs, steps and loops of each project root (refreshed every 3 seconds and when its state folder changes), each agent shows its flow/step badge, and a long command shows its armadai.job name instead of its command line.
- The contract with armadai (`contract/contract.json` and an example of `flow status --json`) is copied from armadai's `master` at commit ea3be15, after 1.0.0-rc.16, because no armadai release contains it yet; a weekly check compares it with the latest release once one does.
