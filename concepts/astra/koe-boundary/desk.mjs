// Bundle the small, static named-export subset used by these seven modules.
// No browser build tools or server. External imports and eval are not needed.
import {readFileSync,writeFileSync} from 'node:fs';
import {basename} from 'node:path';
import {fileURLToPath} from 'node:url';

const files=['../../../src/engines/kuda.mjs','../../koe/src/koe_codec.mjs',
  'fixture.mjs','source.mjs','host.mjs','knots.mjs','streams.mjs'];
const name=f=>'lab_'+basename(f,'.mjs');
const read=f=>readFileSync(new URL(f,import.meta.url),'utf8');
export function buildDesk() {
  const mods=[];
  for(const f of files) {
    let text=read(f).replace(/^#!.*/, '');
    const names=[...text.matchAll(/^export (?:const|function) (\w+)/gm)].map(m=>m[1]);
    text=text.replace(/^import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"];?/gm,
      (_,fields,other)=>'const {'+fields.replace(/\s+as\s+/g,':')+'}='+name(other)+';')
      .replace(/^export (?=(const |function ))/gm,'');
    if(!names.length||/^\s*(import|export)\b/m.test(text))throw Error('Unexpected module '+f);
    mods.push('const '+name(f)+'=(()=>{\n'+text+'\nreturn {'+names.join(',')+'};\n})();');
  }
  const license=read('../../../LICENSE').replaceAll('--','—');
  const script=mods.join('\n').replace(/<\/script/gi,'<\\/script');
  return read('desk.html').replace('/* INLINE_MODULES */',()=>script).replace('<!-- LICENSE -->',()=>'<!--\n'+license+'\n-->');
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const file=process.argv[2]||'koe-lab.html';
  writeFileSync(file,buildDesk(),{flag:'wx'});
}
