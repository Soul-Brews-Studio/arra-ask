// ask: the server side. The loader calls a handler with { source, plugin, args, request, params, query, body, config, host, signal }.
// POST /api/ask answers the bytes core's route answered, and oracle_ask the text core's tool answered (tests/golden/).
// Export every handler by name and no `default`: the loader falls back to `default` when a name is missing.
import { answerOracleAsk, type AskInput, type AskContext } from './ask-answer.ts';
import { reply, unprocessable } from './ask-reply.ts';
import { validationReport } from './ask-report.ts';
import type { PluginHandlerContext } from './plugin-sdk.d.ts';

const hasBody = (ctx: PluginHandlerContext) => ctx.body !== undefined;

/** POST /api/ask */
export async function ask(ctx: PluginHandlerContext): Promise<Response> {
  const report = validationReport(ctx.body, !hasBody(ctx));
  if (report) return unprocessable(ctx.host, ctx.request, report);
  const input = (ctx.body && typeof ctx.body === 'object' && !Array.isArray(ctx.body) ? ctx.body : {}) as AskInput;
  const result = await answerOracleAsk(ctx as AskContext, input);
  return reply(ctx.host, result.body, result.status);
}

/** MCP tool oracle_ask: the arguments arrive in `body` (the server has already taken `tenant` out of them). */
export async function askTool(ctx: PluginHandlerContext) {
  const result = await answerOracleAsk(ctx as AskContext, (ctx.body ?? {}) as AskInput);
  return {
    content: [{ type: 'text', text: JSON.stringify(result.body, null, 2) }],
    ...(result.status >= 400 ? { isError: true } : {}),
  };
}
