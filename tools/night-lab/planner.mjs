// The model only supplies data. No shell, filesystem or evaluator access.
export const ranges = {
  hz: [220, 390], fscale: [0.98, 1.24], jitter: [0, 0.015],
  wander_st: [0, 0.7], sigh: [0, 0.8], rawAirMul: [0.2, 1.2],
  g_vo: [0.65, 0.96], intonationScale: [0.7, 1.5],
  tractShiftErb: [-1.5, 1.5], silkTiltDb: [-5, 5], whisperMix: [0, 0.2]
};

export const initial = {
  hz: 326, fscale: 1.12, jitter: 0.0022, wander_st: 0.16, sigh: 0,
  rawAirMul: 0.6, g_vo: 0.895, intonationScale: 1,
  tractShiftErb: 0, silkTiltDb: 0, whisperMix: 0
};

export function selectedRecipe(state, id) {
  const recipe = state.trials.find(t => t.id === id)?.recipe;
  if (!recipe) throw Error('Unknown trial number');
  const selected = {};
  for (const [key, [min, max]] of Object.entries(ranges)) {
    if (!Number.isFinite(recipe[key]) || recipe[key] < min || recipe[key] > max)
      throw Error('Invalid saved recipe: ' + key);
    selected[key] = recipe[key];
  }
  return selected;
}

export function validate(plan, parent) {
  const { hypothesis, probe, changes } = plan;
  if (typeof hypothesis !== 'string' || !hypothesis.trim() || hypothesis.length > 300)
    throw Error('Missing or long hypothesis');
  if (typeof probe !== 'string' || !/^[ぁ-ゖァ-ヶー、。？！]{2,36}$/u.test(probe)
      || !/[あ-んア-ン]/u.test(probe)) throw Error('Invalid kana probe');
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)
      || ![1, 2].includes(Object.keys(changes).length)) throw Error('Change one or two parameters');
  for (const [key, value] of Object.entries(changes)) {
    if (!Object.hasOwn(ranges, key) || !Number.isFinite(value)
        || value < ranges[key][0] || value > ranges[key][1] || value === parent[key])
      throw Error('Invalid or unchanged parameter: ' + key);
  }
  return { hypothesis, probe, changes };
}

export function localEndpoint(address) {
  const url = new URL(address);
  if (url.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
      || url.username || url.password) throw Error('Use an HTTP loopback endpoint');
  return url;
}

export async function propose(url, model, context) {
  const instruction = [
    '日本語の音声合成研究者。目標と直近の結果から、次の仮説と検証用の短いかな文を作る。',
    '同じ変更の反復を避け、効果が曖昧なら切り分け方や検証文を変える。',
    '親の数値を1〜2個だけ変更。changesは差分でなく変更後の値。probeは2〜36字の全角かなと、。？！のみ。',
    '出力はJSONのみ。例 {"hypothesis":"息を増やしブザー感を調べる","changes":{"rawAirMul":0.8},"probe":"あのね、すずしいね。"}',
    'coreは少ない方、tenは高い方を優先。flagsは診断用。probeは親と子の比較用で順位に含めない。',
    'hz=高さ、fscale=共鳴倍率、jitter=周期揺れ、wander_st=音程の漂い、sigh=語尾の息、rawAirMul=息、g_vo=声門のくびれ、intonationScale=抑揚、tractShiftErb=声道シフト、silkTiltDb=高域調整、whisperMix=囁き。',
    JSON.stringify(ranges)
  ].join('\n');
  const response = await fetch(url, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(90000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, stream: false, temperature: 0.5, max_tokens: 800,
      messages: [{ role: 'system', content: instruction },
                 { role: 'user', content: JSON.stringify(context) }] })
  });
  if (!response.ok) throw Error('LLM HTTP ' + response.status);
  const answer = (await response.json()).choices[0].message.content;
  const json = answer.replace(/^<think>[\s\S]*?<\/think>/, '').trim()
    .replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  return validate(JSON.parse(json), context.parent);
}

export function explore(round, parent) {
  const keys = Object.keys(ranges);
  const key = keys[(round - 1) % keys.length];
  const [min, max] = ranges[key];
  const fraction = ((round + 1) * 0.61803398875) % 1;
  let value = Number((min + fraction * (max - min)).toFixed(5));
  if (parent[key] === value) value = value === min ? max : min;
  return validate({
    hypothesis: key + ' 単独変更で固定文と追加文の差を確認',
    changes: { [key]: value },
    probe: ['なにぬねの。', 'ああ、いいね。', 'ささやく、すずのね。'][round % 3]
  }, parent);
}
