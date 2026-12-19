// All monthly opens with trades are BUY events in the repeat strategy.
// Restart from zero. Never reuse the old averages or SELL signals.
function simulatePeriod(coin, contribution, from, until, completedOnly) {
  const hour = t => Date.parse(t.replace(' ', 'T')+'Z') / 3600000
  const stamp = h => new Date(h*3600000).toISOString().slice(0,16).replace('T',' ')
  const cycles = []
  let qty=0, n=0, start, avg, target, k=0
  function finish(end, price, hit) {
    const cost=n*contribution
    const gain=cost*(hit ? 0.3 : price/avg-1)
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
    target=avg*1.3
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
  return {cycles,skipped:n}
}
