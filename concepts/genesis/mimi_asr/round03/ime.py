"""Optional non-neural reading-to-text baseline using a local Anthy 0.4 installation."""
import ctypes as c
from pathlib import Path
import os
import re
import tempfile
import sys


class Converter:
    def __init__(self, root):
        lib = root / 'usr/lib/x86_64-linux-gnu/libanthy.so.1'
        self.api = a = c.CDLL(str(lib))
        a.anthy_conf_override.argtypes = [c.c_char_p, c.c_char_p]
        a.anthy_conf_override.restype = None
        a.anthy_create_context.restype = c.c_void_p
        a.anthy_release_context.argtypes = [c.c_void_p]
        a.anthy_release_context.restype = None
        a.anthy_set_string.argtypes = [c.c_void_p, c.c_char_p]
        a.anthy_context_set_encoding.argtypes = [c.c_void_p,c.c_int]
        a.anthy_get_stat.argtypes = [c.c_void_p, c.POINTER(c.c_int)]
        a.anthy_get_segment.argtypes = [c.c_void_p, c.c_int, c.c_int, c.c_char_p, c.c_int]
        home=Path(os.environ['HOME'])
        conf=home/'anthy-conf'
        template=(root/'etc/anthy/anthy-conf').read_text()
        conf.write_text(template.replace('prefix /usr','prefix '+str(root/'usr')))
        a.anthy_conf_override(b'CONFFILE',bytes(conf))
        if a.anthy_init()!=0:
            raise RuntimeError('Anthy initialization failed')

    def __call__(self, text):
        return re.sub('[ぁ-ゖー]+',lambda m:self.segment(m.group()),text)

    def segment(self, kana):
        a=self.api
        ctx=a.anthy_create_context()
        if not ctx:
            raise RuntimeError('Could not create new context')
        try:
            if a.anthy_context_set_encoding(ctx,2)<0 or a.anthy_set_string(ctx,kana.encode())<0:
                raise ValueError('Anthy rejected kana')
            count=c.c_int()
            if a.anthy_get_stat(ctx,c.byref(count))<0:
                raise ValueError('Anthy failed to segment kana')
            parts=[]
            for i in range(count.value):
                result=c.create_string_buffer(8192)
                if a.anthy_get_segment(ctx,i,0,result,len(result))<0:
                    raise ValueError('Invalid segment')
                parts.append(result.value.decode())
            return ''.join(parts) or kana
        finally:
            a.anthy_release_context(ctx)


if __name__=='__main__':
    with tempfile.TemporaryDirectory() as home:
        os.environ['HOME']=home
        print(Converter(Path(sys.argv[1]).resolve())('きょおはいいてんきですね'))
