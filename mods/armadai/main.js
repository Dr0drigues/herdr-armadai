// Views of the mod: Agents, Long commands, Metrics, and the title bar of the live-screen window.
// The same View renders both: a window's title bar gets props { role: "titlebar", terminal }.

import { h_flex, v_flex } from "gpui-base";
import { div, View } from "gpui-kit";
import { snapshot } from "./agents.js";
import {
  agents,
  checking,
  closeOverlay,
  hc,
  openOverlay,
  panes,
  props,
  terminals,
  theme,
  window,
} from "./host.js";
import {
  ABSENT,
  CLOSE,
  commandName,
  commandState,
  formatDuration,
  SECTIONS,
  stateTimes,
  windowTitle,
} from "./labels.js";
import { commandDuration, createStateClock, tick } from "./metrics.js";

const REFRESH_MS = 3000;
const SCREEN_LINES = "40";
// shortcut: at most 8 commands are read per cycle, raise it if someone runs more at once.
const MAX_READS = 8;

/** The mod's own name: never written in the code, so a trial copy opens itself and not the real mod. */
function modName() {
  return props()?.mod ?? "armadai";
}

function live() {
  return snapshot({
    agents: agents(),
    terminals: terminals(),
    panes: panes(),
    now: Date.now(),
  });
}

export default class ArmadaiView extends View {
  init(p, cx) {
    this.screens = {};
    this.firstSeen = new Map();
    this.firstFinished = new Map();
    this.clock = createStateClock();
    if (p?.role === "titlebar" || checking()) return;
    cx.timer.every(REFRESH_MS, (cx) => this.refresh(cx));
  }

  /** Reads the last lines of each running command; skipped while hidden or during a check. */
  refresh(cx) {
    if (checking()) return;
    if (window()?.visible === false) return;
    const running = live()
      .commands.filter((c) => c.running)
      .slice(0, MAX_READS);
    cx.spawn(async (cx) => {
      for (const c of running) {
        try {
          const r = await hc(["read", c.address, "--lines", SCREEN_LINES]);
          this.screens[c.address] = r.stdout;
        } catch {
          // a terminal that went away or a read that cannot start: keep the last screen
        }
      }
      cx.notify();
    });
  }

  /** Opens a terminal's live screen: a window with a title bar and the terminal itself. */
  open(address) {
    if (checking()) return;
    const name = modName();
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
              props: { mod: name, role: "titlebar", terminal: address },
            },
          },
          { type: "block", content: { terminal: address } },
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
    return h_flex()
      .id(`agent-${a.address}`)
      .gap(8)
      .py(2)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(() => this.open(a.address))
      .child(div().flex_1().truncate().text_color(t.foreground).child(a.name))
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
              .child(commandName(c)),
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
    return h_flex()
      .gap(8)
      .py(2)
      .child(div().flex_none().text_color(t.foreground).child(a.name))
      .child(
        div().flex_1().truncate().text_color(t.dim).child(stateTimes(totals)),
      );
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

  render() {
    const t = theme();
    if (props()?.role === "titlebar") return this.titlebar(t);
    const now = Date.now();
    const { agents: rows, commands } = live();
    // Ticking here, not on a timer: render runs on every change of Herdr's live data, so a state
    // change is seen when it happens, and a hidden window leaves no gap to attribute.
    this.clock = tick(this.clock, rows, now);
    const none = (text) => this.muted(t, text);
    return v_flex()
      .id("armadai-root")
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
      );
  }
}
