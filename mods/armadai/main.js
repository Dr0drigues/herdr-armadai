// Views of the mod: Fleet, Cannons, Hold, Chart, and the title bar of the live-screen window.
// The same View renders both: a window's title bar and lines block get props { role, terminal }.

import { h_flex, v_flex } from "gpui-base";
import { div, image, View } from "gpui-kit";
import {
  claudeAgents,
  isClaude,
  pruneClaude,
  readTargets,
  snapshot,
} from "./agents.js";
import { chartFrames } from "./armadai-chart.js";
import {
  agentBadge,
  commandJob,
  layerCycle,
  stateFolder,
} from "./armadai-flows.js";
import { flowLines } from "./armadai-lines.js";
import { MOD_NAME } from "./armadai-name.js";
import {
  ANIM,
  asset,
  DRIFT_MAX_PX,
  fuseFrames,
  ICONS,
  shipFrames,
  shipMotion,
  trailWidth,
} from "./frames.js";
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
  settings,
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
  NEEDS_YOU,
  SECTIONS,
  stateTimes,
  stateWord,
  TRANSCRIPT_LIMIT,
  windowTitle,
} from "./labels.js";
import { commandDuration, createStateClock, tick } from "./metrics.js";
import { metricsFor, sessionFile } from "./sessions.js";

const REFRESH_MS = 3000;
// Each pass tails 4 MiB per Claude Code agent: slower than the 3 s lists, and totals need no more.
const CLAUDE_MS = 10000;
// A watch event this soon after a layer cycle ended is taken for that cycle's own write (or is read by
// the next 3 s cycle anyway): it does not start another cycle, so a folder the cycle changes cannot keep it running.
const WATCH_QUIET_MS = 1000;
const SCREEN_LINES = "40";
// shortcut: at most 8 commands are read per cycle, raise it if someone runs more at once.
const MAX_READS = 8;
const LINES_PX = 120;
// Sizes in px. A ship is 3:2 like its viewBox (48x32) and the other images 1:1 (32x32): any other
// ratio would be shrunk with empty bands. The ship box keeps BOB_PX more than the image so that the
// pitch is not clipped and pushes no neighbour.
const SHIP_W = 36;
const SHIP_H = 24;
const BOB_PX = 2;
const CHART_PX = 20;
const WAVES_BOX_PX = 20;
const CANNON_PX = 24;
const SPARK_PX = 12;
const ICON_PX = 14;
const WAVES_PX = 24;
// Every ship sits at the right edge of this lane, so the ships line up whatever the waves do.
const LANE_PX = DRIFT_MAX_PX + SHIP_W;

/** A full-color image of the mod, at the size of its viewBox ratio. */
const picture = (file, w, h) =>
  image(`mods/${MOD_NAME}/${file}`).w(w).h(h).flex_none();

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
    this.layerEnd = 0;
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
          this.layerEnd = Date.now();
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
      if (Date.now() - this.layerEnd >= WATCH_QUIET_MS) this.refreshLayer(cx);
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

  /** The Chart heading, with the chart before it. */
  chartHeading(t, dark) {
    return h_flex()
      .gap(6)
      .items_center()
      .child(picture(chartFrames(dark).chart, CHART_PX, CHART_PX))
      .child(this.heading(t, SECTIONS.flows));
  }

  muted(t, text) {
    return div().truncate().text_color(t.dim).child(text);
  }

  /** The ship of an agent in a fixed-size relative box; both images and the pitch live inside it. */
  shipBox(status, dark) {
    const box = div()
      .relative()
      .flex_none()
      .w(SHIP_W)
      .h(SHIP_H + BOB_PX);
    const frames = shipFrames(status, dark);
    if (frames === null) return box;
    const motion = shipMotion(status);
    return box.child(
      div()
        .absolute()
        .top(0)
        .left(0)
        .w(SHIP_W)
        .h(SHIP_H)
        .when(motion.includes("bob"), (el) =>
          el.loop("top", { from: 0, to: BOB_PX, period: ANIM.bob }),
        )
        .child(picture(frames[0], SHIP_W, SHIP_H).absolute().top(0).left(0))
        .when(motion.includes("fade"), (el) =>
          el.child(
            picture(frames[1], SHIP_W, SHIP_H)
              .absolute()
              .top(0)
              .left(0)
              .loop("opacity", { from: 0, to: 1, period: ANIM.fade }),
          ),
        ),
    );
  }

  /** Waves to the left of a working ship, at least TRAIL_MIN_PX wide, then as wide as the drift; the waves slide inside a clip. */
  trail(inStateMs, dark) {
    return div()
      .relative()
      .flex_none()
      .overflow_hidden()
      .w(trailWidth(inStateMs))
      .h(WAVES_BOX_PX)
      .child(
        picture(asset(ICONS.waves, dark), WAVES_PX, WAVES_PX)
          .absolute()
          .top(-2)
          .left(0)
          .loop("left", { from: -4, to: 0, period: ANIM.waves }),
      );
  }

  /** The waves (working only) and the ship of a row, in a lane of fixed width with the ship at its right edge. */
  lane(a, dark) {
    return h_flex()
      .flex_none()
      .justify_end()
      .items_center()
      .w(LANE_PX)
      .when(shipMotion(a.status).includes("waves"), (el) =>
        el.child(this.trail(a.inStateMs, dark)),
      )
      .child(this.shipBox(a.status, dark));
  }

  agentRow(t, a, dark) {
    const flowStep = agentBadge(a, this.layer.byAgent);
    return v_flex()
      .id(`agent-${a.address}`)
      .py(2)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(() => this.open(a.address))
      .child(
        h_flex()
          .gap(8)
          .items_center()
          .child(this.lane(a, dark))
          .child(
            div().flex_1().truncate().text_color(t.foreground).child(a.name),
          )
          .when(flowStep !== null, (el) =>
            el.child(div().flex_none().text_color(t.dim).child(flowStep)),
          )
          .child(
            div()
              .flex_none()
              .text_color(t[a.status] ?? t.dim)
              .child(stateWord(a.status)),
          )
          .child(
            div()
              .flex_none()
              .text_color(t.dim)
              .child(formatDuration(a.inStateMs)),
          )
          .child(
            div()
              .flex_none()
              .text_color(t.dim)
              .child(a.programName ?? ABSENT),
          ),
      )
      .when(a.status === "blocked", (el) =>
        el.child(
          div()
            .pl(LANE_PX + 8)
            .text_color(t.blocked)
            .child(NEEDS_YOU),
        ),
      );
  }

  /** The cannon of a command in a fixed-size relative box, with its spark while the command runs. */
  cannonBox(running, dark) {
    const { cannon, spark } = fuseFrames(running, dark);
    return div()
      .relative()
      .flex_none()
      .w(CANNON_PX)
      .h(CANNON_PX)
      .child(picture(cannon, CANNON_PX, CANNON_PX).absolute().top(0).left(0))
      .when(spark !== null, (el) =>
        el.child(
          picture(spark, SPARK_PX, SPARK_PX)
            .absolute()
            .top(1)
            .left(CANNON_PX - SPARK_PX)
            .loop("opacity", { from: 0, to: 1, period: ANIM.spark }),
        ),
      );
  }

  commandRow(t, c, now, dark) {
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
          .items_center()
          .child(this.cannonBox(c.running, dark))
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

  metricRow(t, a, totals, dark) {
    const row = h_flex()
      .gap(8)
      .py(2)
      .child(div().flex_none().text_color(t.foreground).child(a.name))
      .child(
        div().flex_1().truncate().text_color(t.dim).child(stateTimes(totals)),
      );
    if (!isClaude(a)) return row;
    const recognised = this.claude[a.address]?.recognised === true;
    return v_flex()
      .child(row)
      .children(
        claudeLines(this.claude[a.address]).map((line, i) => {
          const text = div().truncate().text_size(11).text_color(t.dim);
          if (i > 0 || !recognised) return text.child(line);
          // The ring of the context and the loot sit before the first line, which names both.
          return h_flex()
            .gap(4)
            .items_center()
            .child(picture(asset(ICONS.gauge, dark), ICON_PX, ICON_PX))
            .child(picture(asset(ICONS.chest, dark), ICON_PX, ICON_PX))
            .child(text.flex_1().child(line));
        }),
      );
  }

  /** The Chart section: per project root, the runs, steps and loops of its last status; a ✕ marks the current step. */
  flowRows(t, dark) {
    const { mark } = chartFrames(dark);
    return [...this.layer.flows].flatMap(([root, result]) => {
      const lines = flowLines(result);
      return [
        this.muted(t, root),
        ...(lines.length
          ? lines.map((l) => {
              // `●` is the sign of the running step (contract/flow-status.example.json): the mark takes its place.
              const current = l.sub && l.text.startsWith("● ");
              const text = div()
                .truncate()
                .text_color(l.sub ? t.dim : t.foreground)
                .child(current ? l.text.slice(2) : l.text);
              if (!current) return text.pl(l.sub ? 12 : 0);
              return h_flex()
                .gap(4)
                .items_center()
                .pl(12)
                .child(picture(mark, ICON_PX, ICON_PX))
                .child(text.flex_1());
            })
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
    const state = agent
      ? stateWord(agent.status)
      : command
        ? commandState(command)
        : ABSENT;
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
    const dark = settings()?.dark === true;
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
        rows.length
          ? rows.map((a) => this.agentRow(t, a, dark))
          : [none(ABSENT)],
      )
      .child(this.heading(t, SECTIONS.commands))
      .children(
        commands.length
          ? commands.map((c) => this.commandRow(t, c, now, dark))
          : [none(ABSENT)],
      )
      .child(this.heading(t, SECTIONS.metrics))
      .children(
        rows.length
          ? rows.map((a) =>
              this.metricRow(t, a, this.clock.totals[a.address], dark),
            )
          : [none(ABSENT)],
      )
      .when(claudeAgents(rows).length > 0, (el) =>
        el.child(div().text_size(11).text_color(t.dim).child(TRANSCRIPT_LIMIT)),
      )
      .when(this.layer.flows.size > 0, (el) =>
        el.child(this.chartHeading(t, dark)).children(this.flowRows(t, dark)),
      );
  }
}
