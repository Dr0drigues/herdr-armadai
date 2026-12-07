// Views of the mod: Agents, Long commands, Metrics, Flows, and the title bar of the live-screen window.
// The same View renders both: a window's title bar and lines block get props { role, terminal }.

import { h_flex, v_flex } from "gpui-base";
import { div, View } from "gpui-kit";
import {
  claudeAgents,
  isClaude,
  pruneClaude,
  readTargets,
  snapshot,
} from "./agents.js";
import {
  agentBadge,
  commandJob,
  layerCycle,
  stateFolder,
} from "./armadai-flows.js";
import { flowLines } from "./armadai-lines.js";
import { MOD_NAME } from "./armadai-name.js";
import {
  agents,
  checking,
  closeOverlay,
  exec,
  hc,
  home,
  openOverlay,
  panes,
  props,
  readTextFile,
  terminals,
  theme,
  watchFolder,
  window,
} from "./host.js";
import {
  ABSENT,
  CLOSE,
  claudeLines,
  commandName,
  commandState,
  formatDuration,
  SECTIONS,
  stateTimes,
  TRANSCRIPT_LIMIT,
  windowTitle,
} from "./labels.js";
import { commandDuration, createStateClock, tick } from "./metrics.js";
import { metricsFor, sessionFile } from "./sessions.js";

const REFRESH_MS = 3000;
// Each pass tails 4 MiB per Claude Code agent: slower than the 3 s lists, and totals need no more.
const CLAUDE_MS = 10000;
const SCREEN_LINES = "40";
// shortcut: at most 8 commands are read per cycle, raise it if someone runs more at once.
const MAX_READS = 8;
const LINES_PX = 120;

function live() {
  return snapshot({
    agents: agents(),
    terminals: terminals(),
    panes: panes(),
    now: Date.now(),
  });
}

export default class ModView extends View {
  init(_p, cx) {
    this.screens = {};
    this.firstSeen = new Map();
    this.firstFinished = new Map();
    this.claude = {};
    this.reading = false;
    this.clock = createStateClock();
    // The layer's state: the project root of each cwd (read again when the view opens), the one binary
    // check, the last cycle, the pending watches and whether a cycle is running.
    this.roots = new Map();
    this.binary = {};
    this.layer = { byAgent: new Map(), flows: new Map() };
    this.watches = new Map();
    this.layerBusy = false;
    if (props()?.role === "titlebar" || checking()) return;
    cx.timer.every(REFRESH_MS, (cx) => this.refresh(cx));
    if (props()?.role === "lines") this.refresh(cx);
    else {
      cx.timer.every(CLAUDE_MS, (cx) => this.refreshClaude(cx));
      this.refreshClaude(cx);
      this.refreshLayer(cx);
    }
  }

  /** Effects handed to the layer; only the layer modules call them. */
  layerIo() {
    if (checking()) return null;
    return {
      runArmadai: (args, cwd) => exec("armadai", args, { cwd }),
      read: (path) => readTextFile(path),
      home: home(),
      cache: this.roots,
      memo: this.binary,
    };
  }

  /** One layer cycle: the root of each agent and the flows of each root. Rides the 3 s refresh, no timer of its own. */
  refreshLayer(cx) {
    const io = this.layerIo();
    if (io === null || this.layerBusy || window()?.visible === false) return;
    this.layerBusy = true;
    const rows = live().agents;
    try {
      cx.spawn(async (cx) => {
        try {
          this.layer = await layerCycle(rows, io);
          // The window may have hidden during the cycle: no watch is armed again after stopWatches().
          if (window()?.visible !== false) this.syncWatches(cx);
        } finally {
          this.layerBusy = false;
        }
        cx.notify();
      });
    } catch (e) {
      this.layerBusy = false; // spawn itself threw: the task and its finally never ran
      throw e;
    }
  }

  /** One watch per project root that is shown, none for a root that went; a watch is armed again after each change. */
  syncWatches(cx) {
    for (const [root, w] of this.watches) {
      if (this.layer.flows.has(root)) continue;
      w.cancel();
      this.watches.delete(root);
    }
    for (const root of this.layer.flows.keys())
      if (!this.watches.has(root)) this.armWatch(root, cx);
  }

  armWatch(root, cx) {
    if (checking()) return;
    if (window()?.visible === false) return;
    let w;
    try {
      w = watchFolder(stateFolder(root));
    } catch {
      return; // refused (too many watches): the 3 s cycle still refreshes
    }
    this.watches.set(root, w);
    cx.spawn(async (cx) => {
      try {
        await w;
      } catch {
        // the folder is not there yet: the next cycle arms it again
        if (this.watches.get(root) === w) this.watches.delete(root);
        return;
      }
      if (this.watches.get(root) !== w) return; // cancelled
      this.armWatch(root, cx);
      this.refreshLayer(cx);
    });
  }

  /** Cancels every watch: the section is hidden. */
  stopWatches() {
    for (const w of this.watches.values()) w.cancel();
    this.watches.clear();
  }

  /** Reads the Claude Code metrics of each agent that runs it; skipped while hidden or during a check. */
  refreshClaude(cx) {
    if (checking()) return;
    if (window()?.visible === false) return;
    if (this.reading) return; // a pass longer than the timer must not pile up
    const rows = live().agents;
    const targets = claudeAgents(rows).map((a) => a.address);
    this.claude = pruneClaude(this.claude, rows);
    this.reading = true;
    try {
      cx.spawn(async (cx) => {
        try {
          for (const address of targets) {
            try {
              this.claude[address] = await this.loadClaude(address);
            } catch {
              this.claude[address] = { none: "absent" };
            }
          }
        } finally {
          this.reading = false;
        }
        cx.notify();
      });
    } catch (e) {
      this.reading = false; // spawn itself threw: the task and its finally never ran
      throw e;
    }
  }

  /** Reads the last lines of the terminals in `readTargets`; skipped while hidden or during a check. */
  refresh(cx) {
    if (checking()) return;
    if (window()?.visible === false) {
      this.stopWatches();
      this.roots.clear(); // the next cycle after the window shows again reads the projects afresh
      return;
    }
    if (props()?.role !== "lines") this.refreshLayer(cx);
    const targets = readTargets({
      role: props()?.role,
      terminal: props()?.terminal,
      commands: live().commands,
      max: MAX_READS,
    });
    cx.spawn(async (cx) => {
      for (const address of targets) {
        try {
          const r = await hc(["read", address, "--lines", SCREEN_LINES]);
          this.screens[address] = r.stdout;
        } catch {
          // a terminal that went away or a read that cannot start: keep the last screen
        }
      }
      cx.notify();
    });
  }

  /**
   * Token counts and model name of the Claude Code session in a terminal, or `{none: "absent"}`.
   * Reads the session file of the foreground pid and the last 4 MiB of its transcript; nothing else.
   */
  async loadClaude(address) {
    if (checking()) return { none: "absent" };
    const configDir = `${home()}/.claude`;
    return metricsFor(address, {
      configDir,
      get: async (a) => (await hc(["get", a, "--json"])).stdout,
      readSession: (pid) => readTextFile(sessionFile(configDir, pid)),
      tail: async (path) => {
        const r = await exec("tail", ["-c", "4194304", path]);
        return r.code === 0 ? r.stdout : null;
      },
    });
  }

  /** Opens a terminal's live screen: a window with a title bar, the terminal and its last lines. */
  open(address) {
    if (checking()) return;
    const name = MOD_NAME;
    openOverlay({
      kind: "window",
      key: `${name}-${address}`,
      width: 0.6,
      height: 0.55,
      layout: {
        type: "column",
        children: [
          {
            type: "block",
            size: { px: 28 },
            content: {
              mod: name,
              props: { role: "titlebar", terminal: address },
            },
          },
          { type: "block", content: { terminal: address } },
          {
            type: "block",
            size: { px: LINES_PX },
            content: {
              mod: name,
              props: { role: "lines", terminal: address },
            },
          },
        ],
      },
    });
  }

  heading(t, text) {
    return div()
      .pt(10)
      .pb(4)
      .font_semibold()
      .text_color(t.foreground)
      .child(text);
  }

  muted(t, text) {
    return div().truncate().text_color(t.dim).child(text);
  }

  agentRow(t, a) {
    const flowStep = agentBadge(a, this.layer.byAgent);
    return h_flex()
      .id(`agent-${a.address}`)
      .gap(8)
      .py(2)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(() => this.open(a.address))
      .child(div().flex_1().truncate().text_color(t.foreground).child(a.name))
      .when(flowStep !== null, (el) =>
        el.child(div().flex_none().text_color(t.dim).child(flowStep)),
      )
      .child(
        div()
          .flex_none()
          .text_color(t[a.status] ?? t.dim)
          .child(a.status),
      )
      .child(
        div().flex_none().text_color(t.dim).child(formatDuration(a.inStateMs)),
      )
      .child(
        div()
          .flex_none()
          .text_color(t.dim)
          .child(a.programName ?? ABSENT),
      );
  }

  commandRow(t, c, now) {
    if (!this.firstSeen.has(c.address)) this.firstSeen.set(c.address, now);
    if (!c.running && !this.firstFinished.has(c.address))
      this.firstFinished.set(c.address, now);
    const duration = commandDuration(
      c,
      now,
      this.firstSeen.get(c.address),
      this.firstFinished.get(c.address),
    );
    const screen = this.screens[c.address];
    return v_flex()
      .id(`command-${c.address}`)
      .py(2)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(() => this.open(c.address))
      .child(
        h_flex()
          .gap(8)
          .child(
            div()
              .flex_1()
              .truncate()
              .text_color(t.foreground)
              .child(commandJob(c, this.layer.byAgent) ?? commandName(c)),
          )
          .child(div().flex_none().text_color(t.dim).child(commandState(c)))
          .child(
            div().flex_none().text_color(t.dim).child(formatDuration(duration)),
          ),
      )
      .when(c.running && Boolean(screen), (el) =>
        el.child(
          v_flex()
            .id(`screen-${c.address}`)
            .max_h(120)
            .overflow_y_scrollbar()
            .text_size(11)
            .text_color(t.dim)
            .children(screen.split("\n").map((line) => div().child(line))),
        ),
      );
  }

  metricRow(t, a, totals) {
    const row = h_flex()
      .gap(8)
      .py(2)
      .child(div().flex_none().text_color(t.foreground).child(a.name))
      .child(
        div().flex_1().truncate().text_color(t.dim).child(stateTimes(totals)),
      );
    if (!isClaude(a)) return row;
    return v_flex()
      .child(row)
      .children(
        claudeLines(this.claude[a.address]).map((line) =>
          div().truncate().text_size(11).text_color(t.dim).child(line),
        ),
      );
  }

  /** The Flows section: per project root, the runs, steps and loops of its last status. */
  flowRows(t) {
    return [...this.layer.flows].flatMap(([root, result]) => {
      const lines = flowLines(result);
      return [
        this.muted(t, root),
        ...(lines.length
          ? lines.map((l) =>
              div()
                .truncate()
                .pl(l.sub ? 12 : 0)
                .text_color(l.sub ? t.dim : t.foreground)
                .child(l.text),
            )
          : [this.muted(t, ABSENT)]),
      ];
    });
  }

  titlebar(t) {
    const { terminal, overlay } = props() ?? {};
    const { agents: rows, commands } = live();
    const agent = rows.find((a) => a.address === terminal);
    const command = commands.find((c) => c.address === terminal);
    const name = agent?.name ?? (command ? commandName(command) : terminal);
    const state = agent?.status ?? (command ? commandState(command) : ABSENT);
    return h_flex()
      .size_full()
      .px(12)
      .gap(8)
      .items_center()
      .bg(t.surface)
      .border_b(1)
      .border_color(t.border)
      .text_size(12)
      .child(
        div()
          .flex_1()
          .truncate()
          .font_semibold()
          .text_color(t.foreground)
          .child(windowTitle(name ?? ABSENT, state)),
      )
      .child(
        div()
          .id("close")
          .flex_none()
          .px(8)
          .py(2)
          .rounded(5)
          .text_color(t.muted)
          .cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => closeOverlay(overlay))
          .child(CLOSE),
      );
  }

  /** The block under a window's terminal: the last lines read from it, or the absent value. */
  lines(t) {
    const screen = this.screens[props()?.terminal];
    return v_flex()
      .id("lines")
      .size_full()
      .px(10)
      .py(4)
      .bg(t.surface)
      .border_t(1)
      .border_color(t.border)
      .overflow_y_scrollbar()
      .text_size(11)
      .text_color(t.dim)
      .children(
        screen
          ? screen.split("\n").map((line) => div().child(line))
          : [div().child(ABSENT)],
      );
  }

  render() {
    const t = theme();
    if (props()?.role === "titlebar") return this.titlebar(t);
    if (props()?.role === "lines") return this.lines(t);
    const now = Date.now();
    const { agents: rows, commands } = live();
    // Ticking here, not on a timer: render runs on every change of Herdr's live data, so a state
    // change is seen when it happens, and a hidden window leaves no gap to attribute.
    this.clock = tick(this.clock, rows, now);
    const none = (text) => this.muted(t, text);
    return v_flex()
      .id("root")
      .size_full()
      .px(10)
      .pb(10)
      .bg(t.surface)
      .text_size(12)
      .overflow_y_scrollbar()
      .child(this.heading(t, SECTIONS.agents))
      .children(
        rows.length ? rows.map((a) => this.agentRow(t, a)) : [none(ABSENT)],
      )
      .child(this.heading(t, SECTIONS.commands))
      .children(
        commands.length
          ? commands.map((c) => this.commandRow(t, c, now))
          : [none(ABSENT)],
      )
      .child(this.heading(t, SECTIONS.metrics))
      .children(
        rows.length
          ? rows.map((a) => this.metricRow(t, a, this.clock.totals[a.address]))
          : [none(ABSENT)],
      )
      .when(claudeAgents(rows).length > 0, (el) =>
        el.child(div().text_size(11).text_color(t.dim).child(TRANSCRIPT_LIMIT)),
      )
      .when(this.layer.flows.size > 0, (el) =>
        el.child(this.heading(t, SECTIONS.flows)).children(this.flowRows(t)),
      );
  }
}
