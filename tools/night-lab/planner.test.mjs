import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initial, validate, localEndpoint, explore, selectedRecipe } from './planner.mjs';
import { report } from './report.mjs';

test('allow bounded numeric changes and kana only', () => {
  const plan = { hypothesis: '明瞭さ', probe: 'あのね。', changes: { hz: 300 } };
  assert.deepEqual(validate(plan, initial), plan);
  for (const changes of [{}, { hz: 1 }, { hz: '300' }, { hz: 326 }, { exec: 1 }])
    assert.throws(() => validate({ ...plan, changes }, initial));
  assert.throws(() => validate({ ...plan, probe: '<script>' }, initial));
  for (let n = 1; n <= 1000; n++) explore(n, initial);
});

test('local planner and saved recipes reject invalid input', () => {
  localEndpoint('http://127.0.0.1:11434/v1/chat/completions');
  assert.throws(() => localEndpoint('http://localhost.example.org'));
  assert.throws(() => localEndpoint('http://localhost@outside.example'));
  const state = { trials: [{ id: 7, recipe: { ...initial, extra: true } }] };
  assert.deepEqual(selectedRecipe(state, 7), initial);
  assert.throws(() => selectedRecipe(state, 5));
  state.trials[0].recipe.hz = null;
  assert.throws(() => selectedRecipe(state, 7));
});

test('core regressions cannot win by ten-axis score and report escapes text', () => {
  const base = { id: 0, fixed: [], ten: 10, core: 0, recipe: initial };
  const trial = { ...base, id: 1, ten: 99, core: 1, before: base, after: base,
    plan: { hypothesis: '<script>', source: 'LLM', probe: 'あのね' } };
  const html = report({ config: { phrases: ['あ','い'] }, trials: [base, trial], failures: [] });
  assert.match(html, /基準を上回った候補はありません/);
  assert.ok(!html.includes('<script>'));
});
