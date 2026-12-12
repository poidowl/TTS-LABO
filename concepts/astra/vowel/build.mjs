import fs from 'node:fs'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
const dir=fileURLToPath(new URL('.',import.meta.url))
const out=resolve(process.argv[2])
function bundle(file,names,prelude=''){
 const body=fs.readFileSync(join(dir,file+'.mjs'),'utf8')
   .replace(/^import\s*\{[^}]*\}\s*from\s*'[^']+';?/gm,'').replace(/^export /gm,'')
 return 'const {'+names+'}=(()=>{\n'+prelude+'\n'+body+'\nreturn {'+names+'}})();\n'
}
const src=bundle('../../koe-script/src/voice_css','parseVoiceCss,resolveCascadedStyle')
 +bundle('../../koe-script/src/koe_script','compileKoeScript')
 +bundle('../gesture/renderer','VOICED_HZ_GRID,AIR_HZ_GRID,renderKoeToWav')
 +bundle('../../koe-script/src/wav_io','encodeRiffWav16')
 +bundle('../gesture/angel','defaults,resolveAngel,renderAngel')
 +bundle('open_a','resolveOpenA,resolveTalkA','const hz=VOICED_HZ_GRID,airHz=AIR_HZ_GRID')
fs.writeFileSync(join(out,'parrot-a.mjs'),src+'export {resolveOpenA,resolveTalkA,renderAngel}\n')
const ui=fs.readFileSync(join(dir,'ui.html'),'utf8').replace('/*modules*/',()=>src)
fs.writeFileSync(join(out,'index.html'),ui)
fs.writeFileSync(join(out,'talk.html'),ui.replace('/*talk*/false','true'))
