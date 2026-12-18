"""Paired line bootstrap with CUDA BLAS. No model load or persistent device buffer."""
import ctypes as ct
import ctypes.util
import json, subprocess
import numpy as np

def run_gpu(delta):
    free=int(subprocess.check_output(['nvidia-smi','--id=0','--query-gpu=memory.free','--format=csv,noheader,nounits'],timeout=4))
    if free<640:raise RuntimeError('insufficient free VRAM')
    def lib(name):
        for path in [ctypes.util.find_library(name),'lib'+name+'.so.12','lib'+name+'.so.11','lib'+name+'.so']:
            if not path:continue
            try:return ct.CDLL(path)
            except OSError:pass
        raise RuntimeError(name+' not available')
    rt=lib('cudart')
    blas=lib('cublas')
    ptr=ct.c_void_p
    def check(rc):
        if rc:raise RuntimeError('CUDA status '+str(rc))
    h=ptr()
    check(blas.cublasCreate_v2(ct.byref(h)))
    buffers=[]
    def alloc(a):
        p=ptr()
        check(rt.cudaMalloc(ct.byref(p),ct.c_size_t(a.nbytes)))
        buffers.append(p)
        return p
    def upload(a,p):check(rt.cudaMemcpy(p,ptr(a.ctypes.data),ct.c_size_t(a.nbytes),1))
    try:
        n=len(delta)
        d=np.ascontiguousarray(delta.reshape(n,-1),dtype='f')
        k=d.shape[1]
        w=np.empty((2000,n),dtype='f')
        y=np.empty((len(w),k),dtype='f')
        a,b,c=map(alloc,(d,w,y))
        upload(d,a)
        gen=np.random.default_rng(10293)
        alpha=ct.c_float(1/n)
        beta=ct.c_float(0)
        out=[]
        for i in range(50):
            w[:]=gen.multinomial(n,np.full(n,1/n),size=len(w))
            upload(w,b)
            check(blas.cublasSgemm_v2(h,0,0,k,len(w),n,ct.byref(alpha),a,k,b,n,ct.byref(beta),c,k))
            check(rt.cudaMemcpy(ptr(y.ctypes.data),c,ct.c_size_t(y.nbytes),2))
            if not np.allclose(y[:8],w[:8]@d/n,atol=1e-6):raise ValueError('CPU comparison')
            out.append(y.copy())
        means=np.concatenate(out).reshape(-1,*delta.shape[1:])
        print(json.dumps(dict(cuda=len(means),negative=(means<0).mean(0).round(3).tolist(),
            all_negative=(means<0).all(2).mean(0).round(3).tolist())))
    finally:
        for p in buffers:rt.cudaFree(p)
        blas.cublasDestroy_v2(h)
