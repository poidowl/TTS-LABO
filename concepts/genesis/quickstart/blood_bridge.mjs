/**
 * Node.js <-> Native Blood (`v0.0.23` `bgenesis`) Bridge.
 *
 * Strictly optional powerhouse layer: the default Genesis front door
 * (`node genesis.mjs say`) works with ONLY Node.js 20+ even when `blood` is absent.
 * When `blood` IS installed, this bridge compiles `out/bgenesis` (inside gitignored
 * `out/`) and exposes native zero-GC Sparkless synthesis, GVOX single-QR genome
 * decoding, multi-island concurrent GBC bytecode discovery, and exhaustive
 * bounded model checking (finite-domain Kripke BFS + Tarjan bottom-SCC liveness).
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const BLOOD_PKG_DIR = path.join(__dirname, "blood");
export const DEFAULT_GVOX_PRESET_PATH = path.join(__dirname, "presets", "orphan.gvox.txt");

function defaultRepoRoot() {
  // Works both in TTS-LABO (`concepts/genesis/quickstart`) and standalone `poidowl/genesis`.
  return path.resolve(__dirname, "../../..");
}

export function getDefaultBloodBinaryPath(repoRoot = defaultRepoRoot()) {
  const exe = process.platform === "win32" ? "bgenesis.exe" : "bgenesis";
  return path.join(repoRoot, "out", exe);
}

export function findBloodBinary() {
  const candidates = [];
  if (process.env.BLOOD_BIN) candidates.push(process.env.BLOOD_BIN);
  const home = os.homedir();
  candidates.push(
    path.join(home, ".local", "blood", "blood"),
    path.join(home, ".blood", "bin", "blood"),
  );
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  const which = spawnSync("which", ["blood"], { encoding: "utf8" });
  if (which.status === 0 && which.stdout.trim()) return which.stdout.trim().split("\n")[0];
  return null;
}

export function getBloodStatus() {
  const bloodBin = findBloodBinary();
  if (!bloodBin) {
    return {
      available: false,
      bloodBin: null,
      version: null,
      packageDir: BLOOD_PKG_DIR,
      binaryPath: getDefaultBloodBinaryPath(),
      binaryExists: fs.existsSync(getDefaultBloodBinaryPath()),
    };
  }
  let version = null;
  try {
    version = execFileSync(bloodBin, ["--version"], { encoding: "utf8" }).trim();
  } catch {
    version = "unknown";
  }
  const binPath = getDefaultBloodBinaryPath();
  return {
    available: true,
    bloodBin,
    version,
    packageDir: BLOOD_PKG_DIR,
    binaryPath: binPath,
    binaryExists: fs.existsSync(binPath),
  };
}

export function ensureBloodBinaryBuilt({ force = false, outPath = getDefaultBloodBinaryPath(), release = false } = {}) {
  const bloodBin = findBloodBinary();
  if (!bloodBin) {
    throw new Error(
      "Blood toolchain not found. Install Blood v0.0.23+ (https://github.com/anomalyco/blood) or set BLOOD_BIN.",
    );
  }
  const absOut = path.resolve(outPath);
  if (!force && fs.existsSync(absOut)) {
    const binMtime = fs.statSync(absOut).mtimeMs;
    const srcDir = path.join(BLOOD_PKG_DIR, "src");
    const newestSrc = fs
      .readdirSync(srcDir)
      .filter((f) => f.endsWith(".blood"))
      .reduce((mx, f) => Math.max(mx, fs.statSync(path.join(srcDir, f)).mtimeMs), 0);
    if (binMtime >= newestSrc) return absOut;
  }
  fs.mkdirSync(path.dirname(absOut), { recursive: true });
  const args = ["build"];
  if (release) args.push("--release");
  args.push("-o", absOut);
  execFileSync(bloodBin, args, {
    cwd: BLOOD_PKG_DIR,
    stdio: "pipe",
    encoding: "utf8",
  });
  return absOut;
}

export function runBloodTests() {
  const bloodBin = findBloodBinary();
  if (!bloodBin) throw new Error("Blood toolchain not found.");
  const testOut = execFileSync(bloodBin, ["test"], {
    cwd: BLOOD_PKG_DIR,
    encoding: "utf8",
    stdio: "pipe",
  });
  const checkOut = execFileSync(bloodBin, ["check"], {
    cwd: BLOOD_PKG_DIR,
    encoding: "utf8",
    stdio: "pipe",
  });
  return { ok: true, testOut: testOut.trim(), checkOut: checkOut.trim() };
}

export function runBloodCommand(args, opts = {}) {
  const bin = ensureBloodBinaryBuilt(opts);
  return execFileSync(bin, args, {
    cwd: opts.cwd ?? defaultRepoRoot(),
    encoding: "utf8",
    stdio: "pipe",
  });
}

export function speakWithBlood(text, { genomePath = DEFAULT_GVOX_PRESET_PATH, offsetSt = 0, outPath = null } = {}) {
  const tmpDir = outPath ? null : fs.mkdtempSync(path.join(os.tmpdir(), "bgenesis-say-"));
  const wavPath = outPath ? path.resolve(outPath) : path.join(tmpDir, "bgenesis.wav");
  try {
    const args = [
      "say",
      String(text),
      "--genome",
      path.resolve(genomePath),
      "--offset-st",
      String(offsetSt),
      "--out",
      wavPath,
      "--json",
    ];
    const stdout = runBloodCommand(args);
    const info = JSON.parse(stdout.trim());
    const wavBytes = fs.readFileSync(wavPath);
    return { info, wavBytes, wavPath: outPath ? wavPath : null };
  } finally {
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export function decodeFs01WithBlood(fs01Bytes, { depthScale = 1.0, seed = 108 } = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bgenesis-fs01-"));
  try {
    const inPath = path.join(tmpDir, "in.fs01");
    const outPath = path.join(tmpDir, "out.wav");
    fs.writeFileSync(inPath, fs01Bytes);
    runBloodCommand([
      "decode-fs01",
      inPath,
      outPath,
      "--depth-scale",
      String(depthScale),
      "--seed",
      String(seed),
    ]);
    return fs.readFileSync(outPath);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export function discoverWithBlood({ domain = "coupled_oscillator", rounds = 4, islands = 4, pop = 24, seed = 108, outPath = null } = {}) {
  const args = [
    "discover",
    "--domain",
    String(domain),
    "--rounds",
    String(rounds),
    "--islands",
    String(islands),
    "--pop",
    String(pop),
    "--seed",
    String(seed),
  ];
  if (outPath) args.push("--out", path.resolve(outPath));
  const stdout = runBloodCommand(args);
  return JSON.parse(stdout.trim());
}

export function invertWithBlood(wavInput, { name = "blood_inverted", outPath = null } = {}) {
  let tmpDir = null;
  let wavPath = null;
  try {
    if (typeof wavInput === "string") {
      wavPath = path.resolve(wavInput);
    } else {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bgenesis-inv-"));
      wavPath = path.join(tmpDir, "in.wav");
      fs.writeFileSync(wavPath, wavInput);
    }
    const args = ["invert", wavPath, "--name", String(name), "--json"];
    if (outPath) args.push("--out", path.resolve(outPath));
    const stdout = runBloodCommand(args);
    return JSON.parse(stdout.trim());
  } finally {
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export function verifyWithBlood({ mermaid = false } = {}) {
  const args = mermaid ? ["verify", "--mermaid"] : ["verify"];
  const stdout = runBloodCommand(args);
  return mermaid ? stdout : JSON.parse(stdout.trim());
}
