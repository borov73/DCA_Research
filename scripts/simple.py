"""Build the single-list view from the same ledger as the CSV exports."""
from pathlib import Path
import json

TYPES = json.loads(Path(__file__).with_name('types.json').read_text())

def classify(symbol):
    return TYPES.get(symbol, 'other')

def render(payload):
    here=Path(__file__).parent
    icons=json.loads((here/'icons.json').read_text())
    rows=[]
    for symbol,c in payload['coins'].items():
        r=c['modes'][1]
        if not r['buys']: continue
        rows.append(dict(s=symbol,kind=classify(symbol),mins=c['mins'],logo=icons.get(symbol),active=c['status']!='Неактивна',
                         **{k:c.get(k) for k in ('cap','highs','prices','last','firstBar','hourly')},
                         **{k:r[k] for k in ('events','realized','pnl','unrealized','buys','cycles')}))
    rows.sort(key=lambda r: (-(r['cap'] or 0),r['s']))
    raw=json.dumps(dict(end=payload['end'],rows=rows),ensure_ascii=False,separators=(',',':')).replace('</','<\\/')
    return (here/'template.html').read_text().replace('/*INSIGHTS*/',(here/'insights.js').read_text()).replace('/*PERIOD*/',(here/'period.js').read_text()).replace('/*LIB*/',(here/'plotly.min.js').read_text()).replace('/*DATA*/null',raw)
