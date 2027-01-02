# Vendored MIMI-Jidou v1.5

This directory holds an unmodified copy of Carbon MIMI-Jidou v1.5.

- Source commit: `e5cbdc5e0e1e907f7ab3738af29fbdaf7a607d2f` (`origin/Carbon`)
- Source path: `src/mimi_jidou.mjs`
- Vendored path: `concepts/jidou/v15/mimi_jidou.mjs`
- SHA-256: `149b466a9761ae1ab3587188b1302e96e3a897b31694e6417784600f227fcaa1`

The grok harness still scores with `src/mimi_jidou.mjs` (v1.3 plus the held-out hopSamples oracle). Load the vendored module with:

```bash
node tools/carbon-eval/run_jidou_split_eval.mjs \
  --jidou-module concepts/jidou/v15/mimi_jidou.mjs \
  --out /tmp/jidou-v15.json
```

`--strict-12b` forwards `{ strict12B: true }` to `evaluateMimiJidou`. Do not edit the vendored recognizer.
