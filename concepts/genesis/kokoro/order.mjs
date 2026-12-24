// Hold the reply times and the final reply fixed. Vary only their order.
// This probes the response timer in isolation, with the floor free and no
// other constraint on the first retry. Silence supplies no training sample.
import { pathToFileURL } from "node:url";
import { learnTempo } from "./exchange.mjs";

export function sweep() {
  const initialMs = 800, silenceMs = 800, lastMs = 800;
  const histories = [];
  // Choosing the two slow positions enumerates each distinct order once.
  for (let i = 0; i < 3; i++) {
    for (let j = i + 1; j < 4; j++) {
      const times = [300, 300, 300, 300, lastMs];
      times[i] = times[j] = 2000;
      histories.push(times);
    }
  }
  const meanMs = histories[0].reduce((sum, ms) => sum + ms, 0) / histories[0].length;
  const controls = { initialMs, silenceMs, meanMs, lastMs };
  const rates = [0, 0.25, 0.5, 0.75, 1].map(rate => {
    const orders = histories.map(ackMs => {
      const tempoMs = ackMs.reduce((t, ms) => learnTempo(t, ms, rate), initialMs);
      const retryAtMs = Math.ceil(tempoMs - 1e-9);
      return { ackMs: [...ackMs], tempoMs, retryAtMs, canRetry: silenceMs >= retryAtMs };
    });
    const retryCount = orders.filter(o => o.canRetry).length;
    const thresholds = orders.map(o => o.retryAtMs);
    const first = Math.min(...thresholds), last = Math.max(...thresholds);
    // Inclusive integer interval where at least two orders disagree.
    const windowMs = first < last ? [first, last - 1] : null;
    return { rate, orders, retryCount, windowMs };
  });
  return { controls, rates };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(sweep(), null, 2));
