// golden.json karşılaştırma yardımcıları (hem yerel hem canlı testte kullanılır).
import { readFileSync } from 'node:fs';
import { validateWidget } from '../src/schema.js';

export const golden = JSON.parse(readFileSync(new URL('./golden.json', import.meta.url), 'utf8'));
export const NOW = new Date(golden.now);

/** Bir "create" sonucunu golden vakaya göre değerlendirir; hata listesi döndürür (boş = geçti). */
export function checkCase(c, result) {
  const errs = [];
  if (!result || result.action !== 'create') return [`action "create" bekleniyordu, gelen: ${result?.action} ${result?.message ?? ''}`];
  const v = validateWidget(result.widget);
  if (!v.ok) return [`şema: ${v.errors.join(' ')}`];
  const w = v.value;
  if (w.type !== c.expected.type) errs.push(`type: beklenen ${c.expected.type}, gelen ${w.type}`);
  const k = c.check || {};
  if (k.target && w.target?.slice(0, 16) !== k.target) errs.push(`target: beklenen ${k.target}, gelen ${w.target}`);
  if (k.targetDate && w.target?.slice(0, 10) !== k.targetDate) errs.push(`target tarihi: beklenen ${k.targetDate}, gelen ${w.target}`);
  if (k.itemsLength && w.items?.length !== k.itemsLength) errs.push(`items: beklenen ${k.itemsLength}, gelen ${w.items?.length}`);
  if (k.linksLength && w.links?.length !== k.linksLength) errs.push(`links: beklenen ${k.linksLength}, gelen ${w.links?.length}`);
  if (k.dataLength && w.data?.length !== k.dataLength) errs.push(`data: beklenen ${k.dataLength}, gelen ${w.data?.length}`);
  if (k.timezone && w.timezone !== k.timezone) errs.push(`timezone: beklenen ${k.timezone}, gelen ${w.timezone}`);
  if (k.cityIncludes && !w.city?.includes(k.cityIncludes)) errs.push(`city: "${k.cityIncludes}" içermeli, gelen ${w.city}`);
  if (k.textIncludes && !w.text?.toLocaleLowerCase('tr-TR').includes(k.textIncludes)) errs.push(`text: "${k.textIncludes}" içermeli`);
  // İçerik birebir: yalnızca sayı değil, madde metinleri / URL'ler / değerler de doğru olmalı.
  const norm = (s) => String(s).toLocaleLowerCase('tr-TR').trim();
  const normUrl = (u) => norm(u).replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  const e = c.expected;
  if (e.items) {
    const got = (w.items || []).map((i) => norm(i.text));
    const want = e.items.map((i) => norm(i.text));
    if (JSON.stringify(got) !== JSON.stringify(want)) errs.push(`items metinleri: beklenen ${JSON.stringify(want)}, gelen ${JSON.stringify(got)}`);
  }
  if (e.links) {
    const got = (w.links || []).map((l) => normUrl(l.url));
    const want = e.links.map((l) => normUrl(l.url));
    if (JSON.stringify(got) !== JSON.stringify(want)) errs.push(`links URL'leri: beklenen ${JSON.stringify(want)}, gelen ${JSON.stringify(got)}`);
  }
  if (e.data) {
    const got = (w.data || []).map((d) => d.value);
    const want = e.data.map((d) => d.value);
    if (JSON.stringify(got) !== JSON.stringify(want)) errs.push(`data değerleri: beklenen ${JSON.stringify(want)}, gelen ${JSON.stringify(got)}`);
  }
  return errs;
}

export function checkContextual(c, result) {
  const e = c.expected;
  const errs = [];
  if (result?.action !== e.action) errs.push(`action: beklenen ${e.action}, gelen ${result?.action} ${result?.message ?? ''}`);
  if (result?.targetId !== e.targetId) errs.push(`targetId: beklenen ${e.targetId}, gelen ${result?.targetId}`);
  if (e.type && result?.widget?.type !== e.type) errs.push(`type: beklenen ${e.type}, gelen ${result?.widget?.type}`);
  if (e.progress !== undefined && result?.widget?.progress !== e.progress) errs.push(`progress: beklenen ${e.progress}, gelen ${result?.widget?.progress}`);
  return errs;
}
