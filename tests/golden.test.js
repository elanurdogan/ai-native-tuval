import { describe, it, expect } from 'vitest';
import { validateWidget } from '../src/schema.js';
import { localInterpret } from '../src/localParser.js';
import { golden, NOW, checkCase, checkContextual } from './goldenCheck.js';

describe('golden.json — beklenen kutu tanımları şemaya uyar', () => {
  it('tam olarak 10 niyet var', () => expect(golden.cases).toHaveLength(10));
  for (const c of golden.cases) {
    it(`${c.id} beklenen tanım geçerli (${c.expected.type})`, () => {
      const v = validateWidget(c.expected);
      expect(v.ok, JSON.stringify(v.errors)).toBe(true);
      expect(checkCase(c, { action: 'create', widget: c.expected })).toEqual([]);
    });
  }
});

describe('golden.json — Yerel mod (deterministik taban çizgisi)', () => {
  for (const c of golden.cases) {
    it(`${c.id} "${c.intent}" → ${c.expected.type}`, () => {
      const r = localInterpret(c.intent, [], NOW);
      expect(checkCase(c, r)).toEqual([]);
    });
  }
  for (const c of golden.contextual) {
    it(`${c.id} bağlamlı: "${c.intent}" → ${c.expected.action}`, () => {
      const r = localInterpret(c.intent, c.canvas, NOW);
      expect(checkContextual(c, r)).toEqual([]);
    });
  }
  it('aynı girdi her seferinde aynı çıktıyı verir (determinizm)', () => {
    for (const c of golden.cases) {
      expect(localInterpret(c.intent, [], NOW)).toEqual(localInterpret(c.intent, [], NOW));
    }
  });
});
