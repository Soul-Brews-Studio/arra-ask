# arra-ask

Ask the oracle a question and get a cited answer: `POST /api/ask`, the `oracle_ask` MCP tool and the Ask page of the Studio. It searches the vault (the same hybrid search as `/api/search`), ranks the evidence, and answers with `[1]`-style citations to the sources it used, warns when a source is superseded or weak, and says "no evidence" instead of guessing.

## Install

```
maw plugin install Soul-Brews-Studio/arra-ask
maw ask --help
```

Update: `maw plugin update ask`

Needs an arra with `host.documents.retrieve` and `host.llm` (SDK 0.2.2 with the ask card, arra-oracle-v3 #3136). On an older arra the plugin shows as `degraded` and names the missing member.

## Quick start

```
curl -s -X POST "$ARRA/api/v1/ask" -H 'content-type: application/json' \
  -d '{"question":"what did we decide about the plugin split?","llm":false}'
```

| surface | what it is |
|---|---|
| `POST /api/ask` | body `{ question \| q, type?, limit? (1-20, default 8), project?, cwd?, model?, asOf?, llm? }`; answers `{ query, answer, citations, citationIndexes, warnings, noEvidence, mode, generatedAt, search, sources }` (+ `asOf`, `asOfSupportedEndpoints` when `asOf` is set) |
| `oracle_ask` (MCP, group `search`) | the same arguments; the answer is that JSON as text, `isError` on a 400 |
| the Ask page, `/ask` | menu `search / Ask`; a question box, an optional "as of" time, the answer with citation links and the source cards |

Without an LLM the answer is extractive: the top three excerpts, each with its `[n]`. `llm: false` forces that.

## Configuration

The plugin has no settings of its own: the model is the server's, reached through `host.llm`.

| environment (on the arra server) | meaning |
|---|---|
| `ORACLE_ASK_LLM` (`1`, `true` or `yes`) | let an LLM write the answer |
| `ORACLE_ASK_LLM_URL` | the endpoint the question and the sources are POSTed to as JSON; it answers `{ "answer", "citations": [1], "noEvidence": false }` (text or a fenced block is fine) |

An LLM that fails, times out or answers something that is not that JSON gives the extractive answer, never an error.

## Notes

- The plugin owns no table and writes nothing. Evidence comes from `ctx.host.documents.retrieve`, which is core's own search (tenant rules, as-of filter, entity re-rank, supersede flags); the plugin ranks, cites and writes the answer, asking the model through `ctx.host.llm` (the handler's abort signal ends the request when the 60 s timeout passes).
- `POST /api/ask` and `oracle_ask` carry a 60 s timeout (`timeoutMs`); arra's own request cap is 30 s (`ARRA_REQUEST_TIMEOUT_MS`), so a model slower than that needs it raised.
- A plugin route is not wrapped by core's response middleware, so the plugin builds the same bytes: `{ success, data, ...fields }`, the `x-oracle-tenant` header, and Elysia's 422 report for a body of the wrong type (`tests/golden/` holds core's answers). Three differences remain, all in the host: a 422 also carries `cache-control` and `referrer-policy`, a body that is not JSON answers the text `Bad Request`, and a 405 says `application/json;charset=utf-8`.
- The saved Studio tab `ask:/ask` and the saved on/off of the feature live under the plugin name `ask`; keep it.
- Over MCP the tool runs in the caller's tenant (the server strips the `tenant` argument and runs the tool inside it).
- The tool is not served over Streamable HTTP by the plugin runtime; `arra` still routes `oracle_ask` to `POST /api/ask` for a remote MCP client (`src/tools/mcp-rest-map.ts`).

## Development

```
git clone https://github.com/Soul-Brews-Studio/arra-oracle-v3 ../arra-oracle-v3 && (cd ../arra-oracle-v3 && bun install)
just check test
just build-page      # after a change to page/
```

`just test` runs `bun test --isolate tests/`: the loader contract, the handlers with a stand-in host and a stub model, and the replay of `tests/golden/` through a real arra app. No test reaches a real LLM. `tests/golden/` was recorded from core's own ask (`just golden`, from an arra that still has it).

Versioning: CalVer `yy.m.d-alpha.HMM`, `just calver` to bump.
