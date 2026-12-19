"""Publishable web variant of the standalone report. Only write into a clean folder."""
import base64
import hashlib
import json
from pathlib import Path
import sys


def build(html_file, out):
    out.mkdir(parents=True, exist_ok=True)
    if any(p.name != '.git' for p in out.iterdir()):
        raise ValueError('Choose an empty staging directory')
    html = html_file.read_text(encoding='utf-8')
    version = hashlib.sha256(html.encode()).hexdigest()[:12]
    assets = out / version
    assets.mkdir()
    prefix, data = html.split('const report=', 1)
    raw, script = data.split('\nif(report)', 1)
    report = json.loads(raw)
    for i, row in enumerate(report['rows']):
        if row.get('hourly'):
            (assets/f'{i}.bin').write_bytes(base64.b64decode(row['hourly'], validate=True))
            row['hourly'] = f'{version}/{i}.bin'
        if row.get('logo'):
            logo = row['logo']
            if not logo.startswith('data:image/png;base64,'):
                raise ValueError('Unexpected icon type')
            (assets/f'{i}.png').write_bytes(base64.b64decode(logo.split(',', 1)[1], validate=True))
            row['logo'] = f'{version}/{i}.png'
    head, lib = prefix.split('<script>', 1)
    lib, end = lib.split('</script>', 1)
    assert end.strip() == '<script>'
    (assets/'plotly.js').write_text(lib)
    (assets/'data.js').write_text('const report='+json.dumps(report,ensure_ascii=False,separators=(',',':'))+';')
    old = 'const bytes=Uint8Array.from(atob(c.hourly),v=>v.charCodeAt(0))'
    assert old in script
    script = script.replace(old, """const response=await fetch(c.hourly)
 if(!response.ok)throw Error('Missing hourly series')
 const bytes=await response.arrayBuffer()""")
    script = script.split('</script>')[0]
    (assets/'app.js').write_text("if(report)"+script)
    head = head.replace('<title>DCA · Монеты</title>', '<title>DCA Research · Binance Spot</title>')
    head = head.replace('../reports/vision.html','https://github.com/borov73/DCA_Research/releases/latest/download/vision.html')
    head = head.replace('Открыть готовый отчёт с данными →','Скачать HTML для работы офлайн ↓')
    head = head.replace('<main>',"""<main><div id="loading" role="status" style="padding:18px 0">Загружаем историю Binance Spot…</div>""")
    head = head.replace('<div class="toolbar">','<div id="app" hidden><div class="toolbar">')
    head = head.replace('</main>','</div></main>')
    assert 'id="app"' in head
    with (assets/'app.js').open('a') as f:
        f.write("\ndocument.getElementById('loading').remove();document.getElementById('app').hidden=false;\n")
    scripts=''.join(f'<script defer src="{version}/{name}.js"></script>\n' for name in ['plotly','data','app'])
    (out/'index.html').write_text(head+scripts+'</html>')
    (out/'.nojekyll').touch()
    print(version,len(report['rows']))


if __name__ == '__main__':
    build(Path(sys.argv[1]),Path(sys.argv[2]))
