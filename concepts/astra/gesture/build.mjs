import fs from 'node:fs'
function bundle(file,names){
 const body=fs.readFileSync(file+'.mjs','utf8').replace(/^import\s*\{[^}]*\}\s*from\s*'[^']+';?/gm,'').replace(/^export /gm,'')
 return 'const {'+names+'}=(()=>{\n'+body+'\nreturn {'+names+'}})();\n'
}
const src=bundle('../../koe-script/src/voice_css','parseVoiceCss,resolveCascadedStyle')+bundle('../../koe-script/src/koe_script','compileKoeScript')+bundle('renderer','VOICED_HZ_GRID,AIR_HZ_GRID,renderKoeToWav')+bundle('../../koe-script/src/wav_io','encodeRiffWav16')+bundle('angel','defaults,resolveAngel,renderAngel')
fs.writeFileSync('Angel.html',fs.readFileSync('ui.html','utf8').replace('/*modules*/',()=>src))
