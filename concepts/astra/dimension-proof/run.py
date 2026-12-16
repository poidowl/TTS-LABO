"""Run with Python, numpy, rustc and the pinned summit.rs in cwd."""
import numpy as np, subprocess as sp, pathlib, hashlib
from pathlib import Path
src=Path("summit.rs").read_text()
assert hashlib.sha1(b'blob '+str(len(src.encode())).encode()+b'\0'+src.encode()).hexdigest()=='94d9f7beb9e53c5958038c229c136125e5f221ef'
def piece(a,b):return src[src.index(a):src.index(b,src.index(a))]
code='use std::f64::consts::PI;\ntype Frame=[u8;52];\n'+piece('fn bell(','fn register(')+piece('fn target(','fn warmth(')+piece('mod fusion {','#[cfg(test)]')
code=code.replace('pub(super) fn render(mut rows: Vec<Frame>)','pub(super) fn render(mut rows: Vec<Frame>, mode:u32)').replace('bake(&mut rows, &ed);','if mode&1!=0 {bake(&mut rows, &ed); }').replace('sculpt(&mut out);','if mode&2!=0 {sculpt(&mut out); }').replace('* ch[j].run(x)','* ch[j].run(x) * if mode&4!=0 {1.}else{0.}').replace('0.0020 *','(if mode&8!=0{0.0020}else{0.}) *').replace('0.0022 *','(if mode&8!=0{0.0022}else{0.}) *').replace('0.044 *','(if mode&8!=0{0.044}else{0.}) *')
code=code.rstrip()[:-1]+r"""
pub(super) fn scan(row:Frame) {
 let vg=grid::<28>(10800.);
 let g=|r:&Frame| gains(r,318.,0.,(50,50),&vg);
 let a=g(&row);
 for v in 0..=255 {
   let mut r=row;r[13]=v;
   let b=g(&r);
   assert_eq!(a.h,b.h); assert_eq!(a.a,b.a);
   for j in 0..14 {if j>1 {assert_eq!(a.c[j],b.c[j]);}}
 }
}
}
fn main(){
for f in [200.,318.,330.] {
 for vowel in ["a","i","u","e","o"] {
 let mut r=[0u8;52];set(&mut r,f);r[2]=128;r[32..40].fill(128);
 for(j,x)in grid::<28>(10800.).iter().enumerate(){r[4+j]=q(-18.+envelope(*x,target(vowel)));}
 if f==318.{fusion::scan(r);}
 let rows=vec![r;160];
 for mode in [0,8,12,14,15,11,13]{
 let pcm=fusion::render(rows.clone(),mode).unwrap();
 let save=|tag:&str,y:&[f32]|std::fs::write(format!("{vowel}{f}_{mode}{tag}"),y.iter().flat_map(|v|v.to_le_bytes()).collect::<Vec<u8>>()).unwrap();
 save("",&pcm);
 if f==318.&&[0,8,12,14,15,11].contains(&mode){
 let mut changed=rows.clone();
 for i in 0..160 {changed[i][13]=r[13].saturating_add(if (i/10)%2==0{0}else{16});}
 let y=fusion::render(changed,mode).unwrap();
 if mode==0||mode==8 {assert_eq!(pcm,y);}
 save("x",&y);
 }
 }
 }
}
}
"""
Path('probe.rs').write_text(code)
sp.run(['rustc','--edition=2021','-Awarnings','-O','probe.rs'],check=True)
sp.run(['./probe'],check=True)
