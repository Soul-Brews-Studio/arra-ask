// The ranking and the answer, on evidence chosen to sit where a changed constant would move it. The golden record holds the
// numbers core printed; these hold the ordering and the evidence rule, which a small change to a weight would not show there.
import { describe, expect, test } from 'bun:test';
import { citationsFrom, rankAskResults, sourcesFrom, synthesize, warningsFrom, type SearchResult } from '../ask-synthesis.ts';
import type { AskSource } from '../ask-llm.ts';

type P = { score: number; concepts: number; entity: number; stale: boolean; file: boolean };
const result = (id: string, p: P): SearchResult => ({
  id, type: 'learning', content: `text of ${id}`, source_file: p.file ? `notes/${id}.md` : '', source: 'fts', score: p.score,
  concepts: Array.from({ length: p.concepts }, (_, i) => `c${i}`), entity_score: p.entity, ...(p.stale ? { superseded_by: 'newer' } : {}),
});
const P = (score: number, concepts: number, entity: number, stale: boolean, file: boolean): P => ({ score, concepts, entity, stale, file });

describe('rankAskResults orders by 0.62 score + 0.26 confidence + 0.12 entity - 0.08 stale', () => {
  // each pair is (above, below) and was chosen so that moving one constant by 0.01 puts the lower one first
  test.each([
    ['the score weight', P(0.5, 0, 0, true, false), P(0.1, 5, 1, false, true)],
    ['the entity weight', P(0.1, 0, 0.5, false, true), P(0.3, 5, 0, true, true)],
    ['the confidence weight', P(0.1, 5, 0, false, false), P(0.1, 0, 1, true, false)],
    ['the stale penalty', P(0.1, 0, 0, false, true), P(0.1, 0, 1, true, true)],
  ])('%s', (_what, above, below) => {
    expect(rankAskResults([result('low', below), result('high', above)]).map((r) => r.id)).toEqual(['high', 'low']);
    expect(rankAskResults([result('high', above), result('low', below)]).map((r) => r.id)).toEqual(['high', 'low']);
  });

  test('the extractive answer cites the top three sources, not the fourth', async () => {
    const four = [1, 2, 3, 4].map((index) => source({ index, id: `s${index}`, excerpt: `Excerpt ${index}.` }));
    expect(await synthesize('q', four)).toMatchObject({ mode: 'extractive', citations: [1, 2, 3], answer: '[1] Excerpt 1.\n[2] Excerpt 2.\n[3] Excerpt 3.' });
  });

  test('equal rank keeps the search order', () => {
    const same = P(0.5, 1, 0, false, true);
    expect(rankAskResults([result('first', same), result('second', same)]).map((r) => r.id)).toEqual(['first', 'second']);
  });
});

const source = (over: Partial<AskSource> = {}): AskSource => ({ index: 1, id: 'a', type: 'learning', title: 'a', sourceFile: 'notes/a.md', score: 0.5, confidence: 0.5, excerpt: 'Alpha.', stale: false, ...over });

describe('the evidence rule: a keyword match is evidence at any score, a weak vector neighbour is not', () => {
  test('keyword with confidence 0.01 answers; no keyword at 0.11 does not; no keyword at 0.12 does', async () => {
    expect((await synthesize('q', [source({ confidence: 0.01, keyword: true })])).noEvidence).toBe(false);
    expect((await synthesize('q', [source({ confidence: 0.11 })])).noEvidence).toBe(true);
    expect((await synthesize('q', [source({ confidence: 0.12 })])).noEvidence).toBe(false);
    expect((await synthesize('q', [])).noEvidence).toBe(true);
  });
});

describe('sources, citations and warnings', () => {
  test('a source takes its title from the file name, an excerpt of 420 characters, and `keyword` from fts or hybrid', () => {
    const [one, two] = sourcesFrom([{ ...result('x', P(0.5, 0, 0, false, true)), source_file: 'a/b/My note.v2.md', content: `${'word '.repeat(200)}` }, { ...result('y', P(0.5, 0, 0, false, true)), source: 'vector' }], 5);
    expect([one.title, one.excerpt.length, one.keyword, two.keyword]).toEqual(['My note.v2', 420, true, false]);
  });

  test('citations keep only indexes that are sources, once each, in the order the model gave', async () => {
    const sources = [source({ index: 1 }), source({ index: 2, id: 'b' })];
    const answered = await synthesize('q', sources, async () => '```json\n{"answer":"B then A [2] [1]","citations":[2,1,2,7],"noEvidence":false}\n```');
    expect([answered.mode, answered.citations]).toEqual(['llm', [2, 1]]);
    expect(citationsFrom(answered.citations, sources).map((c) => c.id)).toEqual(['b', 'a']);
  });

  test('warnings: the search warning first, no_evidence_found, superseded with its reason, low confidence under 0.45, no repeats', () => {
    const stale = source({ index: 1, stale: true, supersededBy: 'n', supersededReason: 'moved', confidence: 0.3 });
    expect(warningsFrom([stale, source({ index: 2, confidence: 0.45 })], ' vector off ', true)).toEqual([
      'vector off', 'no_evidence_found', 'source[1] superseded by n: moved', 'source[1] low confidence',
    ]);
    expect(warningsFrom([], 5, false)).toEqual([]);
  });
});
