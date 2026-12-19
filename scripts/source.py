import ssl
import csv, io, json, zipfile, time, math
from datetime import datetime, UTC
from pathlib import Path
from urllib.request import urlopen
from urllib.parse import urlencode, quote
from xml.etree import ElementTree as ET
from concurrent.futures import ThreadPoolExecutor

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT/'data'
START = 1672531200
API = 'https://data-api.binance.vision/api/v3/'
S3 = 'https://s3-ap-northeast-1.amazonaws.com/data.binance.vision'
BASE = 'https://data.binance.vision/'
def stamp(t):
    return datetime.fromtimestamp(t,UTC).strftime('%Y-%m-%d %H:%M')

# The python.org build on macOS may have no default CA bundle.
TLS = ssl.create_default_context()
if not TLS.get_ca_certs() and Path('/etc/ssl/cert.pem').is_file():
    TLS.load_verify_locations(cafile='/etc/ssl/cert.pem')

def get(url):
    for i in range(3):
        try:
            with urlopen(url, timeout=35, context=TLS) as f:
                return f.read()
        except OSError:
            if i==2: raise
            time.sleep(2**i)

def listing(prefix, folders=False):
    params=dict(prefix=prefix,delimiter='/')
    while True:
        doc=ET.fromstring(get(S3+'?'+urlencode(params)))
        keys=[x.text for x in doc.findall('{*}Contents/{*}Key')]
        dirs=[x.text for x in doc.findall('{*}CommonPrefixes/{*}Prefix')]
        yield from (dirs if folders else keys)
        if doc.findtext('{*}IsTruncated')!='true': break
        params['marker']=doc.findtext('{*}NextMarker') or max(keys+dirs)

def archive(key):
    path=ROOT/key
    if not path.exists():
        blob=get(BASE+quote(key))
        with zipfile.ZipFile(io.BytesIO(blob)) as z:
            if z.testzip(): raise ValueError(key)
        path.parent.mkdir(parents=True,exist_ok=True)
        tmp=path.with_suffix('.tmp')
        tmp.write_bytes(blob)
        tmp.replace(path)
    with zipfile.ZipFile(path) as z:
        yield from csv.reader(io.StringIO(z.read(z.namelist()[0]).decode()))

def validate(rows,end,log):
    out={}
    for row in rows:
        try:
            raw=row[0]
            if 'T' in str(raw):
                t=datetime.fromisoformat(raw).timestamp()
            else:
                t=int(raw)/(1e6 if int(raw)>=10**15 else 1000)
            if t%3600: raise ValueError('timestamp')
            t=int(t)
            if not START<=t<end: continue
            o,h,l,c,v=map(float,row[1:6])
            if not (all(map(math.isfinite,(o,h,l,c,v))) and 0<l<=min(o,c)<=max(o,c)<=h and v>=0):
                raise ValueError('OHLCV')
            if t in out: log.append('duplicate '+stamp(t))
            else: out[t]=(o,h,l,c,v)
        except (ValueError,IndexError,OverflowError) as e:
            log.append(f'invalid {row[:1]} {e}')
    prev=None
    for t in sorted(out):
        if prev and t-prev>3600: log.append(f'gap {stamp(prev+3600)} {(t-prev)//3600-1}h')
        prev=t
    return sorted(out.items())

def sources(sample,end,issues):
    if sample:
        for path in sorted((DATA/'sample').glob('*.csv')):
            s=path.name.split('_')[0]+'USDT'
            with path.open() as f:
                rows=csv.reader(f)
                next(rows)
                yield s,validate(rows,end,issues.setdefault(s,[])),'Выборка'
        return
    periods=['monthly','daily']
    universe=set()
    for period in periods:
        print(f'Получаю каталог Binance Spot ({period})…', flush=True)
        universe.update(x.split('/')[-2] for x in listing(f'data/spot/{period}/klines/',True) if x.endswith('USDT/'))
    if not universe: raise RuntimeError('Empty catalog')
    (DATA/'catalog.txt').write_text('\n'.join(sorted(universe)))
    try:
        active={x['symbol'] for x in json.loads(get(API+'exchangeInfo'))['symbols'] if x['status']=='TRADING'}
    except Exception as e:
        issues['exchangeInfo']=[str(e)]
        active=None
    if active:
        universe.update(s for s in active if s.endswith('USDT'))
    def load(s):
        log=issues.setdefault(s,[])
        rows=[]
        months=set()
        for period in periods:
            try:
                for key in listing(f'data/spot/{period}/klines/{s}/1h/'):
                    if not key.endswith('.zip'): continue
                    d=key.split('-1h-')[-1][:-4]
                    if d<'2023-01' or d[:7] in months or d>stamp(end)[:10]: continue
                    try:
                        rows.extend(archive(key))
                        if period=='monthly': months.add(d)
                    except Exception as e: log.append(f'{key} {e}')
            except Exception as e: log.append(f'{period} {e}')
        bars=validate(rows,end,log)
        status='Неизвестно' if active is None else ('Торгуется' if s in active else 'Неактивна')
        if active and s in active:
            start=bars[-1][0]+3600 if bars else START
            if start<end:
                try:
                    while start<end:
                        tail=json.loads(get(API+'klines?'+urlencode(dict(symbol=s,interval='1h',startTime=start*1000,endTime=end*1000-1,limit=1000))))
                        if not tail: break
                        extra=validate(tail,end,log)
                        if not extra or extra[-1][0]<start: break
                        if extra[0][0]>start and bars: log.append('gap API '+stamp(start))
                        bars.extend(extra)
                        start=extra[-1][0]+3600
                        time.sleep(.15)
                except Exception as e: log.append('API '+str(e))
            if not bars or bars[-1][0]<end-3600: log.append('missing latest hours')
        if not bars: log.append('Нет свечей за период, возможен уход до 2023')
        return s,bars,status
    with ThreadPoolExecutor(6) as pool:
        symbols=sorted(universe)
        for i in range(0,len(symbols),12):
            print(f'Обработано {i} из {len(symbols)} пар. Загружаю следующую группу…', flush=True)
            yield from pool.map(load,symbols[i:i+12])
