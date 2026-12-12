// @ts-check
// Claude Code's flags for the Oracle's turns (moved out of oracle.js, #602).
// readOnlyArgs(server): isolated, the Oracle's MCP server only, no built-in tool (a chat or a wake-up turn).
// #602 bareArgs(): no tool at all, no MCP server either: the Oracle beside a question (oracle-question.js),
// whose turn only reads the screen, the facts, the options and the answers its prompt carries.

const MCP_NAME = 'orchestrator';

/** The isolated flags of the Claude provider (no MCP, no tool list yet). */
function isolatedArgs() {
  const { providerArgs } = require('../../engine/capabilities');
  const Providers = require('@craftorio/shared/providers');
  return providerArgs(Providers.byId('claude')?.type, { caps: null, isolated: true }).args;
}

/**
 * Claude Code's flags for the Oracle: isolated, its MCP server only, no built-in tool (no file writes, no commands).
 * @param {{ command: string, args: string[], env: Record<string, string> }} server
 */
function readOnlyArgs(server) {
  return [
    ...isolatedArgs(),
    '--mcp-config', JSON.stringify({ mcpServers: { [MCP_NAME]: server } }),
    '--tools', '',
    '--allowedTools', `mcp__${MCP_NAME}`,
  ];
}

/** #602: Claude Code's flags for a turn with no tool at all (no MCP server, no built-in tool). */
function bareArgs() {
  return [...isolatedArgs(), '--tools', ''];
}

/** #714: share the gate output budget across the maximum number of tool turns. */
function gateTokenArgs(args, maxTokens) {
  const turns = Math.min(maxTokens, 5);
  const env = { CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(Math.floor(maxTokens / turns)) };
  const flags = [...args];
  const settingsAt = flags.indexOf('--settings') + 1;
  if (settingsAt) {
    const settings = JSON.parse(flags[settingsAt]);
    flags[settingsAt] = JSON.stringify({ ...settings, env: { ...settings.env, ...env } });
  } else {
    flags.push('--settings', JSON.stringify({ env }));
  }
  return [...flags, '--max-turns', String(turns)];
}

module.exports = {
  bareArgs,
  gateTokenArgs,
  MCP_NAME,
  readOnlyArgs,
};
