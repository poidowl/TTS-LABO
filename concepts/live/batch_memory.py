"""Local single-worker memory probe, aggregate MiB only."""
import sys, json, subprocess, os, resource, time
import maxi2 as mx

def sample():
    rows=subprocess.check_output(['ps','-axo','pid=,ppid=,rss=,comm='],text=True)
    tree={}
    engine=set()
    for row in rows.splitlines():
        fields=row.split(None,3)
        if len(fields)!=4: continue
        pid,parent,rss=map(int,fields[:3])
        tree[pid]=(parent,rss)
        if 'voicevox' in fields[3].lower() or fields[3].endswith('run_cpu'):
            engine.add(pid)
    def total(group):
        while True:
            more={p for p,(parent,_) in tree.items() if parent in group}-group
            if not more: break
            group.update(more)
        return sum(tree[p][1] for p in group if p in tree)/1024
    worker=total({os.getpid()})
    server=total(engine)
    return worker,server,worker+server

if __name__=='__main__':
    import join_batch, threading
    peak=list(sample())
    stop=threading.Event()
    def watch():
        while not stop.wait(.5):
            peak[:]=map(max,peak,sample())
    thread=threading.Thread(target=watch,daemon=True)
    thread.start()
    try:
        join_batch.run(*map(int,sys.argv[1:]))
    finally:
        stop.set()
        thread.join()
    print(json.dumps(dict(sampled_mib=list(map(round,peak)),self_peak_mib=round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/(1048576 if sys.platform=='darwin' else 1024)))))

