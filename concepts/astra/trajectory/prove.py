"""Run bridge.smt2 through the Z3 shared library."""
import ctypes as c
from ctypes.util import find_library
from pathlib import Path

lib=c.CDLL(find_library('z3') or 'libz3.so.4')
def fn(name,ret,*args):
    f=getattr(lib,'Z3_'+name)
    f.restype=ret
    f.argtypes=args
    return f

ptr=c.c_void_p
cfg=fn('mk_config',ptr)()
ctx=fn('mk_context',ptr,ptr)(cfg)
try:
    src=Path(__file__).with_name('bridge.smt2').read_bytes()
    out=fn('eval_smtlib2_string',c.c_char_p,ptr,c.c_char_p)(ctx,src)
    print(out.decode())
    if out.split()!=[b'unsat']*3:
        raise RuntimeError('Proof obligation unresolved')
finally:
    fn('del_context',None,ptr)(ctx)
    fn('del_config',None,ptr)(cfg)
