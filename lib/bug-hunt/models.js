// The "brain" for a Bug Hunt agent: the Claude API for haiku/sonnet/opus, or the offline
// ScriptedAgentModel for "scripted" (no key, no cost).
const { ScriptedAgentModel } = require('./scripted-model');
const { resolveModel } = require('../llm/pricing');

function agentClient(kind, model, env = process.env) {
  if (model === 'scripted') return new ScriptedAgentModel(kind);
  resolveModel(model); // throws on an unknown name
  if (!env.ANTHROPIC_API_KEY) {
    throw new Error(`Model "${model}" needs ANTHROPIC_API_KEY. Use --model scripted for an offline run.`);
  }
  const { default: Anthropic } = require('@anthropic-ai/sdk');
  // Default retries (2) cover 429/5xx; a 10-minute timeout per call is the SDK default.
  return new Anthropic();
}

module.exports = { agentClient };
