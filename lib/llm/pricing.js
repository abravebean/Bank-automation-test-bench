// Claude models used by Ledgerline (Ask Ledger and the Bug Hunt agents), and what they cost.
// Prices are USD per million tokens, first-party Claude API, as published 2026-11.
// Every cost figure the benchmark reports is computed from API-reported token usage with
// this table, so updating a price here re-prices everything consistently.

const MODELS = Object.freeze({
  haiku: { id: 'claude-haiku-5-5', inputPerMTok: 0.1, outputPerMTok: 0.5 },
  sonnet: { id: 'claude-sonnet-5-5', inputPerMTok: 2, outputPerMTok: 10 },
  opus: { id: 'claude-opus-5-5', inputPerMTok: 4, outputPerMTok: 20 },
  // Deterministic offline stand-in (lib/ask-ledger/mock-model.js): no API calls, no cost.
  mock: { id: 'mock', inputPerMTok: 0, outputPerMTok: 0 },
});

/** "haiku" | "sonnet" | "opus" | "mock" | a full model id -> the MODELS entry. Throws if unknown. */
function resolveModel(nameOrId) {
  const key = String(nameOrId ?? '').trim().toLowerCase();
  const found = MODELS[key] ?? Object.values(MODELS).find((m) => m.id === key);
  if (!found) throw new Error(`Unknown model "${nameOrId}". Use one of: ${Object.keys(MODELS).join(', ')}.`);
  return found;
}

/**
 * USD cost of one response's usage. Cache reads bill at 10% of input and cache writes at
 * 125% (5-minute TTL); both count toward input.
 */
function costOf(model, usage = {}) {
  const m = resolveModel(model);
  const input = usage.input_tokens ?? 0;
  const cacheWrite = usage.cache_creation_input_tokens ?? 0;
  const cacheRead = usage.cache_read_input_tokens ?? 0;
  const output = usage.output_tokens ?? 0;
  return ((input + cacheWrite * 1.25 + cacheRead * 0.1) * m.inputPerMTok + output * m.outputPerMTok) / 1_000_000;
}

module.exports = { MODELS, resolveModel, costOf };
