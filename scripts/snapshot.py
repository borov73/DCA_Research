"""Read an immutable set of archive keys and the matching API snapshot."""
from collections import defaultdict
from source import DATA, ROOT, stamp, validate, archive
import json

def read(name):
    return json.loads((DATA/name).read_text())

def cutoff():
    return read('exchange.json')['serverTime']//3600000*3600

def supplies():
    return {r['s']:r['cs'] for r in read('products.json')['data']
            if r['q']=='USDT' and r['cs'] and r['cs']>0}

def scan(sample,end,issues):
    active={r['symbol'] for r in read('exchange.json')['symbols']
            if r['quoteAsset']=='USDT' and r['status']=='TRADING'}
    symbols=set((DATA/'catalog.txt').read_text().split()) | active
    files=defaultdict(list)
    for k in (DATA/'monthly.txt').read_text().splitlines():
        files[k.split('/')[4]].append(k)
    daily=read('daily_check.json')
    for s in sorted(symbols):
        log=issues.setdefault(s,[])
        rows=[]
        for k in files[s]:
            if not (ROOT/k).is_file(): raise FileNotFoundError(k)
            rows.extend(archive(k))
        tail=read(f'tail/{end}/{s}.json')
        rows.extend(tail)
        bars=validate(rows,end,log)
        if not bars:
            if s=='USDSOLDUSDT':
                log.append('До периода • последний архив 1mo за 2020-06')
            elif daily.get(s) and daily[s][0][-14:-4]<'2023':
                log.append('До периода • дневные архивы заканчиваются до 2023')
            else:
                log.append('Нет свечей 1h за период, даты торгов не подтверждены')
        if s in active and (not bars or bars[-1][0]!=end-3600):
            log.append('Нет последнего часа, оценка по последней сделке')
        yield s,bars,'Торгуется' if s in active else 'Неактивна'
