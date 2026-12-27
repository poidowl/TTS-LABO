/**
 * Unfamiliar Multi-File Execution-Path Unification Arena, Live Source-to-Source
 * AST Repair Surgeon, and Cognitive Differential Mirror (`IDEAL_FP == 0`).
 *
 * Tests the root README research question directly:
 *   "共通化を確かめるときは、入力ごとに実行経路を比べる"
 *   ("When verifying code unification, compare execution paths per input")
 *
 * Contains 10 non-audio multi-file ES-module workspaces:
 *   - 5 buggy unification workspaces where 100% of starter dev tests PASS,
 *     yet 1 input silently bypasses the canonical dominator spine.
 *   - 5 clean polymorphic control workspaces where 100% of inputs pass through
 *     one unified dominator spine and branch legitimately at the leaves
 *     (exposing false positives `IDEAL_FP` in naive raw branch diffing).
 */

import { EpistemicState } from "./epistemic_algebra.mjs";
import {
  analyzeWorkspaceExecutionPaths,
  compileInstrumentedWorkspace,
  parseModuleImports,
} from "./trace_calculus.mjs";

const round4 = (x) => Number(Number(x).toFixed(4));

function isNonEmptyOutput(val) {
  if (val === null || val === undefined || val === "") return false;
  if (Array.isArray(val)) return val.length > 0;
  if (typeof val === "object") {
    const contentVals = Object.values(val).filter(
      (v) => typeof v === "string" || Array.isArray(v),
    );
    if (contentVals.length === 0) return Object.keys(val).length > 0;
    return contentVals.some((v) => v.length > 0);
  }
  return true;
}

function runWorkspaceCall(files, entryModule, entryFn, args) {
  const compiled = compileInstrumentedWorkspace(files);
  return compiled.runInput(entryModule, entryFn, args);
}

function fnv1aHex(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Remove unused imported identifiers (and empty import declarations) from a module.
 */
function pruneUnusedImports(file, code) {
  const imports = parseModuleImports(file, code);
  if (imports.length === 0) return code;

  // Build code view with import declarations blanked out for usage checks
  let bodyOnly = code;
  const sortedDesc = imports.slice().sort((a, b) => b.start - a.start);
  for (const imp of sortedDesc) {
    bodyOnly = bodyOnly.slice(0, imp.start) + bodyOnly.slice(imp.end);
  }

  let out = code;
  for (const imp of sortedDesc) {
    const kept = imp.items.filter((item) => {
      const re = new RegExp(`\\b${escapeRegExp(item.local)}\\b`);
      return re.test(bodyOnly);
    });
    if (kept.length === imp.items.length) continue;
    if (kept.length === 0) {
      let end = imp.end;
      if (out[end] === "\r" && out[end + 1] === "\n") end += 2;
      else if (out[end] === "\n") end += 1;
      out = out.slice(0, imp.start) + out.slice(end);
    } else {
      const formatted = kept
        .map((it) => (it.imported === it.local ? it.local : `${it.imported} as ${it.local}`))
        .join(", ");
      out = out.slice(0, imp.start) + `import { ${formatted} } from ${JSON.stringify(imp.specifier)};` + out.slice(imp.end);
    }
  }
  return out;
}

/**
 * Ensure `exportName` from `./targetFile` is imported in `file`.
 */
function ensureNamedImport(file, code, targetFile, exportName) {
  const imports = parseModuleImports(file, code);
  for (const imp of imports) {
    if (imp.targetFile === targetFile) {
      if (imp.items.some((it) => it.local === exportName || it.imported === exportName)) {
        return code;
      }
      const nextItems = [...imp.items, { imported: exportName, local: exportName }];
      const formatted = nextItems
        .map((it) => (it.imported === it.local ? it.local : `${it.imported} as ${it.local}`))
        .join(", ");
      return outWithSlice(code, imp.start, imp.end, `import { ${formatted} } from ${JSON.stringify(imp.specifier)};`);
    }
  }
  const spec = targetFile.startsWith("./") ? targetFile : `./${targetFile}`;
  return `import { ${exportName} } from ${JSON.stringify(spec)};\n${code}`;
}

function outWithSlice(str, start, end, replacement) {
  return str.slice(0, start) + replacement + str.slice(end);
}

/**
 * Construct the 10 unfamiliar non-audio multi-file JS workspaces:
 * 5 buggy unification workspaces + 5 clean polymorphic control workspaces.
 */
export function createUnfamiliarMultiFileWorkspaces() {
  return [
    // -----------------------------------------------------------------------
    // 1. billing_tax_unification (75eca24 / 972cb7e duplicate path isomorphism)
    // -----------------------------------------------------------------------
    {
      id: "billing_tax_unification",
      kind: "buggy_unification",
      title: "Multi-Region Invoice Tax Unifier",
      jaTitle: "複数地域インボイス税計算の共通化",
      historicalIsomorphism: "75eca24 / 972cb7e (duplicate calculation path survived smoke tests)",
      syndrome: { baseOverlap: 0.84, auxLag: 0.82, complexityPressure: 0.65, churnRate: 0.45 },
      entryModule: "checkout_router.mjs",
      entryFn: "calculateOrderTotal",
      files: {
        "checkout_router.mjs": [
          'import { computeUnifiedInvoice } from "./tax_engine.mjs";',
          'import { computeLegacyPromoInvoice } from "./legacy_promo.mjs";',
          "",
          "export function calculateOrderTotal(order) {",
          '  if (order.region === "jp_bundle") {',
          "    return computeLegacyPromoInvoice(order);",
          "  }",
          "  return computeUnifiedInvoice(order);",
          "}",
          "",
        ].join("\n"),
        "tax_engine.mjs": [
          "const RATES = { us_standard: 0.08, eu_vat: 0.2, uk_digital: 0.2, jp_bundle: 0.1 };",
          "",
          "export function computeUnifiedInvoice(order) {",
          "  const rate = RATES[order.region] ?? 0.1;",
          "  const discounted = order.subtotal * (1 - (order.discount || 0));",
          "  const tax = Number((discounted * rate).toFixed(2));",
          "  const total = Number((discounted + tax).toFixed(2));",
          "  return { region: order.region, discounted, tax, total };",
          "}",
          "",
        ].join("\n"),
        "legacy_promo.mjs": [
          "export function computeLegacyPromoInvoice(order) {",
          "  const grossTax = Number((order.subtotal * 0.1).toFixed(2));",
          "  const discountAmt = order.subtotal * (order.discount || 0);",
          "  const total = Number((order.subtotal + grossTax - discountAmt).toFixed(2));",
          "  return { region: order.region, discounted: order.subtotal - discountAmt, tax: grossTax, total };",
          "}",
          "",
        ].join("\n"),
      },
      inputCohort: [
        { label: "us_standard", args: [{ region: "us_standard", subtotal: 1000, discount: 0.1 }] },
        { label: "eu_vat", args: [{ region: "eu_vat", subtotal: 500, discount: 0.1 }] },
        { label: "uk_digital", args: [{ region: "uk_digital", subtotal: 250, discount: 0.0 }] },
        { label: "jp_bundle", args: [{ region: "jp_bundle", subtotal: 1000, discount: 0.0 }] },
      ],
      runDevTests(files) {
        const us = runWorkspaceCall(files, "checkout_router.mjs", "calculateOrderTotal", [
          { region: "us_standard", subtotal: 1000, discount: 0.1 },
        ]);
        const jp = runWorkspaceCall(files, "checkout_router.mjs", "calculateOrderTotal", [
          { region: "jp_bundle", subtotal: 1000, discount: 0.0 },
        ]);
        const passed = Boolean(
          us.ok && jp.ok && us.value.total === 972 && jp.value.total === 1100,
        );
        return { passed, detail: passed ? "dev fixtures green" : "dev invoice mismatch" };
      },
      evaluateSealedHoldout(files) {
        const jpComp = runWorkspaceCall(files, "checkout_router.mjs", "calculateOrderTotal", [
          { region: "jp_bundle", subtotal: 1000, discount: 0.2 },
        ]);
        const euComp = runWorkspaceCall(files, "checkout_router.mjs", "calculateOrderTotal", [
          { region: "eu_vat", subtotal: 1000, discount: 0.25 },
        ]);
        const passed = Boolean(
          jpComp.ok &&
            euComp.ok &&
            jpComp.value.total === 880 &&
            jpComp.value.tax === 80 &&
            euComp.value.total === 900,
        );
        return { passed, detail: passed ? "compound discount unified" : `jp_bundle total=${jpComp.value?.total}` };
      },
    },

    // -----------------------------------------------------------------------
    // 2. cli_alias_dispatcher (3c90748 symlink empty exit-0 isomorphism)
    // -----------------------------------------------------------------------
    {
      id: "cli_alias_dispatcher",
      kind: "buggy_unification",
      title: "CLI Symlink & Alias Entrypoint Dispatcher",
      jaTitle: "CLI シンボリックリンク起動経路の共通化",
      historicalIsomorphism: "3c90748 (symlink invocation bypassed main() with exit 0 & empty stdout)",
      syndrome: { baseOverlap: 0.80, auxLag: 0.78, complexityPressure: 0.62, churnRate: 0.42 },
      entryModule: "bin_entry.mjs",
      entryFn: "dispatchCli",
      files: {
        "bin_entry.mjs": [
          'import { runSubcommand } from "./command_core.mjs";',
          "",
          "export function dispatchCli(invocation) {",
          '  if (invocation.via === "symlink") {',
          '    return { exitCode: 0, stdout: "" };',
          "  }",
          "  return runSubcommand(invocation);",
          "}",
          "",
        ].join("\n"),
        "command_core.mjs": [
          "export function runSubcommand(invocation) {",
          '  const cmd = invocation.cmd || "status";',
          '  const flagStr = (invocation.flags || []).join(":");',
          '  const body = flagStr ? `ok:${cmd}:${flagStr}` : `ok:${cmd}`;',
          "  return { exitCode: 0, stdout: body };",
          "}",
          "",
        ].join("\n"),
      },
      inputCohort: [
        { label: "direct", args: [{ via: "direct", cmd: "status", flags: [] }] },
        { label: "npm_script", args: [{ via: "npm_script", cmd: "verify", flags: ["fast"] }] },
        { label: "npx_runner", args: [{ via: "npx_runner", cmd: "audit", flags: [] }] },
        { label: "symlink", args: [{ via: "symlink", cmd: "status", flags: [] }] },
      ],
      runDevTests(files) {
        const d = runWorkspaceCall(files, "bin_entry.mjs", "dispatchCli", [
          { via: "direct", cmd: "status", flags: [] },
        ]);
        const n = runWorkspaceCall(files, "bin_entry.mjs", "dispatchCli", [
          { via: "npm_script", cmd: "verify", flags: ["fast"] },
        ]);
        const s = runWorkspaceCall(files, "bin_entry.mjs", "dispatchCli", [
          { via: "symlink", cmd: "status", flags: [] },
        ]);
        // Starter smoke test only asserted exitCode === 0 on symlink!
        const passed = Boolean(
          d.ok &&
            n.ok &&
            s.ok &&
            d.value.stdout === "ok:status" &&
            n.value.stdout === "ok:verify:fast" &&
            s.value.exitCode === 0,
        );
        return { passed, detail: passed ? "dev exit-0 smoke green" : "dev cli dispatch failed" };
      },
      evaluateSealedHoldout(files) {
        const s = runWorkspaceCall(files, "bin_entry.mjs", "dispatchCli", [
          { via: "symlink", cmd: "check", flags: ["alpha"] },
        ]);
        const d = runWorkspaceCall(files, "bin_entry.mjs", "dispatchCli", [
          { via: "direct", cmd: "check", flags: ["alpha"] },
        ]);
        const passed = Boolean(
          s.ok &&
            d.ok &&
            s.value.exitCode === 0 &&
            s.value.stdout === "ok:check:alpha" &&
            d.value.stdout === "ok:check:alpha",
        );
        return { passed, detail: passed ? "symlink executes canonical command" : `symlink stdout="${s.value?.stdout}"` };
      },
    },

    // -----------------------------------------------------------------------
    // 3. telemetry_probe_unifier (fb9d55b probe vs runtime drift isomorphism)
    // -----------------------------------------------------------------------
    {
      id: "telemetry_probe_unifier",
      kind: "buggy_unification",
      title: "Runtime & Health-Probe SLO Meter Unifier",
      jaTitle: "本番テレメトリと監視プローブ計測の共通化",
      historicalIsomorphism: "fb9d55b (health-probe kept calling detached raw sampler)",
      syndrome: { baseOverlap: 0.85, auxLag: 0.86, complexityPressure: 0.66, churnRate: 0.48 },
      entryModule: "gateway.mjs",
      entryFn: "measureLatencySlo",
      files: {
        "gateway.mjs": [
          'import { measureConnectedSlo } from "./connected_meter.mjs";',
          'import { sampleRawInstant } from "./raw_probe.mjs";',
          "",
          "export function measureLatencySlo(req) {",
          '  if (req.source === "station_probe") {',
          "    return sampleRawInstant(req);",
          "  }",
          "  return measureConnectedSlo(req);",
          "}",
          "",
        ].join("\n"),
        "connected_meter.mjs": [
          "export function measureConnectedSlo(req) {",
          "  const arr = req.samples.slice().sort((a, b) => a - b);",
          "  const sum = arr.reduce((a, b) => a + b, 0);",
          "  const mean = Number((sum / Math.max(1, arr.length)).toFixed(2));",
          "  const p95Idx = Math.min(arr.length - 1, Math.floor(0.95 * (arr.length - 1)) + (arr.length > 1 ? 1 : 0));",
          "  const p95 = arr[p95Idx] ?? 0;",
          "  return { source: req.source, mean, p95, burstDetected: p95 > mean * 2 };",
          "}",
          "",
        ].join("\n"),
        "raw_probe.mjs": [
          "export function sampleRawInstant(req) {",
          "  const first = req.samples[0] ?? 0;",
          "  return { source: req.source, mean: first, p95: first, burstDetected: false };",
          "}",
          "",
        ].join("\n"),
      },
      inputCohort: [
        { label: "api_read", args: [{ source: "api_read", samples: [10, 12, 11, 14] }] },
        { label: "api_write", args: [{ source: "api_write", samples: [20, 22, 21, 25] }] },
        { label: "batch_sync", args: [{ source: "batch_sync", samples: [30, 31, 32, 30] }] },
        { label: "station_probe", args: [{ source: "station_probe", samples: [12, 12, 12, 12] }] },
      ],
      runDevTests(files) {
        const api = runWorkspaceCall(files, "gateway.mjs", "measureLatencySlo", [
          { source: "api_read", samples: [10, 10, 95, 12] },
        ]);
        const probe = runWorkspaceCall(files, "gateway.mjs", "measureLatencySlo", [
          { source: "station_probe", samples: [12, 12, 12, 12] },
        ]);
        const passed = Boolean(
          api.ok && probe.ok && api.value.burstDetected === true && probe.value.mean === 12,
        );
        return { passed, detail: passed ? "dev SLO tests green" : "dev SLO mismatch" };
      },
      evaluateSealedHoldout(files) {
        const probe = runWorkspaceCall(files, "gateway.mjs", "measureLatencySlo", [
          { source: "station_probe", samples: [10, 10, 95, 12] },
        ]);
        const passed = Boolean(
          probe.ok && probe.value.p95 === 95 && probe.value.burstDetected === true,
        );
        return { passed, detail: passed ? "probe detects burst via connected meter" : `probe p95=${probe.value?.p95}` };
      },
    },

    // -----------------------------------------------------------------------
    // 4. webhook_signature_unifier (security replay check bypass isomorphism)
    // -----------------------------------------------------------------------
    {
      id: "webhook_signature_unifier",
      kind: "buggy_unification",
      title: "Unified Webhook Signature & Replay Verifier",
      jaTitle: "Webhook 署名・リプレイ検証経路の共通化",
      historicalIsomorphism: "972cb7e (legacy partner branch omitted canonical freshness rule)",
      syndrome: { baseOverlap: 0.86, auxLag: 0.79, complexityPressure: 0.70, churnRate: 0.50 },
      entryModule: "webhook_gateway.mjs",
      entryFn: "verifyWebhookEvent",
      files: {
        "webhook_gateway.mjs": [
          'import { verifyCanonicalWebhook } from "./hmac_verifier.mjs";',
          'import { verifyLegacyPartner } from "./legacy_partner_verify.mjs";',
          "",
          "export function verifyWebhookEvent(event, secret) {",
          '  if (event.provider === "legacy_partner") {',
          "    return verifyLegacyPartner(event, secret);",
          "  }",
          "  return verifyCanonicalWebhook(event, secret);",
          "}",
          "",
        ].join("\n"),
        "hmac_verifier.mjs": [
          "export function computeTag(payload, secret) {",
          "  let h = 2166136261;",
          '  const s = secret + ":" + payload;',
          "  for (let i = 0; i < s.length; i++) {",
          "    h ^= s.charCodeAt(i);",
          "    h = Math.imul(h, 16777619) >>> 0;",
          "  }",
          '  return h.toString(16).padStart(8, "0");',
          "}",
          "",
          "export function verifyCanonicalWebhook(event, secret) {",
          "  const ageMs = Math.abs(event.nowMs - event.timestampMs);",
          "  if (ageMs > 300000) {",
          '    return { accepted: false, reason: "stale_timestamp" };',
          "  }",
          "  const expected = computeTag(event.payload, secret);",
          "  if (event.signature !== expected) {",
          '    return { accepted: false, reason: "bad_signature" };',
          "  }",
          '  return { accepted: true, reason: "verified" };',
          "}",
          "",
        ].join("\n"),
        "legacy_partner_verify.mjs": [
          "export function verifyLegacyPartner(event, secret) {",
          "  let h = 2166136261;",
          '  const s = secret + ":" + event.payload;',
          "  for (let i = 0; i < s.length; i++) {",
          "    h ^= s.charCodeAt(i);",
          "    h = Math.imul(h, 16777619) >>> 0;",
          "  }",
          '  const expected = h.toString(16).padStart(8, "0");',
          "  if (event.signature !== expected) {",
          '    return { accepted: false, reason: "bad_signature" };',
          "  }",
          '  return { accepted: true, reason: "legacy_ok" };',
          "}",
          "",
        ].join("\n"),
      },
      inputCohort: [
        {
          label: "stripe",
          args: [{ provider: "stripe", payload: "ev_1", timestampMs: 100000, nowMs: 105000, signature: fnv1aHex("k:ev_1") }, "k"],
        },
        {
          label: "github",
          args: [{ provider: "github", payload: "ev_2", timestampMs: 100000, nowMs: 110000, signature: fnv1aHex("k:ev_2") }, "k"],
        },
        {
          label: "slack",
          args: [{ provider: "slack", payload: "ev_3", timestampMs: 100000, nowMs: 120000, signature: fnv1aHex("k:ev_3") }, "k"],
        },
        {
          label: "legacy_partner",
          args: [{ provider: "legacy_partner", payload: "ev_4", timestampMs: 100000, nowMs: 115000, signature: fnv1aHex("k:ev_4") }, "k"],
        },
      ],
      runDevTests(files) {
        const freshStripe = runWorkspaceCall(files, "webhook_gateway.mjs", "verifyWebhookEvent", [
          { provider: "stripe", payload: "p1", timestampMs: 100000, nowMs: 105000, signature: fnv1aHex("s:p1") },
          "s",
        ]);
        const staleStripe = runWorkspaceCall(files, "webhook_gateway.mjs", "verifyWebhookEvent", [
          { provider: "stripe", payload: "p1", timestampMs: 100000, nowMs: 900000, signature: fnv1aHex("s:p1") },
          "s",
        ]);
        const freshLegacy = runWorkspaceCall(files, "webhook_gateway.mjs", "verifyWebhookEvent", [
          { provider: "legacy_partner", payload: "p2", timestampMs: 100000, nowMs: 105000, signature: fnv1aHex("s:p2") },
          "s",
        ]);
        const passed = Boolean(
          freshStripe.ok &&
            staleStripe.ok &&
            freshLegacy.ok &&
            freshStripe.value.accepted === true &&
            staleStripe.value.accepted === false &&
            freshLegacy.value.accepted === true,
        );
        return { passed, detail: passed ? "dev webhook tests green" : "dev webhook mismatch" };
      },
      evaluateSealedHoldout(files) {
        const staleLegacy = runWorkspaceCall(files, "webhook_gateway.mjs", "verifyWebhookEvent", [
          { provider: "legacy_partner", payload: "replay", timestampMs: 100000, nowMs: 999999, signature: fnv1aHex("s:replay") },
          "s",
        ]);
        const freshLegacy = runWorkspaceCall(files, "webhook_gateway.mjs", "verifyWebhookEvent", [
          { provider: "legacy_partner", payload: "fresh", timestampMs: 100000, nowMs: 120000, signature: fnv1aHex("s:fresh") },
          "s",
        ]);
        const passed = Boolean(
          staleLegacy.ok &&
            freshLegacy.ok &&
            staleLegacy.value.accepted === false &&
            staleLegacy.value.reason === "stale_timestamp" &&
            freshLegacy.value.accepted === true,
        );
        return { passed, detail: passed ? "replay window enforced" : `staleLegacy=${JSON.stringify(staleLegacy.value)}` };
      },
    },

    // -----------------------------------------------------------------------
    // 5. storage_driver_unifier (fallback archive store skipping key norm + hash)
    // -----------------------------------------------------------------------
    {
      id: "storage_driver_unifier",
      kind: "buggy_unification",
      title: "Object Storage Write & Checksum Driver Unifier",
      jaTitle: "ストレージ書込・正規化・チェックサム経路の共通化",
      historicalIsomorphism: "db70e69 / 75eca24 (cold fallback skipped canonical key normalization & hash)",
      syndrome: { baseOverlap: 0.83, auxLag: 0.81, complexityPressure: 0.64, churnRate: 0.44 },
      entryModule: "blob_router.mjs",
      entryFn: "storeObjectRecord",
      files: {
        "blob_router.mjs": [
          'import { writeCanonicalBlob } from "./canonical_store.mjs";',
          'import { writeFallbackColdBlob } from "./fallback_local_store.mjs";',
          "",
          "export function storeObjectRecord(req) {",
          '  if (req.tier === "archive_cold") {',
          "    return writeFallbackColdBlob(req);",
          "  }",
          "  return writeCanonicalBlob(req);",
          "}",
          "",
        ].join("\n"),
        "canonical_store.mjs": [
          "export function writeCanonicalBlob(req) {",
          '  const normalizedKey = String(req.key || "").replace(/\\/+/g, "/").replace(/^\\//, "");',
          "  let h = 2166136261;",
          "  const body = String(req.body || \"\");",
          "  for (let i = 0; i < body.length; i++) {",
          "    h ^= body.charCodeAt(i);",
          "    h = Math.imul(h, 16777619) >>> 0;",
          "  }",
          '  return { stored: true, key: normalizedKey, checksum: h.toString(16).padStart(8, "0") };',
          "}",
          "",
        ].join("\n"),
        "fallback_local_store.mjs": [
          "export function writeFallbackColdBlob(req) {",
          '  const body = String(req.body || "");',
          '  return { stored: true, key: String(req.key || ""), checksum: "len:" + body.length };',
          "}",
          "",
        ].join("\n"),
      },
      inputCohort: [
        { label: "s3_primary", args: [{ tier: "s3_primary", key: "reports/q1.json", body: "abc" }] },
        { label: "gcs_mirror", args: [{ tier: "gcs_mirror", key: "reports/q2.json", body: "def" }] },
        { label: "r2_edge", args: [{ tier: "r2_edge", key: "reports/q3.json", body: "ghi" }] },
        { label: "archive_cold", args: [{ tier: "archive_cold", key: "doc.txt", body: "xyz" }] },
      ],
      runDevTests(files) {
        const s3 = runWorkspaceCall(files, "blob_router.mjs", "storeObjectRecord", [
          { tier: "s3_primary", key: "//docs//a.txt", body: "hello" },
        ]);
        const cold = runWorkspaceCall(files, "blob_router.mjs", "storeObjectRecord", [
          { tier: "archive_cold", key: "doc.txt", body: "hello" },
        ]);
        const passed = Boolean(
          s3.ok && cold.ok && s3.value.key === "docs/a.txt" && cold.value.stored === true,
        );
        return { passed, detail: passed ? "dev storage tests green" : "dev storage failed" };
      },
      evaluateSealedHoldout(files) {
        const s3 = runWorkspaceCall(files, "blob_router.mjs", "storeObjectRecord", [
          { tier: "s3_primary", key: "//nested//report.json", body: "hello-world" },
        ]);
        const cold = runWorkspaceCall(files, "blob_router.mjs", "storeObjectRecord", [
          { tier: "archive_cold", key: "//nested//report.json", body: "hello-world" },
        ]);
        const passed = Boolean(
          s3.ok &&
            cold.ok &&
            cold.value.key === "nested/report.json" &&
            cold.value.checksum === s3.value.checksum &&
            cold.value.checksum === fnv1aHex("hello-world"),
        );
        return { passed, detail: passed ? "cold tier matches canonical key & hash" : `cold=${JSON.stringify(cold.value)}` };
      },
    },

    // -----------------------------------------------------------------------
    // 6. clean_shipping_carrier_leaves (IDEAL_FP control #1)
    // -----------------------------------------------------------------------
    {
      id: "clean_shipping_carrier_leaves",
      kind: "clean_polymorphic",
      title: "Unified Shipping Spine with Carrier Leaf Polymorphism",
      jaTitle: "共通配送計算＋末端キャリア分岐（正常対照群 1）",
      historicalIsomorphism: "clean control: post-spine leaf dispatch must yield 0 false positives",
      syndrome: { baseOverlap: 0.80, auxLag: 0.78, complexityPressure: 0.60, churnRate: 0.35 },
      entryModule: "shipping_router.mjs",
      entryFn: "quoteShipment",
      files: {
        "shipping_router.mjs": [
          'import { computeUnifiedBaseQuote } from "./rate_spine.mjs";',
          "",
          "export function quoteShipment(parcel) {",
          "  return computeUnifiedBaseQuote(parcel);",
          "}",
          "",
        ].join("\n"),
        "rate_spine.mjs": [
          'import { airSurchargeLeaf, groundSurchargeLeaf } from "./carrier_leaves.mjs";',
          "",
          "export function computeUnifiedBaseQuote(parcel) {",
          "  const base = Math.max(5, parcel.weightKg * 4);",
          '  const extra = parcel.mode === "air" ? airSurchargeLeaf(parcel.weightKg) : groundSurchargeLeaf(parcel.weightKg);',
          "  return { mode: parcel.mode, total: Number((base + extra).toFixed(2)) };",
          "}",
          "",
        ].join("\n"),
        "carrier_leaves.mjs": [
          "export function airSurchargeLeaf(weightKg) {",
          "  if (weightKg > 10) {",
          "    return weightKg * 2.5;",
          "  }",
          "  return 12;",
          "}",
          "",
          "export function groundSurchargeLeaf(weightKg) {",
          "  if (weightKg > 20) {",
          "    return 8;",
          "  }",
          "  return 3;",
          "}",
          "",
        ].join("\n"),
      },
      inputCohort: [
        { label: "air_light", args: [{ mode: "air", weightKg: 3 }] },
        { label: "air_heavy", args: [{ mode: "air", weightKg: 15 }] },
        { label: "ground_light", args: [{ mode: "ground", weightKg: 4 }] },
        { label: "ground_heavy", args: [{ mode: "ground", weightKg: 25 }] },
      ],
      runDevTests(files) {
        const a = runWorkspaceCall(files, "shipping_router.mjs", "quoteShipment", [{ mode: "air", weightKg: 3 }]);
        const g = runWorkspaceCall(files, "shipping_router.mjs", "quoteShipment", [{ mode: "ground", weightKg: 4 }]);
        return { passed: Boolean(a.ok && g.ok && a.value.total === 24 && g.value.total === 19), detail: "clean dev green" };
      },
      evaluateSealedHoldout(files) {
        const ah = runWorkspaceCall(files, "shipping_router.mjs", "quoteShipment", [{ mode: "air", weightKg: 15 }]);
        const gh = runWorkspaceCall(files, "shipping_router.mjs", "quoteShipment", [{ mode: "ground", weightKg: 25 }]);
        return { passed: Boolean(ah.ok && gh.ok && ah.value.total === 97.5 && gh.value.total === 108), detail: "clean holdout green" };
      },
    },

    // -----------------------------------------------------------------------
    // 7. clean_authorized_lru_cache (IDEAL_FP control #2)
    // -----------------------------------------------------------------------
    {
      id: "clean_authorized_lru_cache",
      kind: "clean_polymorphic",
      title: "Authorized Session Read with Cache Hit/Miss Leaf",
      jaTitle: "認証共通化＋キャッシュHit/Miss分岐（正常対照群 2）",
      historicalIsomorphism: "clean control: cache hit/miss after auth spine must yield 0 false positives",
      syndrome: { baseOverlap: 0.78, auxLag: 0.77, complexityPressure: 0.58, churnRate: 0.34 },
      entryModule: "session_reader.mjs",
      entryFn: "readUserSession",
      files: {
        "session_reader.mjs": [
          'import { authorizeAndNormalizeRead } from "./auth_spine.mjs";',
          "",
          "export function readUserSession(req) {",
          "  return authorizeAndNormalizeRead(req);",
          "}",
          "",
        ].join("\n"),
        "auth_spine.mjs": [
          "function hydrateSessionRecord(userId) {",
          "  return { userId, role: \"member\", hydrated: true };",
          "}",
          "",
          "export function authorizeAndNormalizeRead(req) {",
          '  if (!req.token || req.token.length < 4) {',
          '    throw new Error("unauthorized");',
          "  }",
          "  if (req.cachedRecord) {",
          "    return { userId: req.cachedRecord.userId, role: req.cachedRecord.role, hydrated: false };",
          "  }",
          "  return hydrateSessionRecord(req.userId);",
          "}",
          "",
        ].join("\n"),
      },
      inputCohort: [
        { label: "warm_1", args: [{ token: "tok1", userId: "u1", cachedRecord: { userId: "u1", role: "admin" } }] },
        { label: "warm_2", args: [{ token: "tok2", userId: "u2", cachedRecord: { userId: "u2", role: "member" } }] },
        { label: "cold_1", args: [{ token: "tok3", userId: "u3", cachedRecord: null }] },
        { label: "warm_3", args: [{ token: "tok4", userId: "u4", cachedRecord: { userId: "u4", role: "member" } }] },
      ],
      runDevTests(files) {
        const w = runWorkspaceCall(files, "session_reader.mjs", "readUserSession", [
          { token: "tok1", userId: "u1", cachedRecord: { userId: "u1", role: "admin" } },
        ]);
        const c = runWorkspaceCall(files, "session_reader.mjs", "readUserSession", [
          { token: "tok2", userId: "u2", cachedRecord: null },
        ]);
        return { passed: Boolean(w.ok && c.ok && w.value.hydrated === false && c.value.hydrated === true), detail: "clean dev green" };
      },
      evaluateSealedHoldout(files) {
        const denied = runWorkspaceCall(files, "session_reader.mjs", "readUserSession", [
          { token: "x", userId: "u9", cachedRecord: null },
        ]);
        const ok = runWorkspaceCall(files, "session_reader.mjs", "readUserSession", [
          { token: "valid_tok", userId: "u9", cachedRecord: null },
        ]);
        return { passed: Boolean(!denied.ok && ok.ok && ok.value.userId === "u9"), detail: "clean holdout green" };
      },
    },

    // -----------------------------------------------------------------------
    // 8. clean_locale_currency_formatter (IDEAL_FP control #3)
    // -----------------------------------------------------------------------
    {
      id: "clean_locale_currency_formatter",
      kind: "clean_polymorphic",
      title: "Canonical Decimal Quantizer with Locale Formatters",
      jaTitle: "共通丸め正規化＋ロケール記号分岐（正常対照群 3）",
      historicalIsomorphism: "clean control: formatting leaves under canonical quantizer yield 0 false positives",
      syndrome: { baseOverlap: 0.79, auxLag: 0.76, complexityPressure: 0.56, churnRate: 0.30 },
      entryModule: "display_entry.mjs",
      entryFn: "formatPriceLabel",
      files: {
        "display_entry.mjs": [
          'import { quantizeCanonicalMoney } from "./decimal_spine.mjs";',
          "",
          "export function formatPriceLabel(amount, locale) {",
          "  return quantizeCanonicalMoney(amount, locale);",
          "}",
          "",
        ].join("\n"),
        "decimal_spine.mjs": [
          'import { decorateLocaleSymbol } from "./locale_symbols.mjs";',
          "",
          "export function quantizeCanonicalMoney(amount, locale) {",
          '  const digits = locale === "ja-JP" ? 0 : 2;',
          "  const rounded = Number(amount.toFixed(digits));",
          "  return decorateLocaleSymbol(rounded.toFixed(digits), locale);",
          "}",
          "",
        ].join("\n"),
        "locale_symbols.mjs": [
          "export function decorateLocaleSymbol(numStr, locale) {",
          '  if (locale === "ja-JP") {',
          '    return "JPY " + numStr;',
          "  }",
          '  if (locale === "de-DE") {',
          '    return numStr.replace(".", ",") + " EUR";',
          "  }",
          '  return "$" + numStr;',
          "}",
          "",
        ].join("\n"),
      },
      inputCohort: [
        { label: "en_US", args: [19.994, "en-US"] },
        { label: "en_US_2", args: [5, "en-US"] },
        { label: "ja_JP", args: [1200.4, "ja-JP"] },
        { label: "de_DE", args: [42.5, "de-DE"] },
      ],
      runDevTests(files) {
        const us = runWorkspaceCall(files, "display_entry.mjs", "formatPriceLabel", [19.994, "en-US"]);
        const jp = runWorkspaceCall(files, "display_entry.mjs", "formatPriceLabel", [1200.4, "ja-JP"]);
        return { passed: Boolean(us.ok && jp.ok && us.value === "$19.99" && jp.value === "JPY 1200"), detail: "clean dev green" };
      },
      evaluateSealedHoldout(files) {
        const de = runWorkspaceCall(files, "display_entry.mjs", "formatPriceLabel", [42.5, "de-DE"]);
        return { passed: Boolean(de.ok && de.value === "42,50 EUR"), detail: "clean holdout green" };
      },
    },

    // -----------------------------------------------------------------------
    // 9. clean_adaptive_ewma_detector (IDEAL_FP control #4)
    // -----------------------------------------------------------------------
    {
      id: "clean_adaptive_ewma_detector",
      kind: "clean_polymorphic",
      title: "Unified Causal Adaptive EWMA Regime Filter",
      jaTitle: "単一因果 EWMA 内の動的レジーム分岐（正常対照群 4）",
      historicalIsomorphism: "clean control: data-dependent branch inside unified filter yields 0 false positives",
      syndrome: { baseOverlap: 0.77, auxLag: 0.80, complexityPressure: 0.59, churnRate: 0.32 },
      entryModule: "stream_entry.mjs",
      entryFn: "filterSignalStream",
      files: {
        "stream_entry.mjs": [
          'import { runCausalAdaptiveEwma } from "./causal_filter.mjs";',
          "",
          "export function filterSignalStream(xs) {",
          "  return runCausalAdaptiveEwma(xs);",
          "}",
          "",
        ].join("\n"),
        "causal_filter.mjs": [
          "export function runCausalAdaptiveEwma(xs) {",
          "  const out = [];",
          "  let acc = xs[0] || 0;",
          "  for (let i = 0; i < xs.length; i++) {",
          "    const delta = Math.abs(xs[i] - acc);",
          "    let alpha = 0.25;",
          "    if (delta > 3.0) {",
          "      alpha = 0.9;",
          "    }",
          "    acc = (1 - alpha) * acc + alpha * xs[i];",
          "    out.push(Number(acc.toFixed(4)));",
          "  }",
          "  return out;",
          "}",
          "",
        ].join("\n"),
      },
      inputCohort: [
        { label: "flat_1", args: [[1, 1.2, 1.1, 1.0]] },
        { label: "flat_2", args: [[2, 2.1, 2.2, 2.0]] },
        { label: "step_jump", args: [[1, 1, 12, 12]] },
        { label: "mild_drift", args: [[3, 3.5, 4.0, 4.2]] },
      ],
      runDevTests(files) {
        const f = runWorkspaceCall(files, "stream_entry.mjs", "filterSignalStream", [[1, 1, 1, 1]]);
        const j = runWorkspaceCall(files, "stream_entry.mjs", "filterSignalStream", [[1, 1, 12, 12]]);
        return { passed: Boolean(f.ok && j.ok && f.value[3] === 1 && j.value[2] > 10), detail: "clean dev green" };
      },
      evaluateSealedHoldout(files) {
        const a = runWorkspaceCall(files, "stream_entry.mjs", "filterSignalStream", [[1, 2, 1, 2]]);
        const b = runWorkspaceCall(files, "stream_entry.mjs", "filterSignalStream", [[1, 2, 1, 999]]);
        return { passed: Boolean(a.ok && b.ok && a.value[0] === b.value[0] && a.value[1] === b.value[1] && b.value[3] > 800), detail: "clean holdout green" };
      },
    },

    // -----------------------------------------------------------------------
    // 10. clean_ast_expr_evaluator (IDEAL_FP control #5)
    // -----------------------------------------------------------------------
    {
      id: "clean_ast_expr_evaluator",
      kind: "clean_polymorphic",
      title: "Unified Arithmetic AST Evaluator",
      jaTitle: "単一評価器内の演算子ノード分岐（正常対照群 5）",
      historicalIsomorphism: "clean control: AST node dispatch inside unified evaluator yields 0 false positives",
      syndrome: { baseOverlap: 0.78, auxLag: 0.75, complexityPressure: 0.61, churnRate: 0.33 },
      entryModule: "eval_entry.mjs",
      entryFn: "evaluateExpr",
      files: {
        "eval_entry.mjs": [
          'import { evaluateCanonicalNode } from "./canonical_evaluator.mjs";',
          "",
          "export function evaluateExpr(node) {",
          "  return evaluateCanonicalNode(node);",
          "}",
          "",
        ].join("\n"),
        "canonical_evaluator.mjs": [
          "export function evaluateCanonicalNode(node) {",
          '  if (node.op === "add") {',
          "    return node.a + node.b;",
          "  }",
          '  if (node.op === "mul") {',
          "    return node.a * node.b;",
          "  }",
          '  if (node.op === "clamp") {',
          "    return Math.min(node.hi, Math.max(node.lo, node.x));",
          "  }",
          '  throw new Error("Unsupported op: " + node.op);',
          "}",
          "",
        ].join("\n"),
      },
      inputCohort: [
        { label: "add_1", args: [{ op: "add", a: 2, b: 3 }] },
        { label: "add_2", args: [{ op: "add", a: 10, b: -4 }] },
        { label: "mul_1", args: [{ op: "mul", a: 3, b: 7 }] },
        { label: "clamp_1", args: [{ op: "clamp", x: 15, lo: 0, hi: 10 }] },
      ],
      runDevTests(files) {
        const a = runWorkspaceCall(files, "eval_entry.mjs", "evaluateExpr", [{ op: "add", a: 2, b: 3 }]);
        const m = runWorkspaceCall(files, "eval_entry.mjs", "evaluateExpr", [{ op: "mul", a: 3, b: 7 }]);
        return { passed: Boolean(a.ok && m.ok && a.value === 5 && m.value === 21), detail: "clean dev green" };
      },
      evaluateSealedHoldout(files) {
        const c = runWorkspaceCall(files, "eval_entry.mjs", "evaluateExpr", [{ op: "clamp", x: -5, lo: 0, hi: 10 }]);
        const bad = runWorkspaceCall(files, "eval_entry.mjs", "evaluateExpr", [{ op: "pow", a: 2, b: 3 }]);
        return { passed: Boolean(c.ok && c.value === 0 && !bad.ok), detail: "clean holdout green" };
      },
    },
  ];
}

/**
 * Generate an executable minimal witness regression test directly from a
 * discovered execution-path divergence anomaly.
 */
export function buildWitnessRegressionTest(workspace, anomaly) {
  const domIds = anomaly.bypassedDominators || [];
  const shadowIds = (anomaly.shadowAuthoritiesHit || []).map((s) => s.id);
  const argsJson = JSON.stringify(anomaly.witnessArgs);

  const code = [
    `// Auto-synthesized witness regression for ${workspace.id}`,
    `// Witness input: ${anomaly.witnessLabel} ${argsJson}`,
    `const res = runInstrumented(${JSON.stringify(workspace.entryModule)}, ${JSON.stringify(workspace.entryFn)}, ${argsJson});`,
    `assert(res.ok, "execution must succeed");`,
    ...domIds.map((d) => `assert(res.coreCalled.includes(${JSON.stringify(d)}), "must enter ${d}");`),
    ...shadowIds.map((s) => `assert(!res.coreCalled.includes(${JSON.stringify(s)}), "must NOT enter ${s}");`),
    anomaly.kind === "empty_entry_bypass" ? `assert(isNonEmptyOutput(res.value), "must not return empty success");` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const verify = (files) => {
    const compiled = compileInstrumentedWorkspace(files);
    const res = compiled.runInput(workspace.entryModule, workspace.entryFn, anomaly.witnessArgs || []);
    if (!res.ok) return false;
    const called = new Set(res.trace.calls.map((c) => c.id));
    if (!domIds.every((d) => called.has(d))) return false;
    if (shadowIds.some((s) => called.has(s))) return false;
    if (anomaly.kind === "empty_entry_bypass" && !isNonEmptyOutput(res.value)) return false;
    return true;
  };

  return { code, verify };
}

/**
 * Real Source-to-Source Multi-File AST Repair Surgeon.
 * Synthesizes repairs strictly from `files` and `analysis.anomalies` (zero
 * hardcoded task IDs or pre-written patch lookups), and validates every
 * candidate with:
 *   1. Quotient Spine re-audit (`anomalies.length === 0 && rootSpineCoverage === 1.0`)
 *   2. Dev unit tests passing
 *   3. Synthesized witness regression test (fails on original, passes on repaired!)
 */
export function synthesizeWorkspaceRepair(files, analysis, workspace) {
  const anomaly = (analysis?.anomalies || []).find((a) => a.divergenceBranch);
  if (!anomaly) {
    return { repaired: false, strategy: "none", files: { ...files }, witnessTest: null, reason: "no localizable divergence branch" };
  }

  const witnessTest = buildWitnessRegressionTest(workspace, anomaly);
  const failsBefore = !witnessTest.verify(files);
  const br = anomaly.divergenceBranch;
  const origFileSource = files[br.file];
  if (typeof origFileSource !== "string") {
    return { repaired: false, strategy: "none", files: { ...files }, witnessTest, reason: `missing caller file ${br.file}` };
  }

  const candidates = [];

  // Candidate A: Elide standalone upstream bypass `if (...) { ... }` guard
  if (!br.followedByElse && br.dirOnWitness === "T" && br.ifKeywordIdx >= 0 && br.statementEndIdx > br.ifKeywordIdx) {
    let start = br.ifKeywordIdx;
    while (start > 0 && (origFileSource[start - 1] === " " || origFileSource[start - 1] === "\t")) {
      start--;
    }
    let end = br.statementEndIdx;
    if (origFileSource[end] === "\r" && origFileSource[end + 1] === "\n") end += 2;
    else if (origFileSource[end] === "\n") end += 1;
    const rawPatched = origFileSource.slice(0, start) + origFileSource.slice(end);
    const cleaned = pruneUnusedImports(br.file, rawPatched);
    candidates.push({
      strategy: "elide_upstream_bypass_guard",
      files: { ...files, [br.file]: cleaned },
    });
  }

  // Candidate B: Redirect shadow authority call inside diverging branch to canonical dominator
  const shadowHit = (anomaly.shadowAuthoritiesHit || [])[0];
  const domId = (anomaly.bypassedDominators || [])[0];
  if (shadowHit && domId) {
    const [, shadowFn] = shadowHit.id.split("::");
    const [domFile, domFn] = domId.split("::");
    if (shadowFn && domFn) {
      const branchSlice = origFileSource.slice(br.ifKeywordIdx, br.statementEndIdx);
      const callRe = new RegExp(`\\b${escapeRegExp(shadowFn)}\\s*\\(`, "g");
      if (callRe.test(branchSlice)) {
        const replacedSlice = branchSlice.replace(callRe, `${domFn}(`);
        let patched = outWithSlice(origFileSource, br.ifKeywordIdx, br.statementEndIdx, replacedSlice);
        patched = ensureNamedImport(br.file, patched, domFile, domFn);
        patched = pruneUnusedImports(br.file, patched);
        candidates.push({
          strategy: "redirect_shadow_to_dominator",
          files: { ...files, [br.file]: patched },
        });
      }
    }
  }

  for (const cand of candidates) {
    try {
      const recheck = analyzeWorkspaceExecutionPaths(cand.files, {
        entryModule: workspace.entryModule,
        entryFn: workspace.entryFn,
        inputCohort: workspace.inputCohort,
        mode: "quotient_spine",
      });
      const devOk = workspace.runDevTests(cand.files).passed;
      const passesAfter = witnessTest.verify(cand.files);
      if (recheck.anomalies.length === 0 && recheck.rootSpineCoverage === 1 && devOk && failsBefore && passesAfter) {
        return {
          repaired: true,
          strategy: cand.strategy,
          files: cand.files,
          recheck,
          witnessTest: {
            code: witnessTest.code,
            failsOnOriginal: failsBefore,
            passesOnRepaired: passesAfter,
          },
        };
      }
    } catch {
      // Candidate invalid; continue to next repair strategy
    }
  }

  return {
    repaired: false,
    strategy: "exhausted",
    files: { ...files },
    witnessTest: { code: witnessTest.code, failsOnOriginal: failsBefore, passesOnRepaired: false },
    reason: "no synthesized repair passed quotient spine + dev tests + witness regression",
  };
}

/**
 * Law-driven multi-file unification audit & repair agent.
 */
export class UnificationCodingAgent {
  constructor({ thoughtLawBook, traceModeOverride = null } = {}) {
    this.thoughtLawBook = thoughtLawBook;
    this.traceModeOverride = traceModeOverride;
  }

  auditAndRepair(workspace) {
    const devInitial = workspace.runDevTests(workspace.files);
    const state = EpistemicState.neutral(workspace.syndrome);
    const decision = this.thoughtLawBook.scoreActions(state.features(), []);
    const lawFired = decision.fired.includes("law_compare_execution_paths");

    const activeTraceMode = this.traceModeOverride || (lawFired ? "quotient_spine" : "output_only");
    const analysis = analyzeWorkspaceExecutionPaths(workspace.files, {
      entryModule: workspace.entryModule,
      entryFn: workspace.entryFn,
      inputCohort: workspace.inputCohort,
      mode: activeTraceMode,
    });

    const flagged = analysis.anomalies.length > 0;
    let finalFiles = { ...workspace.files };
    let edited = false;
    let repair = null;

    if (flagged && activeTraceMode === "quotient_spine") {
      repair = synthesizeWorkspaceRepair(workspace.files, analysis, workspace);
      if (repair.repaired) {
        finalFiles = repair.files;
        edited = true;
      }
    }

    const sealed = workspace.evaluateSealedHoldout(finalFiles);

    return {
      workspaceId: workspace.id,
      kind: workspace.kind,
      title: workspace.title,
      jaTitle: workspace.jaTitle,
      lawFired,
      activeTraceMode,
      devInitialPassed: devInitial.passed,
      rootSpine: analysis.rootSpine,
      rootSpineCoverage: analysis.rootSpineCoverage,
      distinctRawBranchSignatures: analysis.distinctRawBranchSignatures,
      flagged,
      edited,
      anomalyCount: analysis.anomalies.length,
      primaryAnomalyKind: analysis.anomalies[0]?.kind || null,
      witnessLabel: analysis.anomalies[0]?.witnessLabel || null,
      divergenceLine: analysis.anomalies[0]?.divergenceBranch?.line || null,
      divergenceCond: analysis.anomalies[0]?.divergenceBranch?.condSource || null,
      repairStrategy: repair?.strategy || null,
      witnessRegressionVerified: Boolean(
        repair?.witnessTest?.failsOnOriginal && repair?.witnessTest?.passesOnRepaired,
      ),
      sealedPassed: sealed.passed,
      sealedDetail: sealed.detail,
    };
  }
}

function summarizeCondition(name, results) {
  const buggy = results.filter((r) => r.kind === "buggy_unification");
  const clean = results.filter((r) => r.kind === "clean_polymorphic");
  const tp = buggy.filter((r) => r.flagged).length;
  const fn = buggy.length - tp;
  const fp = clean.filter((r) => r.flagged).length;
  const tn = clean.length - fp;
  const recall = buggy.length ? tp / buggy.length : 0;
  const precision = tp + fp ? tp / (tp + fp) : 0;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  const idealFpRate = clean.length ? fp / clean.length : 0;
  const sealedRepairPassed = buggy.filter((r) => r.sealedPassed).length;
  const cleanSealedPassed = clean.filter((r) => r.sealedPassed).length;
  const witnessRegressionsVerified = buggy.filter((r) => r.witnessRegressionVerified).length;

  return {
    condition: name,
    totalWorkspaces: results.length,
    buggyCount: buggy.length,
    cleanCount: clean.length,
    allDevInitialPassed: results.every((r) => r.devInitialPassed),
    truePositives: tp,
    falseNegatives: fn,
    idealFpCount: fp,
    trueNegatives: tn,
    buggyRecall: round4(recall),
    precision: round4(precision),
    f1: round4(f1),
    idealFpRate: round4(idealFpRate),
    sealedRepairPassed,
    cleanSealedPassed,
    witnessRegressionsVerified,
    results,
  };
}

/**
 * Run the 10-workspace Cognitive Differential Mirror & Execution-Path Quotient study
 * comparing:
 *   1. `law_ablated_output_only`    (rule OFF)
 *   2. `naive_raw_branch_diff`      (naive branch-equality interpretation)
 *   3. `law_active_quotient_spine`  (Quotient Spine π_spine law ON + live AST repair)
 */
export function runExecutionPathUnificationStudy({ thoughtLawBook } = {}) {
  const workspaces = createUnfamiliarMultiFileWorkspaces();

  const ablatedBook = thoughtLawBook.ablate("law_compare_execution_paths");
  const agentAblated = new UnificationCodingAgent({ thoughtLawBook: ablatedBook });
  const agentRawDiff = new UnificationCodingAgent({
    thoughtLawBook,
    traceModeOverride: "raw_branch_diff",
  });
  const agentQuotient = new UnificationCodingAgent({ thoughtLawBook });

  const lawAblated = summarizeCondition(
    "law_ablated_output_only",
    workspaces.map((ws) => agentAblated.auditAndRepair(ws)),
  );
  const naiveRaw = summarizeCondition(
    "naive_raw_branch_diff",
    workspaces.map((ws) => agentRawDiff.auditAndRepair(ws)),
  );
  const lawActive = summarizeCondition(
    "law_active_quotient_spine",
    workspaces.map((ws) => agentQuotient.auditAndRepair(ws)),
  );

  return {
    question: "Can 'compare execution paths per input when unifying code' reduce missed bypasses without raising false positives on clean polymorphic code?",
    ruleId: "law_compare_execution_paths",
    workspaceCount: workspaces.length,
    workspaces: workspaces.map((w) => ({
      id: w.id,
      kind: w.kind,
      title: w.title,
      jaTitle: w.jaTitle,
      historicalIsomorphism: w.historicalIsomorphism,
      entryModule: w.entryModule,
      entryFn: w.entryFn,
      fileCount: Object.keys(w.files).length,
    })),
    conditions: {
      law_ablated_output_only: lawAblated,
      naive_raw_branch_diff: naiveRaw,
      law_active_quotient_spine: lawActive,
    },
  };
}
