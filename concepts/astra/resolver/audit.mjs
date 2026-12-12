import { evaluateMimi01 } from '../../../src/mimi_audit.mjs';
import { measureCrossBandLink1D } from '../../../src/cross_band_link.mjs';
import { evaluateYataEarFalsifiers } from '../../../src/yata_ear_bridge.mjs';

export function audit(x, sr) {
  let peak = 0,
    sum = 0;
  for (const v of x) {
    peak = Math.max(peak, Math.abs(v));
    sum += v * v;
  }
  const rms = Math.sqrt(sum / x.length);
  if (!Number.isFinite(rms) || !(peak > 0)) throw new Error('Nonfinite or silent render');
  const gain = Math.min(0.88 / peak, 0.065 / rms);
  const y = x.map((v) => v * gain);
  const { status, diffCosine } = measureCrossBandLink1D(y, sr);
  const mimi = evaluateMimi01(y, sr).rules.SOLO;
  const ear = evaluateYataEarFalsifiers(y, sr).falsifiers;
  return {
    samples: x.length,
    peak,
    rms,
    mimi: mimi.count,
    mimiStatus: mimi.status,
    peaks: mimi.events.map(({ peakMs, violationDb }) => ({ peakMs, violationDb })),
    link: status === 'INSUFFICIENT_VOICING' ? null : diffCosine,
    observed: ear.filter((f) => f.observed).length,
    review: ear.filter((f) => f.observed && f.triggered).map((f) => f.id),
  };
}
