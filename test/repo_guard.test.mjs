import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { conflicts, selectedHeads, checkRefs } from "../tools/repo_guard.mjs";

const all = "+refs/heads/*:refs/remotes/origin/*";
const exclusions = ["^refs/heads/astra/*", "^refs/heads/carbon/*"];
const pool = ["Carbon", "carbon", "carbon/a", "CARBON/a", "Carbon/b", "carbon/a/b", "Carbonize", "Other"];
const subsets = xs => xs.reduce((sets, s) => sets.concat(sets.map(t => [...t, s])), [[]]);

// Independent oracle: walk the components of a directory tree instead of comparing prefixes.
function incompatible(a, b) {
  if (a === b) return false;
  const x = a.toLowerCase().split("/"), y = b.toLowerCase().split("/");
  return x.slice(0, Math.min(x.length, y.length)).every((c, i) => c === y[i]);
}

test("portable tracking paths: all head subsets, exclusions, stale refs and update orders", () => {
  let cases = 0;
  for (const remote of subsets(pool)) {
    for (const exclude of [false, true]) {
      const selected = selectedHeads(exclude ? [all, ...exclusions] : [all], remote);
      assert.deepEqual(selected, remote.filter(b => !exclude || !b.startsWith("carbon/")));
      for (const local of subsets(["Carbon", "carbon/old", "carbon/a", "Other"])) {
        const clash = selected.some(x => [...local, ...selected].some(y => incompatible(x, y)));
        for (const order of [selected, [...selected].reverse()]) {
          assert.equal(conflicts(local, order).length > 0, clash);
          cases++;
        }
      }
    }
  }
  assert.equal(cases, 16384);
  assert.equal(conflicts(["Écho"], ["e\u0301CHO/take"]).length, 1);
  assert.deepEqual(selectedHeads([all, ...exclusions], ["astra/x", "Astra", "Carbon", "carbon", "carbon/x"]), ["Astra", "Carbon", "carbon"]);
  assert.throws(() => selectedHeads([all, "refs/tags/*:refs/tags/*"], pool), /unsupported/);
});

test("real Git: stale tracking names, case aliases, exclusion and intervening writes", t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "repo-guard-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const bare = path.join(root, "origin.git"), repo = path.join(root, "client");
  const git = (cwd, ...args) => execFileSync("git", args, { cwd, stdio: "pipe", encoding: "utf8" }).trim();
  git(root, "init", "-q", "--bare", bare);
  git(root, "init", "-q", "-b", "main", repo);
  git(repo, "remote", "add", "origin", bare);
  git(repo, "-c", "user.name=test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgSign=false", "commit", "--allow-empty", "-qm", "seed");
  const oid = git(repo, "rev-parse", "HEAD");
  git(repo, "push", "-q", "origin", "HEAD:refs/heads/main");
  git(bare, "update-ref", "refs/heads/Carbon", oid);
  assert.throws(() => checkRefs(repo, "branch", "head"), /case alias/);
  git(repo, "remote", "set-url", "--push", "origin", path.join(root, "other.git"));
  assert.throws(() => checkRefs(repo, "push", "Carbon", oid), /destination differs/);
  git(repo, "remote", "set-url", "--push", "origin", bare);
  git(bare, "pack-refs", "--all");
  git(bare, "update-ref", "refs/heads/carbon/x", oid);
  assert.throws(() => checkRefs(repo, "fetch"), /Carbon <> carbon\/x/);
  for (const spec of exclusions) git(repo, "config", "--add", "remote.origin.fetch", spec);
  const plan = checkRefs(repo, "fetch");
  assert.deepEqual(plan, ["+refs/heads/Carbon:refs/remotes/origin/Carbon", "+refs/heads/main:refs/remotes/origin/main"]);
  assert.deepEqual(checkRefs(repo, "push", "Carbon", oid), []);
  assert.throws(() => checkRefs(repo, "branch", "CARBON"), /case alias/);
  assert.throws(() => checkRefs(repo, "push", "Carbon", "-"), /tip changed/);
  assert.throws(() => checkRefs(repo, "push", "carBON\/new", "-"), /file\/directory/);
  assert.throws(() => checkRefs(repo, "branch", "carbon\/X"), /case alias/);
  assert.throws(() => checkRefs(repo, "push", "astra/hidden", "-"), /excluded/);
  assert.deepEqual(checkRefs(repo, "branch", "Carbonize"), []);
  // On APFS a newly created child otherwise inherits the spelling of the loose carbon/ directory.
  git(bare, "pack-refs", "--all");
  git(bare, "update-ref", "refs/heads/caRBOn/late", oid);
  assert.equal(git(bare, "for-each-ref", "--format=%(refname)", "refs/heads/caRBOn/"), "refs/heads/caRBOn/late");
  git(bare, "update-ref", "refs/heads/Carbonize", oid);
  execFileSync("git", ["fetch", "--atomic", "--quiet", "--no-tags", "--no-prune", "--refmap=", "--stdin", "origin"],
    { cwd: repo, input: plan.join("\n") + "\n", stdio: "pipe" });
  assert.equal(git(repo, "for-each-ref", "--format=%(refname:strip=3)", "refs/remotes/origin"), "Carbon\nmain");
  assert.throws(() => checkRefs(repo, "fetch"), /caRBOn\/late/);
  assert.throws(() => checkRefs(repo, "push", "Carbonize", "-"), /tip changed/);
  git(repo, "update-ref", "refs/remotes/origin/Old/child", oid);
  git(repo, "pack-refs", "--all");
  git(bare, "update-ref", "refs/heads/old", oid);
  assert.throws(() => checkRefs(repo, "fetch"), /Old\/child <> old/);
});
