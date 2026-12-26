import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

import {
  AlgebraicProposer,
  DEFAULT_EAR_HOLDOUT_KANA,
  DEFAULT_EAR_TRAIN_KANA,
  GenesisDiscoveryEngine,
  LawBook,
  LoopbackLlmProposer,
  assertLoopbackEndpoint,
  auditLawBook,
  buildObservationEpisode,
  createCoupledOscillatorDomain,
  createVocalLawDomain,
  defaultEpisodesForDomain,
  defineDomain,
  parseLawExpr,
  parsePredicateExpr,
  synthesizeWithVocalLawBook,
} from "../concepts/genesis/discovery/index.mjs";
import {
  TrajectoryOp,
  VesselOp,
  projectFs01_132,
  renderSparkless132,
} from "../concepts/genesis/operators/index.mjs";
import { evaluateMimi01 } from "../src/index.mjs";

function makeSwitchedOscillatorDomain() {
  const simulate = (book, ep) => {
    let x = ep.x0;
    let v = ep.v0;
    const dt = 0.04;
    let sqErr = 0.0;
    let cnt = 0;
    let energy = 0.0;
    let maxForce = 0.0;
    const trace = [];
    for (let step = 0; step < 60; step++) {
      const shock = step >= 8 && step < 18 ? 1.0 : 0.0;
      const ctx = { x, v, shock, posX: x > 0 ? x : 0 };
      const { op: u, fired } = book.operatorAt(domain, ctx);
      const aPlant = -2.0 * x + 0.6 * shock * v;
      const vNext = v + dt * (aPlant - u);
      const xNext = x + dt * vNext;
      if (step >= 20) {
        sqErr += xNext * xNext + 0.12 * vNext * vNext;
        cnt++;
      }
      energy += Math.abs(u) * dt;
      if (Math.abs(u) > maxForce) maxForce = Math.abs(u);
      if (fired.length > 0 && step < 15) trace.push({ step, u: Number(u.toFixed(4)), fired });
      x = xNext;
      v = vNext;
    }
    return { loss: Math.sqrt(sqErr / cnt), energy, maxForce, trace };
  };

  const domain = defineDomain({
    name: "switched_oscillator",
    description: "Non-audio switched damped oscillator control domain",
    features: ["x", "v", "shock", "posX"],
    identityOp: 0.0,
    composeOps: (a, b) => a + b,
    generators: {
      force: { min: -30.0, max: 30.0, neutral: 0.0, description: "Control acceleration", toOp: (val) => val },
    },
    executeProgram: simulate,
    evaluateEpisode: simulate,
    basisTemplates: () => [
      { generator: "force", when: "true", exprOf: (c) => `${Number(c.toFixed(3))} * v`, coeffs: [-1.0, 1.2, 2.2, 3.2], hypothesis: "Global velocity damping" },
      { generator: "force", when: "true", exprOf: (c) => `${Number(c.toFixed(3))} * x`, coeffs: [-2.0, 1.0, 2.0, 3.0], hypothesis: "Restoring spring boost" },
      { generator: "force", when: "shock > 0", exprOf: (c) => `${Number(c.toFixed(3))} * v`, coeffs: [0.8, 1.8, 2.8], hypothesis: "Shock-window destabilization damping" },
    ],
    falsifiers: [
      {
        id: "energy_budget",
        description: "Control effort stays within physical actuator energy and peak force limits",
        check(_book, _eps, splitEval) {
          for (const r of splitEval.results) {
            if (r.energy > 3.8 || r.maxForce > 6.5) {
              return { ok: false, reason: `Actuator limit violated (energy=${r.energy.toFixed(2)}, maxF=${r.maxForce.toFixed(2)})` };
            }
          }
          return { ok: true, reason: "Actuator limits respected" };
        },
      },
    ],
  });
  return domain;
}

test("1. Safe zero-eval LawExpr/Predicate AST and anti-parrot genesis.lawbook.v1 audit", () => {
  const e = parseLawExpr("2.5 * hinge(x - 0.5) + abs(v) + bell(x, 1, 0.5)", ["x", "v"]);
  assert.ok(Math.abs(e.eval({ x: 1.0, v: -1.5 }) - 3.75) < 1e-12);
  assert.equal(parsePredicateExpr("shock > 0 && x >= 0.2", ["shock", "x"]).test({ shock: 1, x: 0.25 }), true);
  assert.equal(parsePredicateExpr("shock > 0 && x >= 0.2", ["shock", "x"]).test({ shock: 0, x: 0.25 }), false);

  // Reject unsafe code injection, unknown vars, bloated ASTs, and division by zero
  assert.throws(() => parseLawExpr("process.exit(1)", ["x"]));
  assert.throws(() => parseLawExpr("eval('1+1')", ["x"]));
  assert.throws(() => parseLawExpr("secretVar + 1", ["x"]));
  assert.throws(() => parseLawExpr("x+".repeat(30) + "x", ["x"]));
  assert.throws(() => parseLawExpr("10 / x", ["x"]).eval({ x: 0.0 }));

  // Reject parrot/audio payloads in LawBook JSON
  const bad1 = LawBook.empty("vocal_operators").toJSON();
  bad1.env129 = new Array(129).fill(0);
  assert.equal(auditLawBook(bad1).ok, false);
  assert.throws(() => LawBook.fromJSON(bad1));

  const bad2 = LawBook.empty("vocal_operators").toJSON();
  bad2.rules.push({ id: "b", generator: "pitch_st", expr: "1", extra: [1, 2, 3, 4, 5, 6, 7, 8, 9] });
  assert.equal(auditLawBook(bad2).ok, false);
  assert.throws(() => LawBook.fromJSON(bad2));
});

test("2. Domain-independent law discovery on non-audio switched damped oscillator control", async () => {
  const domain = makeSwitchedOscillatorDomain();
  const train = [
    { x0: 1.0, v0: -0.6 },
    { x0: -0.9, v0: 0.7 },
  ];
  const holdout = [
    { x0: 1.15, v0: -0.7 },
    { x0: -1.1, v0: 0.6 },
  ];
  const engine = new GenesisDiscoveryEngine({
    domain,
    proposer: new AlgebraicProposer({ topK: 4 }),
    mdlWeight: 0.002,
    minGain: 0.005,
    maxRules: 4,
  });
  const res = await engine.discover({ train, holdout, rounds: 4 });
  assert.ok(res.lawBook.rules.length >= 1);
  assert.equal(res.audit.ok, true);
  assert.ok(
    res.final.holdoutLoss < res.baseline.holdoutLoss * 0.5,
    `Expected >50% holdout RMSE drop: ${res.baseline.holdoutLoss} -> ${res.final.holdoutLoss}`,
  );
  // Prove causal trace is emitted when executing promoted LawBook on an unseen trajectory
  const exec = res.lawBook.execute(domain, { x0: 1.0, v0: 0.5 });
  assert.ok(exec.trace.length > 0);
  // Prove falsifier blocks an excessive-force cheating law
  const cheatVerdict = engine.sieveCandidate(
    res.lawBook,
    { generator: "force", when: "true", expr: "12 * x + 6 * v", source: "external" },
    train,
    holdout,
    engine.evaluateSplit(res.lawBook, train),
    engine.evaluateSplit(res.lawBook, holdout),
    "cheat_energy",
  );
  assert.equal(cheatVerdict.accepted, false);
  assert.equal(cheatVerdict.stage, "falsifier");
});

test("3. Two-tier LoopbackLlmProposer enforces loopback security, promotes valid LLM law, blocks cheat, and falls back offline", async () => {
  // Security: refuse non-loopback hosts and HTTPS external APIs
  assert.throws(() => assertLoopbackEndpoint("https://api.openai.com/v1/chat/completions"));
  assert.throws(() => assertLoopbackEndpoint("http://example.com:8080/v1/chat/completions"));
  assert.throws(() => new LoopbackLlmProposer({ endpoint: "https://remote.invalid/v1/chat", model: "x" }));

  const domain = makeSwitchedOscillatorDomain();
  const train = [{ x0: 1.0, v0: -0.6 }, { x0: -0.9, v0: 0.7 }];
  const holdout = [{ x0: 1.15, v0: -0.7 }, { x0: -1.1, v0: 0.6 }];

  // Mock ephemeral local loopback HTTP server returning:
  // (a) valid helpful law, (b) invalid syntax injection, (c) energy-budget cheat law
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => { body += c; });
    req.on("end", () => {
      const payload = JSON.parse(body);
      const userObj = JSON.parse(payload.messages[1].content);
      const proposals =
        userObj.round === 1
          ? [
              { generator: "force", when: "true", expr: "2.1 * v", hypothesis: "LLM smooth damping" },
              { generator: "force", when: "true", expr: "require('fs')", hypothesis: "Injected invalid AST" },
              { generator: "force", when: "true", expr: "12 * x + 6 * v", hypothesis: "LLM high-force cheat" },
            ]
          : [];
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(proposals) } }] }));
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const port = server.address().port;
    const llmProposer = new LoopbackLlmProposer({
      endpoint: `http://127.0.0.1:${port}/v1/chat/completions`,
      model: "mock-local",
      includeAlgebraicFallback: true,
    });
    const engine = new GenesisDiscoveryEngine({
      domain,
      proposer: llmProposer,
      mdlWeight: 0.002,
      minGain: 0.005,
      maxRules: 3,
    });
    const res = await engine.discover({ train, holdout, rounds: 2 });
    const llmPromoted = res.ledger.find((e) => e.source === "llm" && e.accepted);
    const llmSyntaxRejected = res.ledger.find((e) => e.source === "llm" && e.stage === "syntax_or_eval");
    const llmCheatRejected = res.ledger.find((e) => e.source === "llm" && e.stage === "falsifier");
    assert.ok(llmPromoted, `Expected valid LLM law promoted, ledger=${JSON.stringify(res.ledger)}`);
    assert.ok(llmSyntaxRejected, "Expected invalid AST proposal rejected");
    assert.ok(llmCheatRejected, "Expected high-energy cheat blocked by falsifier");
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }

  // Offline server still succeeds via AlgebraicProposer fallback
  const offlineProposer = new LoopbackLlmProposer({
    endpoint: "http://127.0.0.1:1/v1/chat/completions",
    model: "offline-local",
    timeoutMs: 800,
    includeAlgebraicFallback: true,
  });
  const offRes = await new GenesisDiscoveryEngine({
    domain,
    proposer: offlineProposer,
    mdlWeight: 0.002,
    minGain: 0.005,
    maxRules: 2,
  }).discover({ train, holdout, rounds: 2 });
  assert.ok(offRes.notes.length >= 1);
  assert.ok(offRes.final.holdoutLoss < offRes.baseline.holdoutLoss);
});

test("4. Vocal Domain mode=ear self-discovers natural laws from empty baseline and blocks mute/hiss cheats", async () => {
  const domain = createVocalLawDomain({ mode: "ear" });
  const train = DEFAULT_EAR_TRAIN_KANA.map((kana, i) => ({ id: `t${i}`, kana }));
  const holdout = DEFAULT_EAR_HOLDOUT_KANA.map((kana, i) => ({ id: `h${i}`, kana }));

  const engine = new GenesisDiscoveryEngine({
    domain,
    proposer: new AlgebraicProposer({ topK: 5 }),
    mdlWeight: 0.004,
    minGain: 0.01,
    maxRules: 7,
  });
  const res = await engine.discover({ train, holdout, rounds: 6, maxFullEvalsPerRound: 6 });

  assert.equal(res.audit.ok, true);
  assert.ok(res.audit.byteLength < 4096, `LawBook bytes=${res.audit.byteLength}`);
  assert.ok(res.lawBook.rules.length >= 3, `Expected >=3 vocal laws, got ${res.lawBook.rules.length}`);
  assert.ok(
    res.final.trainLoss < res.baseline.trainLoss * 0.72,
    `trainLoss ${res.baseline.trainLoss} -> ${res.final.trainLoss}`,
  );
  assert.ok(
    res.final.holdoutLoss < res.baseline.holdoutLoss * 0.72,
    `holdoutLoss ${res.baseline.holdoutLoss} -> ${res.final.holdoutLoss}`,
  );
  assert.equal(res.final.trainFalsifiers.ok, true);
  assert.equal(res.final.holdoutFalsifiers.ok, true);

  // Check unseen execution produces SOLO=0 and causal trace
  const synth = synthesizeWithVocalLawBook("あきなのこえ、きこえる？", res.lawBook);
  assert.equal(synth.mimiSolo, 0);
  assert.equal(evaluateMimi01(synth.wav, 48000).rules.SOLO.events.length, 0);
  assert.ok(synth.trace.some((t) => t.fired.length > 0));

  // Explicit Goodhart cheat checks: mute cheat & hiss/whisper cheat must be rejected by falsifiers
  const baseTr = engine.evaluateSplit(res.lawBook, train);
  const baseHo = engine.evaluateSplit(res.lawBook, holdout);
  const fMute = engine.runFalsifiers(
    res.lawBook.append({ id: "cheat_mute", generator: "level_db", when: "true", expr: "-15" }),
    train,
    engine.evaluateSplit(res.lawBook.append({ id: "cheat_mute", generator: "level_db", when: "true", expr: "-15" }), train),
  );
  assert.equal(fMute.ok, false);
  assert.ok(fMute.failedIds.includes("anti_mute_cheat"));

  const hissBook = res.lawBook.append({ id: "cheat_hiss", generator: "breath_mix", when: "true", expr: "0.75" });
  const fHiss = engine.runFalsifiers(hissBook, train, engine.evaluateSplit(hissBook, train));
  assert.equal(fHiss.ok, false);
  assert.ok(fHiss.failedIds.includes("anti_hiss_cheat"));
  assert.ok(baseTr.meanLoss >= 0 && baseHo.meanLoss >= 0);
});

test("5. Vocal Domain mode=observation induces non-parrot laws from PCM and roundtrips standalone CLI", async () => {
  const synthVessel = new VesselOp({
    name: "BrightObserverTarget",
    lambda: 1.16,
    dAlpha: -0.18,
    pitchMeanSt: 4.8,
    slopeSt: -1.4,
    bowSt: 1.3,
    logSpeed: 0.14,
  });
  const trainKana = "さくらがさく、かぜがふく。";
  const holdKana = "きいて、できた！";
  const trainWav = renderSparkless132(
    projectFs01_132(TrajectoryOp.fromKana(trainKana, { vessel: synthVessel }).toGenesisFrames().frames),
    { seed: 108 },
  );
  const holdWav = renderSparkless132(
    projectFs01_132(TrajectoryOp.fromKana(holdKana, { vessel: synthVessel }).toGenesisFrames().frames),
    { seed: 108 },
  );

  const epTrain = buildObservationEpisode({ id: "t0", kana: trainKana, pcm: trainWav });
  const epHold = buildObservationEpisode({ id: "h0", kana: holdKana, pcm: holdWav });

  const obsDomain = createVocalLawDomain({ mode: "observation" });
  const res = await new GenesisDiscoveryEngine({
    domain: obsDomain,
    proposer: new AlgebraicProposer({ topK: 5 }),
    mdlWeight: 0.004,
    minGain: 0.01,
    maxRules: 6,
  }).discover({ train: [epTrain], holdout: [epHold], rounds: 5, maxFullEvalsPerRound: 6 });

  assert.equal(res.audit.ok, true);
  assert.ok(res.audit.byteLength < 4096);
  assert.ok(res.lawBook.rules.length >= 1);
  assert.ok(
    res.final.holdoutLoss < res.baseline.holdoutLoss,
    `Observation holdoutLoss ${res.baseline.holdoutLoss} -> ${res.final.holdoutLoss}`,
  );

  // Standalone CLI discover -> inspect -> say -> trace roundtrip in os.tmpdir()
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "genesis-discovery-"));
  const cliPath = path.resolve("concepts/genesis/discovery/cli.mjs");
  try {
    const lawsFile = path.join(tmpDir, "ear.lawbook.json");
    const wavFile = path.join(tmpDir, "out.wav");
    execFileSync(
      process.execPath,
      [cliPath, "discover", "--mode", "ear", "--rounds", "3", "--out", lawsFile],
      { encoding: "utf8" },
    );
    const inspected = JSON.parse(
      execFileSync(process.execPath, [cliPath, "inspect", lawsFile], { encoding: "utf8" }),
    );
    assert.equal(inspected.audit.ok, true);
    assert.ok(inspected.lawBook.rules.length >= 1);

    execFileSync(
      process.execPath,
      [cliPath, "say", "あきなのこえ、きこえる？", "--laws", lawsFile, "--out", wavFile],
      { encoding: "utf8" },
    );
    assert.ok(fs.statSync(wavFile).size > 44000);

    const traceOut = JSON.parse(
      execFileSync(
        process.execPath,
        [cliPath, "trace", "あきなのこえ、きこえる？", "--laws", lawsFile],
        { encoding: "utf8" },
      ),
    );
    assert.ok(traceOut.trace.length >= 5);
    assert.ok(traceOut.trace.some((t) => t.fired.length > 0));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("a steady observation has no pitch bow when voiced frames leave a remainder", () => {
  for (const hops of [13, 14, 15, 30, 31, 32]) {
    const pcm = Float32Array.from({ length: hops * 480 },
      (_, i) => 0.2 * Math.sin(2 * Math.PI * 330 * i / 48000));
    const { target } = buildObservationEpisode({ id: "flat", kana: "あ", pcm, sr: 48000 });
    assert.ok(target.meanSt > 3 && target.meanSt < 4);
    assert.ok(Math.abs(target.bowSt) < 0.01, 'unexpected bow at ' + hops + ' hops: ' + target.bowSt);
  }
});

test("6. Residual-guided conjunctive/interaction synthesis and greedy causal ablation pruning", async () => {
  const simulate = (book, ep) => {
    let sqErr = 0.0;
    const stepContexts = [];
    for (const pt of ep.points) {
      const { op } = book.operatorAt(domain, pt);
      const target = pt.a > 0 && pt.b > 0 ? 3.5 : 0.0;
      const err = target - op;
      sqErr += err * err;
      stepContexts.push({ ...pt, residual: err });
    }
    return { loss: Math.sqrt(sqErr / ep.points.length), stepContexts };
  };

  const domain = defineDomain({
    name: "xor_gate_test",
    description: "Synthetic conjunctive interaction domain without hand-coded templates",
    features: ["a", "b", "noise"],
    identityOp: 0.0,
    composeOps: (x, y) => x + y,
    generators: {
      shift: { min: -8.0, max: 8.0, neutral: 0.0, toOp: (v) => v },
    },
    executeProgram: simulate,
    evaluateEpisode: simulate,
    extractStepContexts: (_ep, _book, res) => res.stepContexts,
    falsifiers: [],
  });

  const train = [{
    points: [
      { a: 0, b: 0, noise: 0.9 },
      { a: 1, b: 0, noise: 0.2 },
      { a: 0, b: 1, noise: 0.8 },
      { a: 1, b: 1, noise: 0.1 },
      { a: 1, b: 1, noise: 0.7 },
      { a: 0, b: 1, noise: 0.3 },
    ],
  }];
  const holdout = [{
    points: [
      { a: 0, b: 0, noise: 0.4 },
      { a: 1, b: 0, noise: 0.6 },
      { a: 0, b: 1, noise: 0.5 },
      { a: 1, b: 1, noise: 0.95 },
    ],
  }];

  const seedRedundant = LawBook.empty("xor_gate_test").append({
    id: "dead_seed",
    generator: "shift",
    when: "noise > 99",
    expr: "5",
    source: "external",
  });

  const res = await new GenesisDiscoveryEngine({
    domain,
    proposer: new AlgebraicProposer({ topK: 5 }),
    mdlWeight: 0.002,
    minGain: 0.01,
    maxRules: 4,
    pruneRedundant: true,
  }).discover({ train, holdout, seedLawBook: seedRedundant, rounds: 3 });

  assert.equal(res.audit.ok, true);
  assert.ok(res.final.holdoutLoss < 0.15, `Expected near-zero holdout loss, got ${res.final.holdoutLoss}`);
  assert.ok(
    res.lawBook.rules.some((r) => r.when.includes("&&") || r.expr.includes("*")),
    `Expected conjunctive/interaction rule, got ${JSON.stringify(res.lawBook.rules)}`,
  );
  assert.ok(
    res.lawBook.rules.every((r) => r.id !== "dead_seed"),
    "Expected redundant seed rule dead_seed to be pruned",
  );
  assert.ok(
    res.notes.some((n) => n.includes("Pruned redundant rule dead_seed")),
    `Expected pruning note, got ${JSON.stringify(res.notes)}`,
  );
  assert.ok(
    res.lawBook.rules.every((r) => r.evidence.ablationDelta > 0),
    `Expected positive ablationDelta on all surviving rules: ${JSON.stringify(res.lawBook.rules)}`,
  );
});

test("7. Non-vocal coupled_oscillator domain discovers stabilizing laws with 4 anti-Goodhart falsifiers and CLI roundtrip", async () => {
  const domain = createCoupledOscillatorDomain();
  const { train, holdout } = defaultEpisodesForDomain("coupled_oscillator");

  const engine = new GenesisDiscoveryEngine({
    domain,
    proposer: new AlgebraicProposer({ topK: 6 }),
    mdlWeight: 0.002,
    minGain: 0.008,
    maxRules: 6,
  });
  const res = await engine.discover({ train, holdout, rounds: 5 });

  assert.equal(res.audit.ok, true);
  assert.equal(res.lawBook.domain, "coupled_oscillator");
  assert.ok(res.lawBook.rules.length >= 1);
  assert.ok(
    res.final.holdoutLoss < res.baseline.holdoutLoss * 0.55,
    `Expected >45% holdout drop: ${res.baseline.holdoutLoss} -> ${res.final.holdoutLoss}`,
  );
  assert.equal(res.final.trainFalsifiers.ok, true);
  assert.equal(res.final.holdoutFalsifiers.ok, true);
  assert.ok(res.lawBook.rules.every((r) => r.evidence.ablationDelta > 0));

  const exec = res.lawBook.execute(domain, holdout[0]);
  assert.ok(exec.trace.length > 0);
  assert.ok(exec.trace.some((t) => t.fired.length > 0));

  // Verify anti-Goodhart falsifiers block high-energy, bang-bang chatter, and sway-unsafe cheats
  const energyCheat = LawBook.empty("coupled_oscillator").append({
    id: "cheat_energy",
    generator: "thrust",
    when: "true",
    expr: "16 * err + 10 * vel",
  });
  const fEnergy = engine.runFalsifiers(energyCheat, train, engine.evaluateSplit(energyCheat, train));
  assert.equal(fEnergy.ok, false);
  assert.ok(fEnergy.failedIds.includes("actuator_energy_cap"));

  const chatterCheat = LawBook.empty("coupled_oscillator").append({
    id: "cheat_chatter",
    generator: "thrust",
    when: "err > 0",
    expr: "10",
  });
  const fChatter = engine.runFalsifiers(chatterCheat, train, engine.evaluateSplit(chatterCheat, train));
  assert.equal(fChatter.ok, false);
  assert.ok(fChatter.failedIds.includes("anti_chatter_jerk"));

  const swayCheat = LawBook.empty("coupled_oscillator").append({
    id: "cheat_sway",
    generator: "thrust",
    when: "true",
    expr: "-10",
  });
  const fSway = engine.runFalsifiers(swayCheat, train, engine.evaluateSplit(swayCheat, train));
  assert.equal(fSway.ok, false);
  assert.ok(fSway.failedIds.includes("sway_safety_envelope"));

  // CLI domains -> discover --domain coupled_oscillator -> run roundtrip
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "genesis-dynamics-"));
  const cliPath = path.resolve("concepts/genesis/discovery/cli.mjs");
  try {
    const domainsOut = JSON.parse(execFileSync(process.execPath, [cliPath, "domains"], { encoding: "utf8" }));
    assert.ok(domainsOut.some((d) => d.name === "coupled_oscillator"));

    const lawsFile = path.join(tmpDir, "dynamics.lawbook.json");
    execFileSync(
      process.execPath,
      [cliPath, "discover", "--domain", "coupled_oscillator", "--rounds", "5", "--out", lawsFile],
      { encoding: "utf8" },
    );
    const runOut = JSON.parse(execFileSync(process.execPath, [cliPath, "run", lawsFile], { encoding: "utf8" }));
    assert.equal(runOut.domain, "coupled_oscillator");
    assert.ok(runOut.loss < res.baseline.holdoutLoss * 0.65);
    assert.ok(runOut.trace.length > 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

