// Pure: the lines the Flows section shows, from the result of `flowStatus`. It reads the keys of the
// projected document, which `projectFlowStatus` has already cut down to the contract's keys.

/**
 * One line per flow instance, then one per step and per loop; a failure gives no line (the caller shows the absent value).
 * @param {object} result `{schema, session, runs}`, `{unknownSchema}` or `{error}`
 * @returns {{text: string, sub: boolean}[]}
 */
export function flowLines(result) {
  if ("unknownSchema" in result)
    return [
      {
        text: `armadai flow status: unknown schema ${result.unknownSchema}`,
        sub: false,
      },
    ];
  if ("error" in result) return [];
  const out = [];
  for (const item of result.runs) {
    const lot = item.lot === null ? "" : ` #${item.lot}`;
    out.push({ text: `${item.flow}${lot}: ${item.status}`, sub: false });
    for (const s of item.steps) {
      const state = s.state === null ? "" : ` ${s.state}`;
      out.push({ text: `${s.sign} ${s.step} (${s.agent})${state}`, sub: true });
    }
    for (const l of item.loops)
      out.push({ text: `${l.from} -> ${l.to} x${l.times}`, sub: true });
  }
  return out;
}
