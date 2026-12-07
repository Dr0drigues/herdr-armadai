// Pure: Claude Code token metrics from the tail of a transcript. The format is not documented by
// Anthropic: every key is optional, and a key that is absent or of another type gives null.

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v) => (typeof v === "string" ? v : null);
const isObject = (v) =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * @param {string} text the last bytes of a transcript (JSON lines); the first line may be partial
 * @returns {{model: string|null, input: number|null, output: number|null, cacheRead: number|null,
 *   cacheCreate: number|null, context: number|null, costUSD: number|null, version: string|null,
 *   recognised: boolean}}
 */
export function readTail(text) {
  let usage = null;
  let model = null;
  let version = null;
  let costUSD = null;
  for (const raw of text.split("\n")) {
    let line;
    try {
      line = JSON.parse(raw);
    } catch {
      continue; // the partial first line, or any line that is not JSON
    }
    if (!isObject(line)) continue;
    version = str(line.version) ?? version;
    if (line.type === "cost-state") costUSD = num(line.totalCostUSD);
    if (line.type === "assistant" && isObject(line.message?.usage)) {
      usage = line.message.usage;
      model = str(line.message.model);
    }
  }
  const input = num(usage?.input_tokens);
  const cacheRead = num(usage?.cache_read_input_tokens);
  const cacheCreate = num(usage?.cache_creation_input_tokens);
  const parts = [input, cacheRead, cacheCreate];
  return {
    model,
    input,
    output: num(usage?.output_tokens),
    cacheRead,
    cacheCreate,
    context: parts.includes(null) ? null : parts.reduce((a, b) => a + b, 0),
    costUSD,
    version,
    recognised: usage !== null,
  };
}
