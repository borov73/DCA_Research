import argparse, csv, json, time, gzip, base64
import snapshot
from source import ROOT, START, stamp, sources, DATA

def low_index(bars):
    """First and successively lower closes between two potential purchases."""
    records = []
    floor = 0
    for t, (o, h, l, close, volume) in bars:
        if not volume:
            continue
        if t % 86400 == 0 and time.gmtime(t).tm_mday == 1:
            floor = float('inf')
        if close < floor:
            floor = close
            records.append([t // 3600, close])
    return records


def period_index(bars):
    """Keep the first touch of every attainable monthly threshold and daily marks."""
    daily = {}
    records = []
    month = None
    for t, (o, high, _, close, volume) in bars:
        if not volume:
            continue
        day = t // 86400
        if day not in daily:
            current = time.gmtime(t)[:2]
            if current != month:
                month, peak = current, 0
        # The target changes only at month boundaries. A lower high cannot
        # be the first crossing of a target that an earlier high missed.
        if high > peak:
            records.append([t // 3600, high])
            peak = high
        daily[day] = (t, close)
    return records, [[stamp(t), price] for t, price in daily.values()]


def simulate(bars, repeat, end, inactive, book):
    cash=qty=profit=avg=peak=dd=cost=0
    events=[]
    cycles=[]
    start=None
    last=None
    for t,(o,h,l,c,v) in bars:
        if not v: continue
        i=(t-START)//3600
        if last is not None and qty:
            for j in range(last+1,i): book[1][j]+=qty*close-cost
        last,close=i,c
        if t%86400==0 and stamp(t)[8:10]=='01' and (repeat or not cycles):
            if not qty:
                start=t
                peak=o
            cash+=1000
            cost+=1000
            qty+=1000/o
            avg=cost/qty
            events.append([stamp(t),'BUY',o,avg,cost])
            book[0][i]+=1000
        if not qty: continue
        target=avg*1.3
        if h>=target:
            profit+=cost*.3
            cycles.append([stamp(t),(t-start)/86400,cost//1000])
            events.append([stamp(t),'SELL',target,avg,cost])
            book[0][i+1]-=cost
            book[2][i]+=cost*.3
            qty=cost=0
        else:
            peak=max(peak,c)
            dd=min(dd,100*(c/peak-1))
            book[1][i]+=qty*c-cost
    value=qty*close if qty else 0
    if qty:
        for j in range(last+1,len(book[1])): book[1][j]+=value-cost
    mark=profit+value-cost
    return dict(first=events[0][0] if events else None,buys=cash//1000,cycles=len(cycles),
                invested=cash,avg=avg or None,tp=cycles[-1][0] if cycles else None,
                days=cycles[-1][1] if cycles else None,dd=dd,pnl=mark,roi=100*mark/cash if cash else None,
                state='Открыта' if qty else ('Закрыта' if cycles else 'Без входа'),
                realized=profit,unrealized=value-cost,value=value,zero=mark-(value if inactive else 0),
                events=events,history=cycles)

def write(path,rows):
    with path.open('w',encoding='utf-8-sig',newline='') as f:
        csv.writer(f).writerows(rows)

def main(sample, cached=False):
    name='sample' if sample else 'vision'
    out=ROOT/'results'/name
    out.mkdir(exist_ok=True,parents=True)
    end=1775001600 if sample else int(time.time()//3600)*3600
    caps={}
    reader=sources
    if not sample and not cached:
        from source import get
        try:
            products=json.loads(get('https://www.binance.com/bapi/asset/v2/public/asset-service/product/get-products?includeEtf=true'))
            caps={r['s']:r['cs'] for r in products['data'] if r['q']=='USDT' and r['cs'] and r['cs']>0}
        except Exception as e:
            print('Нет оценки капитализации',e)
    if cached:
        end=snapshot.cutoff()
        reader=snapshot.scan
        caps=snapshot.supplies()
    n=(end-START)//3600
    books=[[[0.]*(n+1),[0.]*n,[0.]*n] for _ in range(2)]
    issues={}
    coins={}
    trades=[['symbol','mode','UTC','side','price','average','cost']]
    try:
        for s,bars,status in reader(sample,end,issues):
            if not bars: continue
            print(s,len(bars),status,flush=True)
            data=[simulate(bars,m,end,status=='Неактивна',books[m]) for m in range(2)]
            for m,r in enumerate(data):
                trades.extend([[s,m+1,*e] for e in r['events']])
            highs,prices=period_index(bars)
            last_t,last_bar=next(((t,b) for t,b in reversed(bars) if b[4]),bars[-1])
            cap=round(caps[s]*last_bar[3]) if s in caps and status=='Торгуется' else None
            # The full hourly series is unpacked only for the selected symbol.
            hourly=''
            if bars:
                closes=[None]*((bars[-1][0]-bars[0][0])//3600+1)
                for t,b in bars: closes[(t-bars[0][0])//3600]=b[3] if b[4] else None
                hourly=base64.b64encode(gzip.compress(json.dumps(closes,separators=(',',':')).encode(),compresslevel=2,mtime=0)).decode()
            coins[s]=dict(status=status,mins=low_index(bars),highs=highs,prices=prices,modes=data,last=stamp(last_t),count=len(bars),
                          cap=cap,firstBar=bars[0][0],hourly=hourly,notes=issues.get(s,[]))
    except Exception as e:
        issues['catalog']=[str(e)]
        raise
    finally:
        write(out/'quality.csv',[['symbol','issue']]+[[s,a] for s in sorted(issues) for a in issues[s]])
    write(out/'missing.csv',[['symbol','reason']]+[[s,' | '.join(log)] for s,log in issues.items() if s not in coins and s!='exchangeInfo' and not any('До периода' in a for a in log)])
    if not coins: raise RuntimeError('No data')
    write(out/'orders.csv',trades)
    fields=list(next(iter(coins.values()))['modes'][0])[:-2]
    write(out/'coins.csv',[['symbol','market','last','hours','cap_USDT','mode',*fields]]+
          [[s,c['status'],c['last'],c['count'],c['cap'],m+1,*[r[k] for k in fields]] for s,c in coins.items() for m,r in enumerate(c['modes'])])
    series=[]
    for delta,floating,sales in books:
        cap=peak=profit=0
        points=[]
        for i in range(n):
            cap+=delta[i]
            peak=max(peak,cap)
            profit+=sales[i]
            if i%24==23 or i==n-1:
                points.append([stamp(START+i*3600),cap-sales[i]/.3,round(profit+floating[i],2)])
        series.append(dict(peak=peak,points=points))
    write(out/'coverage.csv',[['symbol','market','first_bar','last_trade','hours','quality']]+[
        [s,c['status'],stamp(c['firstBar']),c['last'],c['count'],' | '.join(c['notes'])] for s,c in coins.items()])
    for m,ser in enumerate(series):
        assert abs(sum(c['modes'][m]['pnl'] for c in coins.values())-ser['points'][-1][-1])<.01
        assert abs(sum(c['modes'][m]['invested']-c['modes'][m]['realized']/.3 for c in coins.values())-ser['points'][-1][1])<.01
    write(out/'daily.csv',[['UTC','capital_1','pnl_1','capital_2','pnl_2']]+[a+b[1:] for a,b in zip(series[0]['points'],series[1]['points'])])
    payload=dict(coins=coins,series=series,sample=sample,end=stamp(end-3600),
                 excluded=[s for s in issues if s not in coins and any('До периода' in a for a in issues[s])],missing=[s for s in issues if s not in coins and not any('До периода' in a for a in issues[s])],issues=sum(bool(issues[s]) for s in coins))
    from simple import render
    html=render(payload)
    (ROOT/'reports').mkdir(exist_ok=True)
    (ROOT/'reports'/f'{name}.html').write_text(html)

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--sample',action='store_true')
    p.add_argument('--snapshot',action='store_true')
    args=p.parse_args()
    main(args.sample,args.snapshot and not args.sample)
    if not args.sample:
        from verify import verify
        verify()
