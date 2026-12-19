from fetch import *
def check(s):
    root=f'data/spot/daily/klines/{s}/1h/'
    doc=ET.fromstring(fetch(S3+'?'+urlencode(dict(prefix=root,marker=root+s+'-1h-2023',**{'max-keys':2}))))
    dates=[x.text for x in doc.findall('{*}Contents/{*}Key')]
    if not dates:
        doc=ET.fromstring(fetch(S3+'?'+urlencode(dict(prefix=root,**{'max-keys':2}))))
        dates=[x.text for x in doc.findall('{*}Contents/{*}Key')]
    return s,dates[:1]
if __name__=='__main__':
    missing=set((DATA/'catalog.txt').read_text().split())-{k.split('/')[4] for k in (DATA/'monthly.txt').read_text().split()}
    with ThreadPoolExecutor(8) as p:
        (DATA/'daily_check.json').write_text(json.dumps(dict(p.map(check,sorted(missing)))))
