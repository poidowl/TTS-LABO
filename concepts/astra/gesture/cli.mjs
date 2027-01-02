import fs from 'node:fs'
import {resolveAngel,renderAngel} from './angel.mjs'
const [arg='おはよう、あすとらだよ。ねえ、わたしのこえ、きこえる？うん。きょうも、いっしょにいようね。',name='angel']=process.argv.slice(2)
let bytes
if(arg.endsWith('.koe'))bytes=fs.readFileSync(arg)
else{
 const text=arg.endsWith('.koes')?fs.readFileSync(arg,'utf8'):arg
 const {koe,legacy}=resolveAngel(text)
 fs.writeFileSync(name+'.koe',koe)
 fs.writeFileSync(name+'-v2.koe',legacy)
 bytes=koe
}
fs.writeFileSync(name+'.wav',renderAngel(bytes))
