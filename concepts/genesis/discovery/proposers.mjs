/**
 * Two-tier hypothesis proposers for `GenesisDiscoveryEngine`:
 *   1. `AlgebraicProposer` — deterministic, zero-dependency symbolic template
 *      synthesis + train-only fast coefficient fitting.
 *   2. `LoopbackLlmProposer` — optional local loopback HTTP OpenAI-compatible
 *      proposer (`127.0.0.1` / `localhost` / `::1` only) whose proposals pass
 *      through the exact same AST parser and anti-Goodhart sieve.
 */

import http from "node:http";
import { LawRule } from "./core.mjs";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const fmtCoeff = (c) => {
  const r = Number(c.toFixed(4));
  return r === 0 ? "0" : String(r);
};

/**
 * Restrict LLM proposer HTTP calls strictly to unauthenticated local loopback endpoints.
 */
export function assertLoopbackEndpoint(endpointUrl) {
  let u;
  try {
    u = new URL(endpointUrl);
  } catch {
    throw new Error(`Invalid endpoint URL "${endpointUrl}"`);
  }
  if (u.protocol !== "http:") {
    throw new Error(`Local loopback HTTP endpoint required (got protocol "${u.protocol}")`);
  }
  if (!LOOPBACK_HOSTS.has(u.hostname)) {
    throw new Error(`Local loopback HTTP endpoint required (refused host "${u.hostname}")`);
  }
  if (u.username || u.password || u.search || u.hash) {
    throw new Error("Local loopback HTTP endpoint must not include credentials, query, or fragment");
  }
  return u;
}

function buildGenericTemplates(domain, diagnosis = null) {
  const templates = [];
  const featList = domain.features.map((f) => f.name);
  const gens = Object.values(domain.generators);
  const corrs = diagnosis?.featureCorrelations || {};
  const rankedFeatures = featList
    .map((name, idx) => ({ name, idx, score: Math.abs(Number(corrs[name]) || 0) }))
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx))
    .map((x) => x.name);
  const topPairs = rankedFeatures.slice(0, Math.min(6, rankedFeatures.length));

  for (const gen of gens) {
    // 1. Constant bias shift
    templates.push({
      generator: gen.name,
      when: "true",
      exprOf: (c) => fmtCoeff(c),
      hypothesis: `Global shift on ${gen.name}`,
    });
    // 2. Single-feature linear, centered, hinge, and binary-gated shifts
    for (const f of rankedFeatures) {
      templates.push({
        generator: gen.name,
        when: "true",
        exprOf: (c) => `${fmtCoeff(c)} * ${f}`,
        hypothesis: `Linear effect of ${f} on ${gen.name}`,
      });
      templates.push({
        generator: gen.name,
        when: `${f} > 0`,
        exprOf: (c) => fmtCoeff(c),
        hypothesis: `Conditional shift on ${gen.name} when ${f} > 0`,
      });
      templates.push({
        generator: gen.name,
        when: "true",
        exprOf: (c) => `${fmtCoeff(c)} * (${f} - 0.5)`,
        hypothesis: `Centered linear tilt of ${f} on ${gen.name}`,
      });
      templates.push({
        generator: gen.name,
        when: "true",
        exprOf: (c) => `${fmtCoeff(c)} * hinge(${f} - 0.5)`,
        hypothesis: `Upper-half hinge law of ${f} on ${gen.name}`,
      });
    }
    // 3. Residual-guided conjunctive, gated-linear, and bilinear interaction laws
    for (let i = 0; i < topPairs.length; i++) {
      for (let j = i + 1; j < topPairs.length; j++) {
        const f1 = topPairs[i];
        const f2 = topPairs[j];
        templates.push({
          generator: gen.name,
          when: `${f1} > 0 && ${f2} > 0`,
          exprOf: (c) => fmtCoeff(c),
          hypothesis: `Conjunctive shift on ${gen.name} when ${f1} > 0 && ${f2} > 0`,
        });
        templates.push({
          generator: gen.name,
          when: `${f1} > 0`,
          exprOf: (c) => `${fmtCoeff(c)} * ${f2}`,
          hypothesis: `Gated linear effect of ${f2} on ${gen.name} when ${f1} > 0`,
        });
        templates.push({
          generator: gen.name,
          when: `${f2} > 0`,
          exprOf: (c) => `${fmtCoeff(c)} * ${f1}`,
          hypothesis: `Gated linear effect of ${f1} on ${gen.name} when ${f2} > 0`,
        });
        templates.push({
          generator: gen.name,
          when: "true",
          exprOf: (c) => `${fmtCoeff(c)} * ${f1} * ${f2}`,
          hypothesis: `Bilinear interaction ${f1}*${f2} on ${gen.name}`,
        });
      }
    }
  }
  return templates;
}

function fastEvalSplit(domain, lawBook, train) {
  let sum = 0.0;
  for (let i = 0; i < train.length; i++) {
    sum += domain.evaluateEpisode(lawBook, train[i], { fast: true }).loss;
  }
  return train.length ? sum / train.length : 0.0;
}

function probeCoeffGrid(gen) {
  const span = gen.max - gen.min;
  const maxAbs = Math.max(Math.abs(gen.min), Math.abs(gen.max));
  const fracs = [-0.65, -0.35, -0.15, 0.15, 0.35, 0.65, 0.90];
  const vals = new Set();
  for (const fr of fracs) {
    const v = fr * maxAbs;
    if (v >= gen.min && v <= gen.max && Math.abs(v) > span * 1e-3) {
      vals.add(Number(v.toFixed(4)));
    }
  }
  return Array.from(vals);
}

function refineCoeff(domain, currentBook, tpl, baseFastLoss, train, bestInit) {
  const gen = domain.generators[tpl.generator];
  const loBound = tpl.coeffMin ?? Math.min(gen.min, -Math.max(Math.abs(gen.min), Math.abs(gen.max)));
  const hiBound = tpl.coeffMax ?? Math.max(gen.max, Math.max(Math.abs(gen.min), Math.abs(gen.max)));
  let bestC = bestInit.c;
  let bestLoss = bestInit.loss;
  let step = Math.max(0.05, (hiBound - loBound) * 0.12);

  for (let iter = 0; iter < 4; iter++) {
    let improved = false;
    for (const dir of [-1, 1]) {
      const cTry = Math.max(loBound, Math.min(hiBound, bestC + dir * step));
      if (Math.abs(cTry) < 1e-4 || Math.abs(cTry - bestC) < 1e-4) continue;
      let loss;
      try {
        const r = new LawRule({
          id: "fit",
          generator: tpl.generator,
          when: tpl.when,
          expr: tpl.exprOf(cTry),
        });
        r.compile(domain);
        loss = fastEvalSplit(domain, currentBook.append(r), train);
      } catch {
        continue;
      }
      if (Number.isFinite(loss) && loss < bestLoss - 1e-6) {
        bestLoss = loss;
        bestC = cTry;
        improved = true;
      }
    }
    if (!improved) step *= 0.5;
    else step *= 0.65;
  }
  return { c: bestC, loss: bestLoss, gain: baseFastLoss - bestLoss };
}

/**
 * Deterministic zero-dependency symbolic proposer.
 * Fits coefficients strictly on `train` via fast evaluation — never touches `holdout`.
 */
export class AlgebraicProposer {
  constructor({ topK = 6, maxTemplates = 240, refineSteps = true } = {}) {
    this.topK = topK;
    this.maxTemplates = maxTemplates;
    this.refineSteps = refineSteps;
  }

  async propose({ domain, currentBook, diagnosis, train, seenSignatures, mdlWeight = 0.004 }) {
    let rawTemplates;
    if (domain.basisTemplates) {
      rawTemplates = domain.basisTemplates(domain, diagnosis, currentBook);
      if (domain.includeGenericInteractions) {
        rawTemplates = rawTemplates.concat(buildGenericTemplates(domain, diagnosis));
      }
    } else {
      rawTemplates = buildGenericTemplates(domain, diagnosis);
    }
    const templates = rawTemplates.slice(0, this.maxTemplates);
    const baseFastLoss = fastEvalSplit(domain, currentBook, train);
    const scored = [];

    for (const tpl of templates) {
      const gen = domain.generators[tpl.generator];
      if (!gen) continue;
      const grid = tpl.coeffs || probeCoeffGrid(gen);
      let best = { c: 0, loss: baseFastLoss };
      for (const c of grid) {
        if (Math.abs(c) < 1e-4) continue;
        let loss;
        try {
          const r = new LawRule({
            id: "probe",
            generator: tpl.generator,
            when: tpl.when ?? "true",
            expr: tpl.exprOf(c),
          });
          r.compile(domain);
          loss = fastEvalSplit(domain, currentBook.append(r), train);
        } catch {
          continue;
        }
        if (Number.isFinite(loss) && loss < best.loss - 1e-6) {
          best = { c, loss };
        }
      }
      if (best.c === 0 || baseFastLoss - best.loss <= 1e-5) continue;

      const refined = this.refineSteps
        ? refineCoeff(domain, currentBook, tpl, baseFastLoss, train, best)
        : { c: best.c, loss: best.loss, gain: baseFastLoss - best.loss };

      const expr = tpl.exprOf(refined.c);
      const when = tpl.when ?? "true";
      let compiled;
      try {
        compiled = new LawRule({ id: "chk", generator: tpl.generator, when, expr }).compile(domain);
      } catch {
        continue;
      }
      if (seenSignatures && seenSignatures.has(compiled.signature)) continue;
      const score = refined.gain - mdlWeight * compiled.totalComplexity;
      if (score <= 0) continue;
      scored.push({
        generator: tpl.generator,
        when,
        expr,
        hypothesis: tpl.hypothesis || `${tpl.generator} rule`,
        source: "algebraic",
        _score: score,
      });
    }

    scored.sort((a, b) => b._score - a._score);
    const candidates = scored.slice(0, this.topK).map(({ _score, ...rest }) => rest);
    return { candidates, notes: [] };
  }
}

function postJsonLoopback(urlObj, payload, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const body = Buffer.from(JSON.stringify(payload), "utf8");
    const req = http.request(
      {
        hostname: urlObj.hostname.replace(/^\[|\]$/g, ""),
        port: urlObj.port ? Number(urlObj.port) : 80,
        path: urlObj.pathname || "/v1/chat/completions",
        method: "POST",
        agent: false,
        headers: {
          "Content-Type": "application/json",
          "Content-Length": body.length,
          Connection: "close",
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        let size = 0;
        res.on("data", (chunk) => {
          size += chunk.length;
          if (size > 512000) {
            req.destroy(new Error("LLM response exceeded 512 KB cap"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          if (res.statusCode !== 200) {
            reject(new Error(`LLM HTTP ${res.statusCode}`));
            return;
          }
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
          } catch (err) {
            reject(new Error(`Invalid LLM JSON envelope: ${err.message}`));
          }
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error("LLM HTTP timeout")));
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

function extractJsonArray(content) {
  const cleaned = String(content || "")
    .split("</think>")
    .at(-1)
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const parsed = JSON.parse(cleaned);
  if (Array.isArray(parsed)) return parsed;
  if (parsed && Array.isArray(parsed.rules)) return parsed.rules;
  throw new Error("Expected JSON array of rule proposals");
}

/**
 * Optional pluggable local loopback HTTP LLM proposer.
 * Every proposal is parsed via the exact same zero-eval AST guard and merged
 * with `AlgebraicProposer` fallback so offline execution always succeeds.
 */
export class LoopbackLlmProposer {
  constructor({
    endpoint = "http://127.0.0.1:11434/v1/chat/completions",
    model,
    timeoutMs = 15000,
    includeAlgebraicFallback = true,
    fallbackProposer = null,
    customRequest = null,
  }) {
    this.urlObj = assertLoopbackEndpoint(endpoint);
    this.endpoint = endpoint;
    this.model = String(model || "local-model");
    this.timeoutMs = timeoutMs;
    this.includeAlgebraicFallback = includeAlgebraicFallback;
    this.fallbackProposer = fallbackProposer || new AlgebraicProposer();
    this.customRequest = customRequest;
  }

  async propose(ctx) {
    const { domain, currentBook, diagnosis, ledger, round } = ctx;
    const notes = [];
    const llmCandidates = [];

    const sysPrompt = [
      `You propose concise symbolic operator laws for domain "${domain.name}".`,
      `Return ONLY a JSON array of objects: [{"generator":"...","when":"...","expr":"...","hypothesis":"..."}].`,
      `Allowed features: ${domain.features.map((f) => f.name).join(", ")}.`,
      `Allowed generators: ${Object.values(domain.generators)
        .map((g) => `${g.name}[${g.min}..${g.max}]`)
        .join(", ")}.`,
      `Operators: + - * / () abs min max clamp hinge step sigmoid bell. Predicates: true && || > >= < <= ==.`,
    ].join(" ");

    const userPayload = {
      round,
      diagnosis,
      currentLawBook: currentBook.toJSON(),
      recentLedger: (ledger || []).slice(-6),
    };

    try {
      const payload = {
        model: this.model,
        stream: false,
        temperature: 0.4,
        max_tokens: 900,
        messages: [
          { role: "system", content: sysPrompt },
          { role: "user", content: JSON.stringify(userPayload) },
        ],
      };
      const response = this.customRequest
        ? await this.customRequest(payload)
        : await postJsonLoopback(this.urlObj, payload, this.timeoutMs);
      const rawContent = response?.choices?.[0]?.message?.content ?? "";
      const list = extractJsonArray(rawContent);
      for (const item of list.slice(0, 6)) {
        if (!item || typeof item !== "object") continue;
        const cand = {
          generator: String(item.generator || ""),
          when: item.when === undefined ? "true" : String(item.when),
          expr: String(item.expr || ""),
          hypothesis: String(item.hypothesis || "LLM proposal").slice(0, 180),
          source: "llm",
        };
        llmCandidates.push(cand);
      }
    } catch (err) {
      notes.push(`Round ${round} LLM fallback: ${err.message}`);
    }

    if (this.includeAlgebraicFallback || llmCandidates.length === 0) {
      const fb = await this.fallbackProposer.propose(ctx);
      if (fb.notes?.length) notes.push(...fb.notes);
      return {
        candidates: [...llmCandidates, ...(fb.candidates || [])],
        notes,
      };
    }

    return { candidates: llmCandidates, notes };
  }
}
