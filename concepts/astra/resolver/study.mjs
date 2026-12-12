// Local experiment. No listener scores and no winner selection.
import { resolve } from './resolve.mjs';
import { audit } from './audit.mjs';
import { renderKoeToWav } from '../../koe/src/koe_codec.mjs';
import { renderKoeCarbon } from '../../../src/engines/carbon_koe.mjs';

const lines = [
  'あした、すきなけしきをみにいこう。',
  'あしたのちゃいろいそら。',
  'おまちください。',
  'まんべつはな。',
  'ぱたか、ばだが。',
  'あーいーうーえーおー。',
  'ねもたん、きこえる？',
  'がっこうのきょうしつ。',
];
const variants = {
  full: {},
  move: { routing: 'move' },
  single: { routing: 'single' },
  noJet: { jet: 0 },
  noTube: { tract: 0 },
  noOnset: { onset: 0 },
  noBreath: { breath: 0 },
  plain: { jet: 0, tract: 0, onset: 0, breath: 0 },
};
const table = [];
for (const [v, settings] of Object.entries(variants)) {
  const reports = lines.map((text) => {
    const { bytes, trace } = resolve(text, settings);
    const { pcm, sr } = renderKoeToWav(bytes);
    const s = audit(pcm, sr);
    const row = {
      text,
      bytes: bytes.length,
      frames: trace.frames.length,
      mimi: s.mimi,
      link: s.link,
      observed: s.observed,
      flags: s.review,
    };
    row.peaks = s.peaks.map((p) => ({
      ...p,
      mora: trace.moras.find((m) => m.a <= p.peakMs / 1000 && p.peakMs / 1000 < m.e)?.t ?? null,
    }));
    if (v === 'full') {
      const other = renderKoeCarbon(bytes);
      const r = audit(other.pcm, other.sr);
      row.ring = { samples: r.samples, mimi: r.mimi, link: r.link, flags: r.review };
    }
    return row;
  });
  table.push({ variant: v, reports });
}
console.log(JSON.stringify(table, null, 2));
