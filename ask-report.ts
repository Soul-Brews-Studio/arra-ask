// The 422 report of a body that breaks the schema. Core's route had an Elysia schema (arra-oracle-v3 src/routes/ask/model.ts,
// AskBody); a plugin route has none, so this file answers the way Elysia's TypeBox validator did, byte for byte
// (tests/golden/routes.json has core's answers): the same report, the same key order, `found` cleaned to the schema's
// properties in schema order, one entry in `errors` for every field that does not fit.

type Kind = 'string' | 'number' | 'boolean';
/** AskBody's fields, in schema order; every one is optional. */
const FIELDS: [string, Kind][] = [
  ['q', 'string'], ['question', 'string'], ['type', 'string'], ['limit', 'number'], ['project', 'string'],
  ['cwd', 'string'], ['model', 'string'], ['asOf', 'string'], ['llm', 'boolean'],
];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** TypeBox writes the value with a template string: `[object Object]` for an object, `1,2` for an array. */
const shown = (v: unknown) => `${v}`;
const fits = (value: unknown, kind: Kind) => typeof value === kind && (kind !== 'number' || Number.isFinite(value));

/** One TypeBox value error. Key order is TypeBox's, which differs by type: a string has its long summary last. */
function problem(name: string, kind: Kind, value: unknown): Record<string, unknown> {
  const base = { schema: { type: kind }, path: `/${name}`, value };
  if (kind === 'string') return { type: 54, ...base, message: 'Expected string', errors: [], summary: `Expected property '${name}' to be string but found: ${shown(value)}` };
  return { summary: `Expected ${kind}`, type: kind === 'number' ? 41 : 14, ...base, message: `Expected ${kind}`, errors: [] };
}

const objectSchema = () => ({
  type: 'object', properties: Object.fromEntries(FIELDS.map(([name, kind]) => [name, { type: kind }])), additionalProperties: false,
});

/** `undefined` when the body fits (or is not an object core let through: a string, a number, true or an array is read as `{}`);
 *  else the report Elysia put in the 422 (`details.message`, as an object). `missing` = the request had no body at all. */
export function validationReport(body: unknown, missing: boolean): Record<string, unknown> | undefined {
  if (body === null || missing) {
    const value = body === null ? { value: null } : {};
    const error = { summary: 'Expected object', type: 46, schema: objectSchema(), path: '', ...value, message: 'Expected object', errors: [] };
    return { type: 'validation', on: 'body', property: 'root', message: 'Expected object', summary: 'Expected object', expected: {}, ...(body === null ? { found: null } : {}), errors: [error] };
  }
  if (!isObject(body)) return undefined;
  const errors = FIELDS.filter(([name, kind]) => body[name] !== undefined && !fits(body[name], kind)).map(([name, kind]) => problem(name, kind, body[name]));
  if (!errors.length) return undefined;
  const found = Object.fromEntries(FIELDS.filter(([name]) => body[name] !== undefined).map(([name]) => [name, body[name]]));
  return { type: 'validation', on: 'body', property: String(errors[0].path), message: errors[0].message, summary: errors[0].summary, expected: {}, found, errors };
}
