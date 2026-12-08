// The bundle's entry: the Studio renders `Page` in its own tree with { host, options, params }. The request is host.fetchJson,
// which unwraps core's { success, data } envelope and throws the server's `error` text on a 4xx, as postAsk did.
import { AskPage } from './AskPage';
import { normalizeAskResponse, type AskRequest, type AskResponse } from './askModel';

type Host = { fetchJson<T = unknown>(path: string, init?: RequestInit): Promise<T> };

export const postAsk = (host: Host) => async (request: AskRequest): Promise<AskResponse> => normalizeAskResponse(await host.fetchJson('/api/v1/ask', {
  method: 'POST',
  body: JSON.stringify({ question: request.question, limit: request.limit ?? 8, ...(request.asOf ? { asOf: request.asOf } : {}) }),
}));

function Page({ host }: { host: Host }) {
  return <AskPage client={postAsk(host)} />;
}

export default { name: 'ask', Page };
