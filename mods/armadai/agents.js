// Pure: turns Herdr's live lists into rows. No effect, no clock (`now` is passed in).

/** A pane's live folder, by pane id. */
function cwdByPane(panes) {
  return new Map((panes ?? []).map((p) => [p.pane, p.cwd ?? null]));
}

/**
 * The row's name, as Herdr's own sidebar shows it: the pane name, else the tab name (prefixed by its space name). `title` is the
 * terminal's own title, which is its id for a plain terminal (measured in the M4.4 trial), so it only
 * comes after the tab name; a tab named after its program (`Claude Code`) tells nothing, the title then does.
 */
function rowName(a) {
  const tab = a.tab_name && a.tab_name !== a.program?.name ? a.tab_name : null;
  const title = a.title && a.title !== a.address ? a.title : null;
  if (a.pane_name) return a.pane_name;
  if (tab) return spaced(a, tab);
  return title || (a.tab_name ? spaced(a, a.tab_name) : a.address);
}

/** A name that comes from the tab reads `<space> / <tab>`: a tab alone ("1") tells nothing. */
function spaced(a, tabName) {
  return a.space_name ? `${a.space_name} / ${tabName}` : tabName;
}

/**
 * @param {{agents: object[], terminals: object[], panes: object[], now: number}} input
 * @returns {{agents: object[], commands: object[]}}
 */
export function snapshot({ agents, terminals, panes, now }) {
  const cwds = cwdByPane(panes);
  const agentSet = new Set(agents.map((a) => a.address));
  const labelsOf = new Map(terminals.map((t) => [t.address, t.labels ?? {}]));
  const rows = agents.map((a) => ({
    address: a.address,
    name: rowName(a),
    status: a.status,
    since: a.since ?? null,
    inStateMs: a.since == null ? null : now - a.since,
    programName: a.program?.name ?? null,
    programKey: a.program?.key ?? null,
    cwd: cwds.get(a.pane) ?? null,
    labels: labelsOf.get(a.address) ?? {},
  }));
  // A command is a terminal with a parent that agents() does not list (measured with herdr-app 0.1.20).
  const commands = terminals
    .filter((t) => t.parent && !agentSet.has(t.address))
    .map((t) => ({
      address: t.address,
      parent: t.parent,
      argv: t.argv ?? null,
      state: t.state,
      startedMs: t.created_ms ?? null,
      endedMs: t.finished_ms ?? null,
      exitCode: t.exit_code ?? null,
      running: t.state === "live",
      labels: t.labels ?? {},
    }));
  return { agents: rows, commands };
}

/**
 * Terminals whose last lines are read in one cycle. The list view reads the running commands
 * (at most `max`); a window's lines block reads only its own terminal, agent or command.
 */
export function readTargets({ role, terminal, commands, max }) {
  if (role === "lines") return terminal ? [terminal] : [];
  return commands
    .filter((c) => c.running)
    .slice(0, max)
    .map((c) => c.address);
}

/** The agents on Claude Code: the Herdr program key is "claude". */
export function isClaude(row) {
  return row.programKey === "claude";
}

export function claudeAgents(rows) {
  return rows.filter(isClaude);
}

/** The results kept for the addresses that are still Claude Code agents; the others are dropped. */
export function pruneClaude(results, rows) {
  const keep = new Set(claudeAgents(rows).map((a) => a.address));
  return Object.fromEntries(
    Object.entries(results).filter(([a]) => keep.has(a)),
  );
}
