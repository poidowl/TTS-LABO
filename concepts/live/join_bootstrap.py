"""Paired line bootstrap with CUDA BLAS. No model load or persistent device buffer."""
import ctypes as ct
import ctypes.util
import json, subprocess
import numpy as np

def run_gpu(delta):
    free=int(subprocess.check_output(['nvidia-smi','--id=0','--query-gpu=memory.free','--format=csv,noheader,nounits'],timeout=4))
    if free<640:raise RuntimeError('free MiB '+str(free))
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
        w=np.empty((500,n),dtype='f')
        y=np.empty((len(w),k),dtype='f')
        a,b,c=map(alloc,(d,w,y))
        upload(d,a)
        gen=np.random.default_rng(10293)
        alpha=ct.c_float(1/n)
        beta=ct.c_float(0)
        out=[]
        for i in range(200):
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

def run_metal(delta):
    import tempfile
    from pathlib import Path
    d=np.ascontiguousarray(delta.reshape(len(delta),-1),dtype='f')
    n,k=d.shape
    gen=np.random.default_rng(10293)
    w=gen.multinomial(n,np.full(n,1/n),size=100000).astype('f')
    with tempfile.TemporaryDirectory() as folder:
        src=Path(folder)/'bootstrap.swift'
        src.write_text("""
import Foundation
import Metal
let n=Int(CommandLine.arguments[1])!, k=Int(CommandLine.arguments[2])!
let device=MTLCreateSystemDefaultDevice()!
let shader = \"\"\"
#include <metal_stdlib>
using namespace metal;
kernel void bootstrap(device const float *x [[buffer(0)]], device float *outp [[buffer(1)]], uint j [[thread_position_in_grid]]) {
    const uint N=\\(n), K=\\(k);
    if(j>=100000*K) return;
    float acc=0;
    for(uint i=0;i<N;i++) acc+=x[i*K+j%K]*x[N*K+(j/K)*N+i];
    outp[j]=acc/float(N);
}
\"\"\"
let lib=try device.makeLibrary(source:shader, options:nil)
let pipeline=try device.makeComputePipelineState(function:lib.makeFunction(name:"bootstrap")!)
let data=FileHandle.standardInput.readDataToEndOfFile()
precondition(data.count==4*n*(k+100000))
let input=data.withUnsafeBytes { (p: UnsafeRawBufferPointer) in device.makeBuffer(bytes:p.baseAddress!,length:data.count,options:.storageModeShared)! }
let output=device.makeBuffer(length:400000*k,options:.storageModeShared)!
let queue=device.makeCommandQueue()!
let cmd=queue.makeCommandBuffer()!
let enc=cmd.makeComputeCommandEncoder()!
enc.setComputePipelineState(pipeline)
enc.setBuffer(input,offset:0,index:0)
enc.setBuffer(output,offset:0,index:1)
enc.dispatchThreadgroups(MTLSize(width:(100000*k+63)/64,height:1,depth:1),threadsPerThreadgroup:MTLSize(width:64,height:1,depth:1))
enc.endEncoding()
cmd.commit()
cmd.waitUntilCompleted()
precondition(cmd.status == .completed)
FileHandle.standardOutput.write(Data(bytes:output.contents(),count:400000*k))
""")
        r=subprocess.run(['swift',str(src),str(n),str(k)],input=d.tobytes()+w.tobytes(),
                         capture_output=True,timeout=90)
        if r.returncode:raise RuntimeError('swift '+str(r.returncode)+' '+str(r.stderr.count(b'error:')))
    y=np.frombuffer(r.stdout,dtype='f').reshape(len(w),k)
    if not np.allclose(y,w@d/n,atol=1e-6):raise ValueError('CPU comparison')
    means=y.reshape(-1,*delta.shape[1:])
    print(json.dumps(dict(metal=len(means),negative=(means<0).mean(0).round(3).tolist(),
        all_negative=(means<0).all(2).mean(0).round(3).tolist())))
