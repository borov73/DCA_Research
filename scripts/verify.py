"""Recompute trade checks from raw ZIPs and reconcile portfolio totals."""
import csv,json,math,statistics
from collections import defaultdict, Counter
from source import ROOT,DATA,archive,stamp,START
def records(name):
    with (ROOT/'results'/'vision'/name).open(encoding='utf-8-sig') as f:
        return list(csv.DictReader(f))

def verify():
    orders=records('orders.csv')
    coins=records('coins.csv')
    daily=records('daily.csv')
    by=defaultdict(list)
    for o in orders: by[o['symbol'],o['mode']].append(o)
    results=[]
    for mode in ('1','2'):
        rows=[r for r in coins if r['mode']==mode]
        buys=[r for r in rows if int(r['buys'])]
        hits=[r for r in buys if int(r['cycles'])]
        total=lambda k:sum(float(r[k]) for r in rows)
        inactive=[r for r in rows if r['market']=='Неактивна']
        events=defaultdict(lambda:[0,0])
        days=[]
        from datetime import datetime
        for r in rows:
            qty=cost=completed=0
            for o in by[r['symbol'],mode]:
                price=float(o['price'])
                if o['side']=='BUY':
                    assert o['UTC'][8:]=='01 00:00'
                    if cost==0: first=datetime.fromisoformat(o['UTC'])
                    cost+=1000
                    qty+=1000/price
                    events[o['UTC']][0]+=1000
                else:
                    assert math.isclose(price*qty,1.3*cost)
                    events[o['UTC']][1]+=cost
                    days.append((datetime.fromisoformat(o['UTC'])-first).total_seconds()/86400)
                    qty=cost=0
                    completed+=1
                if cost: assert math.isclose(cost/qty,float(o['average']))
            assert completed==int(r['cycles'])
            assert math.isclose(float(r['unrealized']),float(r['value'])-cost,abs_tol=1e-8)
            assert math.isclose(float(r['pnl']),float(r['realized'])+float(r['unrealized']),abs_tol=1e-8)
        peak=capital=0
        for t,(ib,ob) in sorted(events.items()):
            capital+=ib
            peak=max(peak,capital)
            capital-=ob
        assert abs(float(daily[-1]['pnl_'+mode])-total('pnl'))<.01
        assert capital==float(daily[-1]['capital_'+mode])
        results.append(dict(mode=mode,pairs=len(rows),entries=len(buys),hit=len(hits),hit_pct=100*len(hits)/len(buys),
            cycles=len(days),inactive=len(inactive),open=sum(r['state']=='Открыта' for r in rows),
            inactive_open=sum(r['state']=='Открыта' for r in inactive),
            inactive_value=sum(float(r['value']) for r in inactive),peak=peak,capital=capital,
            mean_days=statistics.mean(days),median_days=statistics.median(days),
            roi=100*total('pnl')/total('invested'),negative=sum(float(r['pnl'])<0 for r in rows),
            **{k:total(k) for k in ('invested','pnl','zero','realized','unrealized')}))
    for s in ['BTCUSDT','ETHUSDT','UNIUSDT','ADAUSDT','AAVEUSDT']:
        k=f'data/spot/monthly/klines/{s}/1h/{s}-1h-2023-01.zip'
        raw=list(archive(k))
        target=float(raw[0][1])*1.3
        first=next(r for r in raw if float(r[2])>=target)
        sale=by[s,'1'][1]
        assert sale['side']=='SELL' and stamp(int(first[0])//1000)==sale['UTC']
        print(s,raw[0][1],target,sale['UTC'],first[2])
    out=ROOT/'results'/'vision'/'summary.csv'
    with out.open('w',encoding='utf-8-sig') as f:
        w=csv.DictWriter(f,fieldnames=results[0])
        w.writeheader()
        w.writerows(results)
    print(json.dumps(results,indent=2))
if __name__=='__main__':verify()
