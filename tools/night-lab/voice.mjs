import fs from 'node:fs';
import path from 'node:path';
import { makeHitofude, SR } from '../../src/engines/hitofude.mjs';
import { evaluateMirror16 } from '../../src/mirror_audit.mjs';
import { YATA_EAR_AXES_F79_F93 } from '../../src/yata_ear_bridge.mjs';
import { encodeWavToKoe, parseKoeBytes, transformKoeBytes, renderKoeToWav,
  encodeRiffWav16 } from '../../concepts/koe/src/index.mjs';

const ear = new Map(YATA_EAR_AXES_F79_F93.map(axis => [axis.ttsLabId, axis.yataId]));

function measure(bytes) {
  const { pcm, sr } = renderKoeToWav(bytes);
  let peak = 0;
  for (const sample of pcm) peak = Math.max(peak, Math.abs(sample));
  if (!Number.isFinite(peak) || peak < 1e-5) throw Error('Silent or invalid render');
  const normalized = pcm.map(sample => sample * 0.85 / peak);
  const audit = evaluateMirror16(normalized, sr);
  if (!Number.isFinite(audit.total10Pct)) throw Error('Invalid measurement');
  const triggered = audit.mirrors.filter(m => m.triggered && m.observed !== false);
  const metrics = {
    core: audit.coreVetoCount, ten: audit.total10Pct,
    flags: triggered.map(m => ear.get(m.id) ?? m.id),
    micro: audit.axes10.microVal, ledger: audit.axes10.ledgerVal
  };
  return { metrics, wav: encodeRiffWav16(normalized, sr) };
}

export function synthesize(text, recipe, folder, name) {
  const { intonationScale, tractShiftErb, silkTiltDb, whisperMix, ...source } = recipe;
  const { samples } = makeHitofude(text, { ...source, seed: 2024 });
  const bytes = transformKoeBytes(encodeWavToKoe(samples, SR),
    { intonationScale, tractShiftErb, silkTiltDb, whisperMix });
  const { metrics, wav } = measure(bytes);
  fs.writeFileSync(path.join(folder, name + '.koe'), bytes);
  fs.writeFileSync(path.join(folder, name + '.wav'), new Uint8Array(wav));
  return metrics;
}

// Use the reference as evidence for the planner. Never reward a bad alignment.
export function reference(folder) {
  const labels = JSON.parse(fs.readFileSync(path.join(folder, 'labels.json'), 'utf8'));
  const bytes = new Uint8Array(fs.readFileSync(path.join(folder, 'voice.koe')));
  const { frames, sr, hop, totalSamples } = parseKoeBytes(bytes);
  if (labels.sample_rate !== sr || labels.hop_samples !== hop ||
      labels.total_samples !== totalSamples || !labels.chars?.length ||
      labels.chars.map(c => c.char).join('') !== labels.reading ||
      !/^[ぁ-ゖー]{1,100}$/u.test(labels.reading)) throw Error('Check reference and labels');
  const metrics = measure(bytes).metrics;
  const review = labels.review_required !== false || labels.chars.some(c =>
    !Number.isFinite(c.score) || c.score < 0.5 || c.score > 1 ||
    !Number.isInteger(c.frame_start) || !Number.isInteger(c.frame_end) ||
    c.frame_start < 0 || c.frame_end > frames.length || c.frame_start >= c.frame_end);
  const chars = review ? [] : labels.chars.map(c => {
    const voiced = frames.slice(c.frame_start, c.frame_end).filter(f => f.f0 > 0);
    const hz = voiced.length ? Math.round(voiced.reduce((sum, f) => sum + f.f0, 0) / voiced.length) : null;
    return { char: c.char, frames: c.frame_end - c.frame_start, hz };
  });
  return { reading: labels.reading, review, metrics, chars };
}
