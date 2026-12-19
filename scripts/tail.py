from fetch import fetch,save
from source import *
def update():
    info=json.loads((DATA/'exchange.json').read_text())
    end=info['serverTime']//3600000*3600
    prefix=stamp(end)[:7]
    start=int(datetime.fromisoformat(prefix+'-01T00:00:00+00:00').timestamp())
    active={s['symbol'] for s in info['symbols'] if s['status']=='TRADING' and s['quoteAsset']=='USDT'}
    folder=DATA/'tail'/str(end)
    folder.mkdir(parents=True,exist_ok=True)
    def load(s):
        path=folder/(s+'.json')
        if path.exists(): return
        try:
            if s in active:
                url=API+'klines?'+urlencode(dict(symbol=s,interval='1h',startTime=start*1000,endTime=end*1000-1,limit=1000))
                rows=json.loads(fetch(url))
                assert isinstance(rows,list)
            else:
                root=f'data/spot/daily/klines/{s}/1h/'
                doc=ET.fromstring(fetch(S3+'?'+urlencode(dict(prefix=root,marker=root+s+'-1h-'+prefix))))
                rows=[]
                for x in doc.findall('{*}Contents/{*}Key'):
                    if x.text.endswith('.zip'): rows.extend(archive(x.text))
            path.write_text(json.dumps(rows))
        except Exception as e: print(s,e,flush=True)
    with ThreadPoolExecutor(8) as p:
        list(p.map(load,sorted(set((DATA/'catalog.txt').read_text().split())|active)))
if __name__=='__main__': update()
