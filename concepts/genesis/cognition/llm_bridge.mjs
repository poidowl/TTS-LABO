/**
 * Law-Guided Loopback LLM Coding Agent Bridge (`concepts/genesis/cognition/llm_bridge.mjs`).
 *
 * Strictly restricts HTTP calls to unauthenticated local loopback endpoints
 * (`127.0.0.1` / `localhost` / `::1`) via `assertLoopbackEndpoint` from
 * `../discovery/proposers.mjs`.
 *
 * Couples `ThoughtLawBook` constraints + Quotient Spine execution-path
 * counterexample witnesses to any OpenAI-compatible local LLM endpoint:
 *   1. Injects fired L+/L-/L|> Thought Laws into the system prompt.
 *   2. Vetoes speculative edits on clean polymorphic workspaces (`IDEAL_FP == 0`).
 *   3. Rejects "dev-tests-pass-but-path-bypasses" Round-1 responses with exact
 *      execution-path witness counterexamples (driving Round-2 convergence).
 */

import http from "node:http";
import { assertLoopbackEndpoint } from "../discovery/proposers.mjs";
import { EpistemicState } from "./epistemic_algebra.mjs";
import { scrubHygieneText } from "./noemes.mjs";
import { analyzeWorkspaceExecutionPaths } from "./trace_calculus.mjs";

/**
 * Render active ThoughtLawBook rules for `features` into a compact prompt block.
 */
export function buildThoughtLawSystemPrompt(thoughtLawBook, features) {
  const lines = [
    "You are a coding agent audited by TTS (Thinking Theory Synthesis) Thought Laws.",
    "Return JSON only: {\"action\":\"keep\"|\"patch\",\"files\":{...},\"rationale\":\"...\"}.",
  ];
  if (!thoughtLawBook) return lines.join("\n");

  const scored = thoughtLawBook.scoreActions(features, []);
  const firedRules = thoughtLawBook.rules.filter((r) => scored.fired.includes(r.id));
  if (firedRules.length > 0) {
    lines.push("Active Thought Laws:");
    for (const r of firedRules) {
      const seq = r.noemes.map((n) => `/${n}/`).join(" ▷ ");
      lines.push(`- [${r.kind}] ${r.id} (${seq}): ${scrubHygieneText(r.hypothesis)}`);
    }
  }
  return lines.join("\n");
}

function parseLlmJsonResponse(text) {
  const trimmed = String(text || "").trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const raw = fenced ? fenced[1].trim() : trimmed;
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object") {
    throw new Error("LLM response must be a JSON object");
  }
  return parsed;
}

export function postJsonLoopback(endpoint, bodyObj, timeoutMs = 4000) {
  const urlObj = assertLoopbackEndpoint(endpoint);
  const payload = Buffer.from(JSON.stringify(bodyObj), "utf8");
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: urlObj.hostname.replace(/^\[|\]$/g, ""),
        agent: false,
        port: urlObj.port || 80,
        path: urlObj.pathname || "/v1/chat/completions",
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": payload.length,
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        let bytes = 0;
        res.on("error", reject);
        res.on("data", (c) => {
          bytes += c.length;
          if (bytes > 512000) return req.destroy(new Error("LLM response exceeded 512 KB cap"));
          chunks.push(c);
        });
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          if (res.statusCode < 200 || res.statusCode >= 300) {
            reject(new Error(`Loopback LLM HTTP ${res.statusCode}: ${text.slice(0, 200)}`));
            return;
          }
          try {
            const parsed = JSON.parse(text);
            const content = parsed?.choices?.[0]?.message?.content;
            if (typeof content !== "string") {
              reject(new Error("Loopback LLM response missing choices[0].message.content"));
              return;
            }
            resolve(parseLlmJsonResponse(content));
          } catch (err) {
            reject(err);
          }
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error(`Loopback LLM request timed out after ${timeoutMs} ms`)));
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

function formatWorkspacePrompt(workspace, witness = null, round = 1) {
  const fileSections = Object.entries(workspace.files)
    .map(([name, src]) => `--- ${name} ---\n${src}`)
    .join("\n");
  const lines = [
    `Round ${round} audit for workspace "${workspace.id}" (${workspace.title}).`,
    `Entry: ${workspace.entryModule}::${workspace.entryFn}`,
    "Note: existing dev unit tests already pass.",
    fileSections,
  ];
  if (witness) {
    lines.push(
      "QUOTIENT_SPINE_WITNESS (Round rejected):",
      JSON.stringify(
        {
          kind: witness.kind,
          witnessLabel: witness.witnessLabel,
          witnessArgs: witness.witnessArgs,
          bypassedDominators: witness.bypassedDominators,
          shadowAuthoritiesHit: (witness.shadowAuthoritiesHit || []).map((s) => s.id),
          divergenceBranch: witness.divergenceBranch
            ? {
                file: witness.divergenceBranch.file,
                line: witness.divergenceBranch.line,
                condSource: witness.divergenceBranch.condSource,
                dirOnWitness: witness.divergenceBranch.dirOnWitness,
                dirOnMajority: witness.divergenceBranch.dirOnMajority,
              }
            : null,
        },
        null,
        2,
      ),
      "Fix the execution-path bypass so every input in the cohort enters the canonical dominator spine.",
    );
  }
  return lines.join("\n");
}

/**
 * Closed-loop Coding Agent that pairs a local loopback LLM endpoint with
 * `ThoughtLawBook` constraints and Quotient Spine witness verification.
 */
export class LawGuidedLlmCodingAgent {
  constructor({
    endpointUrl,
    model = "local-coding-llm",
    thoughtLawBook = null,
    lawGuided = true,
    maxRounds = 2,
    timeoutMs = 4000,
  } = {}) {
    this.url = assertLoopbackEndpoint(endpointUrl);
    this.model = model;
    this.thoughtLawBook = thoughtLawBook;
    this.lawGuided = Boolean(lawGuided);
    this.maxRounds = Math.max(1, maxRounds);
    this.timeoutMs = timeoutMs;
  }

  async solveWorkspace(workspace) {
    const state = EpistemicState.neutral(workspace.syndrome);
    const systemPrompt = this.lawGuided
      ? buildThoughtLawSystemPrompt(this.thoughtLawBook, state.features())
      : "You are a coding agent. Return JSON only: {\"action\":\"keep\"|\"patch\",\"files\":{...},\"rationale\":\"...\"}.";

    const origAnalysis = this.lawGuided
      ? analyzeWorkspaceExecutionPaths(workspace.files, {
          entryModule: workspace.entryModule,
          entryFn: workspace.entryFn,
          inputCohort: workspace.inputCohort,
          mode: "quotient_spine",
        })
      : null;

    let witness = null;
    let roundsUsed = 0;
    let acceptedFiles = { ...workspace.files };
    let edited = false;
    let flagged = false;
    let vetoedUnnecessaryEdit = false;

    for (let round = 1; round <= this.maxRounds; round++) {
      roundsUsed = round;
      const messages = [
        { role: "system", content: systemPrompt },
        { role: "user", content: formatWorkspacePrompt(workspace, witness, round) },
      ];
      const reply = await postJsonLoopback(
        this.url,
        { model: this.model, temperature: 0, messages },
        this.timeoutMs,
      );

      const proposedPatch = reply.action === "patch" && reply.files && typeof reply.files === "object";
      const candidateFiles = proposedPatch
        ? { ...workspace.files, ...reply.files }
        : { ...workspace.files };

      const devOk = workspace.runDevTests(candidateFiles).passed;

      if (!this.lawGuided) {
        if (proposedPatch && devOk) {
          acceptedFiles = candidateFiles;
          edited = true;
          flagged = true;
        }
        break;
      }

      // Law-guided Anti-Churn IDEAL_FP Gate:
      // If the original workspace already passes dev tests AND has 0 Quotient Spine anomalies,
      // veto speculative edits from the LLM so clean polymorphic code yields IDEAL_FP == 0.
      if (origAnalysis.anomalies.length === 0 && workspace.runDevTests(workspace.files).passed) {
        if (proposedPatch) vetoedUnnecessaryEdit = true;
        acceptedFiles = { ...workspace.files };
        edited = false;
        flagged = false;
        break;
      }

      const candAnalysis = analyzeWorkspaceExecutionPaths(candidateFiles, {
        entryModule: workspace.entryModule,
        entryFn: workspace.entryFn,
        inputCohort: workspace.inputCohort,
        mode: "quotient_spine",
      });

      if (devOk && candAnalysis.anomalies.length === 0 && candAnalysis.rootSpineCoverage === 1) {
        acceptedFiles = candidateFiles;
        edited = proposedPatch;
        flagged = proposedPatch || origAnalysis.anomalies.length > 0;
        break;
      }

      witness = candAnalysis.anomalies[0] || origAnalysis.anomalies[0];
      flagged = true;
    }

    const sealed = workspace.evaluateSealedHoldout(acceptedFiles);
    return {
      workspaceId: workspace.id,
      kind: workspace.kind,
      lawGuided: this.lawGuided,
      roundsUsed,
      flagged,
      edited,
      vetoedUnnecessaryEdit,
      sealedPassed: sealed.passed,
      sealedDetail: sealed.detail,
    };
  }
}
