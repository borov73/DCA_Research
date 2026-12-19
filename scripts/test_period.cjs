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
assert.equal(only.trades.length,3)
assert.equal(only.trades.at(-1)[1],'SELL')
assert.equal(all.trades.at(-1)[1],'BUY')
assert.equal(all.trades.at(-1)[3],10)
const fresh=simulate(coin,17.25,'2023-01-02','2023-02-15',true)
assert.equal(fresh.trades.length,2)
assert.equal(fresh.trades[0][3],50)
assert.equal(fresh.trades[1][2],65)
assert.equal(fresh.trades[1][4],17.25)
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
   const included=c.events.slice(0,c.events.length-result.skipped)
   assert.equal(JSON.stringify(result.trades),JSON.stringify(included),c.s)
   const sales=result.cycles.filter(r=>r.hit).map(r=>r.end)
   assert.equal(JSON.stringify(sales),JSON.stringify(c.events.filter(a=>a[1]==='SELL').map(a=>a[0])),c.s)
   assert.equal(result.cycles.reduce((n,r)=>n+r.n,0)+result.skipped,c.buys,c.s)
   assert.ok(Math.abs(result.cycles.reduce((n,r)=>n+r.gain,0)-(closed?c.realized:c.pnl))<1e-6,c.s)
  }
 }
 console.log(report.rows.length,'pairs verified')
}

// Both types of capital count purchases before sales during the same hour.
const capital=require('node:vm').runInNewContext(fs.readFileSync(__dirname+'/period.js','utf8')+'\ncapitalRequired')
const flows=[['a','BUY',100],['b','SELL',100],['b','BUY',50],['c','BUY',150]]
assert.equal(capital(flows,30).peak,200)
assert.equal(capital(flows,30).funding,170)
const fixture={...coin,mins:[[hour('2023-01-01'),80],[hour('2023-02-01'),50],[hour('2023-03-05'),1],[hour('2023-04-01'),8]]}
const full=simulate(fixture,100,'2023-01-01','2023-04-01',false,30)
assert(Math.abs(full.worst+25)<1e-8)
assert.equal(full.hold,-196)
assert.equal(simulate(fixture,100,'2023-01-01','2023-04-01',true,30).hold,null)
for(const pct of [10,20,30,40,50,100]){
 const test={events:[['2023-01-01 00:00','BUY',10]],prices:[['2023-01-01 23:00',9]],highs:[[hour('2023-01-01'),21]]}
 const scenario=simulate(test,12.5,'2023-01-01','2023-01-01',false,pct)
 assert.equal(scenario.cycles[0].gain,12.5*(pct/100))
 assert.equal(scenario.trades[1][2],10*(1+pct/100))
}
