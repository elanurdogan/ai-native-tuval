import { describe, it, expect } from 'vitest';
import { validateWidget, validateEnvelope } from '../src/schema.js';

describe('validateWidget', () => {
  it('bilinmeyen türü reddeder', () => {
    expect(validateWidget({ type: 'iframe', title: 'x' }).ok).toBe(false);
  });
  it('nesne olmayanı reddeder', () => {
    for (const x of [null, 'note', 42, []]) expect(validateWidget(x).ok).toBe(false);
  });
  it('javascript: bağlantısını reddeder (XSS)', () => {
    const r = validateWidget({ type: 'link', title: 'x', links: [{ label: 'a', url: 'javascript:alert(1)' }] });
    expect(r.ok).toBe(false);
  });
  it('HTML içeren notu metin olarak saklar (çizimde textContent kullanılır)', () => {
    const r = validateWidget({ type: 'note', title: 't', text: '<img src=x onerror=alert(1)>' });
    expect(r.ok).toBe(true);
    expect(r.value.text).toBe('<img src=x onerror=alert(1)>');
  });
  it('geçersiz geri sayım tarihini reddeder', () => {
    expect(validateWidget({ type: 'countdown', title: 'x', target: 'yarın' }).ok).toBe(false);
  });
  it('geçersiz saat dilimini reddeder', () => {
    expect(validateWidget({ type: 'clock', title: 'x', timezone: 'Mars/Olympus' }).ok).toBe(false);
  });
  it('boyutları 1-12 / 1-8 aralığına sıkıştırır ve varsayılan başlık verir', () => {
    const r = validateWidget({ type: 'note', text: 'a', w: 99, h: -3 });
    expect(r.value).toMatchObject({ w: 12, h: 1, title: 'Not' });
  });
  it('grafikte sayı olmayan değerleri ayıklar', () => {
    const r = validateWidget({ type: 'chart', title: 'g', data: [{ label: 'a', value: 'x' }, { label: 'b', value: 2 }] });
    expect(r.value.data).toEqual([{ label: 'b', value: 2 }]);
  });
});

describe('validateEnvelope', () => {
  it('olmayan bir kutuyu güncellemeyi reddeder', () => {
    const r = validateEnvelope({ action: 'update', targetId: 'yok', widget: { type: 'note', title: 'a', text: 'b' } }, ['w1']);
    expect(r.ok).toBe(false);
  });
  it('silmede yalnızca var olan id kabul edilir', () => {
    expect(validateEnvelope({ action: 'delete', targetId: 'w1' }, ['w1']).ok).toBe(true);
    expect(validateEnvelope({ action: 'delete', targetId: 'w2' }, ['w1']).ok).toBe(false);
  });
  it('none eylemi mesajla döner', () => {
    expect(validateEnvelope({ action: 'none', message: 'yapamam' }).value).toEqual({ action: 'none', message: 'yapamam' });
  });
  it('bilinmeyen eylemi reddeder', () => {
    expect(validateEnvelope({ action: 'hack' }).ok).toBe(false);
  });
});
