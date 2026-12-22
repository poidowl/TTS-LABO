import { readFileSync, writeFileSync } from "node:fs";
import { compile, extract } from "./score.mjs";
import { audition, study, replay } from "./lab.mjs";
import { wav } from "./audio.mjs";

export function run([task, input, output, selection, ...tail]) {
  if (!input || !output || tail.length || (selection !== undefined && task !== "render"))
    throw Error("akina.mjs neon study|replay|compile|extract|render INPUT FRESH_OUTPUT [selection]");
  if (task === "study") return study(input, output);
  if (task === "replay") return replay(input, output);
  const save = data => writeFileSync(output, data, { flag: "wx", mode: 0o600 });
  const data = readFileSync(input);
  if (task === "compile") return save(compile(data.toString("utf8")));
  if (task === "extract") return save(extract(data));
  if (task !== "render") throw Error("Unknown AKINA Neon command");
  const { bytes, clipped } = wav(audition(data, selection));
  save(bytes);
  return { samples: (bytes.length - 44) / 2, clipped };
}
