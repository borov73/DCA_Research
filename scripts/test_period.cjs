// node scripts/test_period.cjs reports/vision.html
const assert=require('node:assert/strict')
const fs=require('node:fs')
const simulate=require('node:vm').runInNewContext(fs.readFileSync(__dirname+'/period.js','utf8')+'\nsimulatePeriod')
const hour=t=>Date.parse(t+'T00:00Z')/3600000
const coin={
 events:[['2023-01-01 00:00','BUY',100],['2023-02-01 00:00','BUY',50],['2023-04-01 00:00','BUY',10]],
 highs:[['2023-01-10',129],['2023-02-01',60],['2023-02-15',70],['2023-03-05',90],['2023-04-01',11]].map(([d,h])=>[hour(d),h]),
 prices:[['2023-02-01 23:00',55],['2023-02-14 23:00',60],['2023-04-01 23:00',8]]
}
let all=simulate(coin,5,'2023-01-01','2023-04-01',false)
assert.equal(all.cycles.length,2)
assert.equal(all.cycles[0].n,2)
assert.equal(all.cycles[0].end,'2023-03-05 00:00')
assert.equal(all.cycles[0].gain,3)
assert.equal(all.cycles[1].hit,false)
assert.ok(Math.abs(all.cycles[1].gain+1)<1e-8)
const only=simulate(coin,5,'2023-01-01','2023-04-01',true)
assert.equal(only.skipped,1)
assert.equal(only.cycles.length,1)
assert.equal(simulate(coin,5,'2023-01-02','2023-02-15',true).cycles[0].end,'2023-02-15 00:00')
assert.equal(simulate(coin,5,'2023-01-02','2023-02-14',true).cycles.length,0)
assert.equal(simulate(coin,5,'2023-02-02','2023-03-30',false).cycles.length,0)
assert.equal(simulate(coin,5,'2023-02-01','2023-02-01',false).cycles[0].price,55)
if(process.argv[2]){
 const html=fs.readFileSync(process.argv[2],'utf8')
 const report=JSON.parse(html.split('const report=')[1].split('\nif(report)')[0])
 for(const c of report.rows){
  for(const closed of [true,false]){
   const result=simulate(c,1000,'2023-01-01',report.end.slice(0,10),closed)
   const sales=result.cycles.filter(r=>r.hit).map(r=>r.end)
   assert.equal(JSON.stringify(sales),JSON.stringify(c.events.filter(a=>a[1]==='SELL').map(a=>a[0])),c.s)
   assert.equal(result.cycles.reduce((n,r)=>n+r.n,0)+result.skipped,c.buys,c.s)
   assert.ok(Math.abs(result.cycles.reduce((n,r)=>n+r.gain,0)-(closed?c.realized:c.pnl))<1e-6,c.s)
  }
 }
 console.log(report.rows.length,'pairs verified')
}
