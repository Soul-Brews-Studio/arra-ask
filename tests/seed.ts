// The documents the golden record and its replay search: two spaces ("default" and "ask-golden"), a superseded pair with a
// valid time, entity links, an acronym pair, a long text and a Thai one. Raw SQL on the columns core's migrations make.
import type { Database } from 'bun:sqlite';

export const T0 = Date.parse('2026-01-01T00:00:00.000Z');
type Doc = { id: string; type?: string; file: string; text: string; project?: string; valid?: number; by?: string; entities?: string[]; concepts?: string[] };

const LONG = `${'Orbit planning notes keep the launch window open. '.repeat(14)}goldenlong tail`;
export const DOCS: Doc[] = [
  { id: 'g-old', file: 'notes/phoenix-old.md', text: 'Superseded goldenphoenix evidence says Phoenix runs on bun 1.', valid: Date.parse('2024-01-01T00:00:00.000Z'), by: 'g-new' },
  { id: 'g-new', file: 'notes/phoenix-new.md', text: 'Current goldenphoenix evidence says Phoenix runs on bun 1.3.', valid: Date.parse('2025-01-01T00:00:00.000Z'), concepts: ['phoenix', 'runtime'] },
  { id: 'g-orbit-a', file: 'notes/orbit-plain.md', text: 'goldenorbit plain evidence for Orbit.', project: 'alpha' },
  { id: 'g-orbit-b', file: 'notes/orbit-boosted.md', text: 'goldenorbit boosted evidence for Orbit.', project: 'alpha', entities: ['Orbit'] },
  { id: 'g-api-a', file: 'notes/api-plain.md', text: 'goldenapi plain acronym evidence.' },
  { id: 'g-api-b', file: 'notes/api-linked.md', text: 'goldenapi full-name acronym evidence.', entities: ['Application Programming Interface'] },
  { id: 'g-long', type: 'principle', file: 'ψ/memory/resonance/long.md', text: LONG, project: 'beta', concepts: ['launch', 'orbit', 'planning', 'window'] },
  { id: 'g-thai', type: 'retro', file: 'ψ/memory/retrospectives/thai.md', text: 'goldenthai บันทึกการเรียนรู้เรื่องการเปิดตัวระบบ oracle', concepts: ['thai'] },
];

const key = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');

export function seed(sqlite: Database, tenantId: string): void {
  sqlite.prepare('INSERT OR IGNORE INTO tenants (id, name, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(tenantId, tenantId, 'active', T0, T0);
  const at = tenantId === 'default' ? T0 : T0 + 1;
  for (const d of DOCS) {
    const id = tenantId === 'default' ? d.id : `${tenantId}:${d.id}`;
    sqlite.prepare(`INSERT INTO oracle_documents (id, tenant_id, type, source_file, concepts, created_at, updated_at, indexed_at, valid_time,
      superseded_by, superseded_at, superseded_reason, project, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      id, tenantId, d.type ?? 'learning', d.file, JSON.stringify(d.concepts ?? ['golden']), at, at, at, d.valid ?? null,
      d.by ? (tenantId === 'default' ? d.by : `${tenantId}:${d.by}`) : null, d.by ? at + 5 : null, d.by ? 'replaced by current evidence' : null, d.project ?? null, 'golden-seed');
    sqlite.prepare('INSERT INTO oracle_fts (id, content, concepts) VALUES (?, ?, ?)').run(id, d.text, (d.concepts ?? ['golden']).join(' '));
    for (const entity of d.entities ?? []) {
      sqlite.prepare(`INSERT INTO oracle_entity_links (id, tenant_id, document_id, entity, entity_key, weight, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)`)
        .run(`${tenantId}:${id}:${key(entity)}`, tenantId, id, entity, key(entity), 1, at, at);
    }
  }
}
