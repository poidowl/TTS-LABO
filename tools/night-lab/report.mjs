function escape(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function player(trial, name, caption) {
  return `<div>${escape(caption)}<audio controls preload="none" src="${trial.name}/${name}.wav"></audio></div>`;
}

function card(trial) {
  const { id, plan, fixed, core, ten, parent, after, before } = trial;
  const lines = fixed.map((row, i) => player(trial, 'line-' + i, '固定文 ' + (i + 1))).join('');
  const flags = fixed.map((row, i) => '文' + (i + 1) + ' ' + (row.flags.join(' · ') || '発火なし'));
  const comparison = plan ? `<p>${escape(plan.hypothesis)}</p>
    <code>${escape(JSON.stringify(plan.changes))}</code>
    <p>追加文「${escape(plan.probe)}」</p><div class="pair">
    ${player(trial, 'before', '親 #' + parent + '　' + before.ten + '点')}
    ${player(trial, 'after', '候補 #' + id + '　' + after.ten + '点')}</div>` : '';
  return `<article><h3>${id ? '#' + id + '　' + escape(plan.source) : '基準音'}　平均 ${ten} 点 ／ コア発火 ${core}</h3>
    <div class="pair">${lines}</div>${comparison}
    <details><summary>診断・設定</summary>${flags.map(s => '<p>' + escape(s) + '</p>').join('')}
    <pre>${escape(JSON.stringify(trial.recipe, null, 2))}</pre></details></article>`;
}

export function report({ config, status, trials, failures }) {
  const [base, ...others] = trials;
  const ranked = others.sort((a, b) => a.core - b.core || b.ten - a.ten);
  const best = ranked[0];
  let verdict = '候補を測定中';
  if (best) {
    const improved = best.core < base.core || (best.core === base.core && best.ten > base.ten);
    verdict = improved ? '基準を上回った候補　#' + best.id : '基準を上回った候補はありません';
  } else if (status !== '実験中') verdict = '測定できた候補はありません';
  return `<!doctype html><html lang="ja"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>声の夜間実験</title><style>
  body{max-width:880px;margin:3em auto;padding:0 16px;font:16px/1.6 system-ui;background:#f4f5f0;color:#182f30}
  article{background:white;border-radius:14px;padding:18px;margin:16px 0;overflow-wrap:anywhere}
  h3{margin-top:0}audio{display:block;width:100%;margin:8px 0}.pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:12px}
  summary{cursor:pointer;color:#12605c}code{overflow-wrap:anywhere}pre{white-space:pre-wrap}
  </style><main><h1>声の夜間実験</h1>
  <p>${escape(config.goal)}</p>
  <p>${status} ／ ${escape(config.model || '単独変更')} ／ 候補 ${others.length} 件 ／ エラー ${failures.length} 件</p>
  <p>固定文　① ${escape(config.phrases[0])}　② ${escape(config.phrases[1])}</p>
  ${config.target?.review ? '<p>参照音は要確認。文字別の値は除外しました。</p>' : ''}
  <p>固定2文のコア発火が少ない順、同数なら10軸の平均点が高い順。追加文は聴き比べ用です。</p>
  <h2>${verdict}</h2>${card(base)}${ranked.slice(0, 3).map(card).join('')}
  <details><summary>残りの候補とエラー</summary>
  <pre>${escape(JSON.stringify(failures, null, 2))}</pre>${ranked.slice(3).map(card).join('')}</details>
  <p><a href="results.json">全測定値と設定（JSON）</a></p></main></html>`;
}
