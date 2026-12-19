from source import *
import urllib3
pool=urllib3.PoolManager(maxsize=36,ssl_context=TLS,timeout=22,retries=False)
def fetch(url):
    for i in range(4):
        try:
            r=pool.request('GET',url)
            if r.status!=200: raise OSError(r.status)
            return r.data
        except Exception:
            if i==3: raise
            time.sleep(2**i)
import source
source.get=fetch
def keys(s):
    try:
        return [k for k in listing(f'data/spot/monthly/klines/{s}/1h/') if k.endswith('.zip') and k.split('-1h-')[-1]>='2023-01']
    except Exception as e:
        print(s,e,flush=True)
        return []
def save(k):
    try:
        if not (ROOT/k).exists(): next(archive(k))
    except Exception as e: print(k,e,flush=True)
if __name__=='__main__':
    with ThreadPoolExecutor(32) as p:
        universe=set()
        for period in ['monthly','daily']:
            universe.update(x.split('/')[-2] for x in listing(f'data/spot/{period}/klines/',True) if x.endswith('USDT/'))
        (DATA/'catalog.txt').write_text('\n'.join(sorted(universe)))
        print(len(universe),flush=True)
        files=[]
        for a in p.map(keys,sorted(universe)):
            files.extend(a)
        (DATA/'monthly.txt').write_text('\n'.join(files))
        print(len(files),flush=True)
        for i,_ in enumerate(p.map(save,files)):
            if i%500==0: print(i,stamp(time.time()),flush=True)
