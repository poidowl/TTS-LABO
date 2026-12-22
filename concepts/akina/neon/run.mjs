import { readFileSync, writeFileSync } from "node:fs";
import { compileScore, extract } from "./score.mjs";
import { audition, study, replay } from "./lab.mjs";
import { wav } from "./audio.mjs";
import { DM02_HEADER_BYTES, DM02_ROW_BYTES } from "./codec.mjs";
import { loadVoice } from "./voice.mjs";

export function run([task, input, output, ...extra], source) {
  const limit = task === "compile" ? 2 : task === "render" ? 1 : 0;
  if (!input || !output || extra.length > limit)
    throw Error("akina.mjs neon compile INPUT NEW_OUTPUT [RULES [UNITS]] or render INPUT NEW_OUTPUT [selection]");
  if (task === "study") return study(input, output);
  if (task === "replay") return replay(input, output);
  const save = data => writeFileSync(output, data, { flag: "wx", mode: 0o600 });
  const data = source ?? readFileSync(input);
  if (task === "compile") {
    const voice = extra.length ? loadVoice(...extra) : undefined;
    const { bytes, phrases } = compileScore(data.toString("utf8"), voice);
    save(bytes);
    if (voice) return { phrases: phrases.length, rows: (bytes.length - DM02_HEADER_BYTES) / DM02_ROW_BYTES };
    return;
  }
  if (task === "extract") return save(extract(data));
  if (task !== "render") throw Error("Unknown AKINA Neon command");
  const { bytes, clipped } = wav(audition(data, extra[0]));
  save(bytes);
  return { samples: (bytes.length - 44) / 2, clipped };
}
