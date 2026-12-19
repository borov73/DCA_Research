// All monthly opens with trades are BUY events in the repeat strategy.
// Restart from zero. Never reuse the old averages or SELL signals.
function simulatePeriod(coin, contribution, from, until, completedOnly, tp=30) {
  const hour = t => Date.parse(t.replace(' ', 'T')+'Z') / 3600000
  const stamp = h => new Date(h*3600000).toISOString().slice(0,16).replace('T',' ')
  const cycles = [], trades = []
  let qty=0, n=0, start, avg, target, k=0
  function finish(end, price, hit) {
    const cost=n*contribution
    const gain=cost*(hit ? tp/100 : price/avg-1)
    if(hit)trades.push([end,"SELL",price,avg,cost])
    cycles.push({start,end,n,cost,avg,price,gain,hit,days:(hour(end)-hour(start))/24})
    n=qty=0
  }
  const opens=coin.events.filter(([t,side])=>side==='BUY' && t.slice(0,10)>=from && t.slice(0,10)<=until)
  const cutoff=hour(until+' 00:00')+24
  for(let i=0;i<opens.length;i++){
    const [t,,open]=opens[i]
    if(!n)start=t
    // Normalise to the Python backtest lot so floating point ties agree.
    qty+=1000/open
    avg=1000*(++n)/qty
    trades.push([t,"BUY",open,avg,n*contribution])
    target=avg*(1+tp/100)
    const first=hour(t)
    // Keep checking highs even when a missing monthly open skips a buy.
    const stop=i+1<opens.length?hour(opens[i+1][0]):cutoff
    while(k<coin.highs.length && coin.highs[k][0]<first)k++
    while(k<coin.highs.length && coin.highs[k][0]<stop){
      const [h,high]=coin.highs[k++]
      if(high>=target){finish(stamp(h),target,true); break}
    }
  }
  if(n&&!completedOnly){
    const [t,price]=coin.prices.findLast(([time])=>time.slice(0,10)<=until)
    finish(t,price,false)
  }
  if(completedOnly && n)trades.splice(-n)
  // Check closes only while invested. A sale precedes its hour's close.
  const lows=coin.mins||[]
  let j=0, worst=0, units=0, invested=0
  for(let i=0;i<trades.length;i++){
    const [time,side,price,mean]=trades[i]
    if(side!=='BUY')continue
    units+=contribution/price
    invested+=contribution
    const begin=hour(time), end=i+1<trades.length?hour(trades[i+1][0]):cutoff
    while(j<lows.length && lows[j][0]<begin)j++
    while(j<lows.length && lows[j][0]<end)worst=Math.min(worst,lows[j++][1]/mean-1)
  }
  const mark=coin.prices.findLast(([time])=>time.slice(0,10)<=until)
  const hold=completedOnly||!units||!mark?null:units*mark[1]-invested
  return {cycles,skipped:n,trades,worst:worst*100,hold}
}


// All buys at the opening of an hour precede fills at its high.
// Proceeds remain in a shared cash balance for later purchases.
function capitalRequired(orders,tp){
  let deployed=0,peak=0,cash=0,funding=0
  const sorted=[...orders].sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:(a[1]==='SELL')-(b[1]==='SELL'))
  for(const [,side,amount] of sorted){
    if(side==='BUY'){
      deployed+=amount
      peak=Math.max(peak,deployed)
      funding+=Math.max(0,amount-cash)
      cash=Math.max(0,cash-amount)
    }else{
      deployed-=amount
      cash+=amount*(1+tp/100)
    }
  }
  return {peak,funding}
}
function cashFlows(trades,amount){
  return trades.map(([t,side,,,cost])=>[t,side,side==='BUY'?amount:cost])
}
