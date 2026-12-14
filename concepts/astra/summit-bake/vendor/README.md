# Browser-side Japanese reading (demo only)

`kuromojin-3.1.0.mjs` is a browser ESM bundle of [Kuromojin 3.1.0](https://www.npmjs.com/package/kuromojin/v/3.1.0), MIT, built using esbuild 0.25.12. Its only public export is `getTokenizer`. The matching IPADIC-derived dictionary is fetched by the demo only when needed, with a pinned SHA-256. See [the library license](kuromojin-LICENSE.txt) and [dictionary notice](kuromojin-dictionary-NOTICE.md).

To regenerate in an empty temporary directory, unpack the exact npm tarball into `./package`, then run:

```sh
printf 'export { getTokenizer } from "./package/lib/index.js";\n' > bundle-entry.mjs
npx --yes esbuild@0.25.12 bundle-entry.mjs --bundle --platform=browser --format=esm --minify --legal-comments=inline --outfile=kuromojin-3.1.0.mjs
```

The speech engine and KOE1 renderer do not depend on this bundle.
