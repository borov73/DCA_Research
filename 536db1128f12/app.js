if(report){
const $=id=>document.getElementById(id),fmt=(x,n=0)=>x.toLocaleString('ru-RU',{maximumFractionDigits:n}),signed=(x,n=2)=>(x>0?'+':'')+fmt(x,n),tone=x=>x<0?'neg':x>0?'pos':'',date=t=>t.slice(0,10).split('-').reverse().join('.')
const cap=v=>!v?'—':v>=1e9?fmt(v/1e9,2)+' млрд':fmt(v/1e6,2)+' млн'
const cols=[['s','Монета'],['cap','Капитализация'],['cost','Вложено'],['buys','Покупки'],['cycles','Продажи'],['pnl','Прибыль'],['roi','Доход, %']]
let cacheKey='',cache=new Map()
let topN=0,closed=false,key='cap',dir=-1,selected='',shown=[]
const readPrefs=()=>{try{return JSON.parse(localStorage.getItem('dca-controls')||'{}')||{}}catch{return {}}}
const prefs=readPrefs(),goals=[10,20,30,40,50,100]
let tp=goals.includes(prefs.tp)?prefs.tp:30
let amount=Number.isFinite(prefs.amount)&&prefs.amount>=.01?prefs.amount:1000
$('lot').value=amount
$('target').innerHTML=goals.map(n=>`<option value="${n}">+${n}%</option>`).join('')
$('target').value=tp
$('stable').checked=!!prefs.stable
$('stocks').checked=!!prefs.stocks
function saveControls(){
 try{localStorage.setItem('dca-controls',JSON.stringify({tp,amount,stable:$('stable').checked,stocks:$('stocks').checked}))}catch{}
}
function visible(c){
 return !(c.kind==='stable'&&$('stable').checked||c.kind==='stock'&&$('stocks').checked)
}
function updateLabels(){
 $('targetLabel').textContent='+'+tp+'%'
 $('type').lastElementChild.textContent='Только продажи +'+tp+'%'
 $('endMode').lastElementChild.textContent='До продажи +'+tp+'%'
}
const money=x=>'<b class="'+tone(x)+'">'+signed(x)+' USDT</b>'
function comparison(net,hold){
 if(hold==null)return ''
 const diff=net-hold
 return `<div class="compare"><span>Без продаж ${money(hold)}</span><span>Эффект продаж ${money(Math.abs(diff)<1e-8?0:diff)}</span></div>`
}
function summary(r,net,lot){
 const a=r.cycles,last=a.at(-1)
 if(!last)return ''
 const gap=last.avg/last.price-1
 const levels=last.hit?'':`<div class="distance">${gap>0?'До безубытка <b>'+signed(gap*100)+'%</b>':'Уже без убытка'}　·　До цели <b>${signed(((1+gap)*(1+tp/100)-1)*100)}%</b></div>`
 const closedDays=a.filter(z=>z.hit).map(z=>z.days).sort((a,b)=>a-b)
 const m=closedDays.length,mid=m?(closedDays[(m-1)>>1]+closedDays[m>>1])/2:null
 const capital=capitalRequired(cashFlows(r.trades,lot),tp)
 const metrics=[
 ['Медиана до цели',mid===null?'—':fmt(mid,1)+' дн.'],
 ['Самый долгий цикл',fmt(Math.max(...a.map(z=>z.days)),1)+' дн.'],
 ['Макс. покупок в цикле',Math.max(...a.map(z=>z.n))],
 ['Макс. убыток от средней',fmt(r.worst,2)+'%'],
 ['Пик вложений',fmt(capital.peak,2)],
 ['Нужно своих средств',fmt(capital.funding,2)]]
 return comparison(net,r.hold)+levels+`<details class="risk"><summary>Риск и капитал</summary><div class="metrics">${metrics.map(([label,val])=>'<span>'+label+'<b>'+val+'</b></span>').join('')}</div><p>Худшее отклонение от средней по часовым закрытиям. Медиана только по продажам. Свои средства — пополнения при повторном использовании выручки.</p></details>`
}
function strip(el,list,plot,open){
 const total=list.reduce((v,r)=>v+Math.max(1/24,r.days),0)
 const label=(r,j)=>'Цикл '+(j+1)+' · '+date(r.start)+' — '+date(r.end)+' · '+(r.days<1/24?'менее часа':fmt(r.days,1)+' дн.')+' · покупок '+r.n+' · вложено '+fmt(r.cost,2)+' · '+(r.hit?'продажа ':'оценка ')+signed(r.gain)+' USDT'
 el.innerHTML='<div class="track">'+list.map((r,j)=>`<button style="flex:${Math.max(1/24,r.days)/total} 1 0" class="${r.hit?'hit':r.gain<0?'under':'above'}" aria-label="${label(r,j)}"></button>`).join('')+'</div><div class="tip"></div>'
 const tip=el.lastElementChild
 const resetTip=()=>tip.textContent='Длина — срок цикла · зелёный — продажа'+(list.at(-1).hit?'':list.at(-1).gain<0?' · красный — убыток':' · янтарный — позиция в плюсе')+' · нажмите для масштаба'
 resetTip()
 const buttons=[...el.querySelectorAll('button')]
 buttons.forEach((b,j)=>{
  b.onmouseenter=b.onfocus=()=>tip.textContent=label(list[j],j)
  b.onmouseleave=b.onblur=resetTip
  b.onclick=async()=>{
   const r=list[j],start=Date.parse(r.start.replace(' ','T')+'Z'),end=Date.parse(r.end.replace(' ','T')+'Z')
   const zoom=b.classList.contains('zoom')
   buttons.forEach(x=>x.classList.remove('zoom'))
   if(!zoom)b.classList.add('zoom')
   const pad=Math.max(3600000,(end-start)*.04)
   const iso=t=>new Date(t).toISOString().slice(0,19).replace('T',' ')
   const node=plot()
   node.pendingZoom=zoom?{'xaxis.autorange':true,'yaxis.autorange':true}:{'xaxis.range':[iso(start-pad),iso(end+pad)],'xaxis.autorange':false}
   open()
   if(node.data)await applyZoom(node)
   if(node.isConnected)node.scrollIntoView({block:'nearest'})
  }
 })
}
async function applyZoom(node){
 if(!node.pendingZoom)return
 const patch=node.pendingZoom
 node.pendingZoom=null
 if(patch['xaxis.range']){
  const [a,b]=patch['xaxis.range']
  let low=Infinity,high=-Infinity
  for(const line of node.data)line.x.forEach((t,i)=>{
   const y=line.y[i]
   if(y!=null&&t+':00'>=a&&t+':00'<=b){low=Math.min(low,y);high=Math.max(high,y)}
  })
  if(low<=high){
   const pad=Math.max((high-low)*.08,high*.001)
   patch['yaxis.range']=[low-pad,high+pad];patch['yaxis.autorange']=false
  }
 }
 await Plotly.relayout(node,patch)
}

updateLabels()
$('fallback').remove()
$('mark').textContent='Итог на '+date(report.end)
$('top').innerHTML=[0,10,20,50,100].map(n=>'<button value="'+n+'">'+(n?'Топ '+n:'Все')+'</button>').join('')
for(const b of $('top').children)b.onclick=()=>{topN=+b.value;key='cap';dir=-1;reset()}
;[...$('type').children].forEach((b,i)=>b.onclick=()=>{closed=!!i;reset()})
$('search').oninput=reset
function reset(){selected='';draw()}
function draw(){
 clearChart()
 for(const b of $('top').children)b.classList.toggle('selected',+b.value===topN)
 ;[...$('type').children].forEach((b,i)=>b.classList.toggle('selected',!!i===closed))
 const q=$('search').value.trim().toUpperCase()
 const config=[tp,amount,closed].join('/')
 if(config!==cacheKey){cache.clear();cacheKey=config}
 let list=report.rows.filter(visible)
 if(topN)list=list.filter(c=>c.cap).slice(0,topN)
 const matched=list.map((c,i)=>({...c,rank:i+1})).filter(c=>c.s.includes(q))
 shown=matched.map(c=>{
 if(!cache.has(c.s))cache.set(c.s,simulatePeriod(c,amount,minDate,maxDate,closed,tp))
 const r=cache.get(c.s)
 const buys=c.buys-r.skipped,cost=buys*amount
 const hits=r.cycles.filter(z=>z.hit)
 const pnl=r.cycles.reduce((v,z)=>v+z.gain,0)
 const realized=hits.reduce((v,z)=>v+z.gain,0)
 return {...c,model:r,buys,pnl,cost,roi:cost?pnl/cost*100:null,cycles:hits.length,realized,unrealized:pnl-realized}
 })
 shown.sort((a,b)=>a[key]==null?+(b[key]!=null):b[key]==null?-1:dir*((a[key]>b[key])-(a[key]<b[key])))
 $('labels').innerHTML=cols.map(([k,t])=>'<th class="'+k+'"><button>'+t+(k===key?(dir>0?' ↑':' ↓'):'')+'</button></th>').join('')+'<th class="arrow"></th>'
 ;[...$('labels').querySelectorAll('button')].forEach((b,i)=>b.onclick=()=>{let k=cols[i][0];dir=k===key?-dir:k==='s'?1:-1;key=k;reset()})
 $('meta').textContent='Монет — '+shown.length+'  ·  Галочка — в портфель. Тикер — график. '+(closed?'Только завершённые циклы.':'Остаток оценён по последней цене, включая неактивные пары.')
 $('empty').hidden=!!shown.length
 $('rows').innerHTML=shown.map(c=>{
 let s=c.s.slice(0,-4),ico=c.logo?'<img loading="lazy" alt="" src="'+c.logo+'">':'<span class="logo">'+s[0]+'</span>'
 return '<tr class="item"><td><div class="pick">'+check(c.s)+'<button class="coin"><span class="num">'+c.rank+'</span>'+ico+s+'</button></div></td><td class="cap">'+cap(c.cap)+'</td>'+(c.buys?'<td class="cost">'+fmt(c.cost)+'</td><td class="buys">'+c.buys+'</td><td>'+c.cycles+'</td><td class="gain '+tone(c.pnl)+'">'+signed(c.pnl)+'</td><td class="'+tone(c.roi)+'">'+signed(c.roi)+'%</td>':'<td colspan="5" class="noSale">Нет продаж</td>')+'<td class="arrow">⌄</td></tr>'
 }).join('')
 ;[...$('rows').rows].forEach((tr,i)=>tr.onclick=ev=>{if(!ev.target.matches('input'))expand(tr,shown[i])})
 winners()
}
function clearChart(){
 if($('plot'))Plotly.purge('plot')
 $('panel')?.remove()
 const old=document.querySelector('tr.open')
 if(old){old.classList.remove('open');old.lastChild.textContent='⌄'}
}
async function expand(tr,c){
 clearChart()
 if(selected===c.s){selected='';return}
 selected=c.s
 tr.classList.add('open');tr.lastChild.textContent='⌃'
 const e=c.model.trades
 const tail=e.at(-1)?.[1]==='BUY'
 const note=!e.length?'Нет закрытых циклов за этот период.':tail?'Продажи '+signed(c.realized)+' USDT　·　Остаток на '+date(c.last)+' '+signed(c.unrealized)+' USDT':'Прибыль от продаж '+signed(c.realized)+' USDT'
 tr.insertAdjacentHTML('afterend','<tr class="panel" id="panel"><td colspan="8"><div class="info"><strong>'+c.s.slice(0,-4)+' / USDT</strong><span>'+note+'</span><button id="close" aria-label="Закрыть график">✕</button></div><div id="compareCoin"></div><div id="ribbon" class="ribbon"></div><div id="plot"></div><p>'+(c.active?'':'Пара неактивна. Последняя цена от '+date(c.last)+'. ' )+'Продажа по цели при касании максимумом часа. Линия цены показывает закрытия. Время UTC.</p></td></tr>')
 $('close').onclick=()=>tr.click()
 if(tr.getBoundingClientRect().top>innerHeight*.28||tr.getBoundingClientRect().top<44){tr.style.scrollMarginTop='54px';tr.scrollIntoView({block:'start'})}
 $('compareCoin').innerHTML=summary(c.model,c.pnl,amount)
 if(e.length)strip($('ribbon'),c.model.cycles,()=>$('plot'),()=>{})
 return drawTrades($('plot'),c,e,amount,'',closed&&e.length?e.at(-1)[0]:c.last)
}
async function drawTrades(node,c,e,amount,from,to){
 const token=Symbol()
 node.ticket=token
 const stale=()=>!node.isConnected||node.ticket!==token
 const tail=e.at(-1)?.[1]==='BUY'
 let p=c.prices.filter(([t])=>t>=from&&t<=to)
 if(c.hourly&&window.DecompressionStream){
 try{
 const response=await fetch(c.hourly)
 if(!response.ok)throw Error('Missing hourly series')
 const bytes=await response.arrayBuffer()
 const vals=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json()
 if(stale())return
 const offset=t=>Math.round((Date.parse(t.replace(' ','T')+'Z')/1000-c.firstBar)/3600)
 const left=from?Math.max(0,offset(from)):0
 const right=Math.min(vals.length,offset(to)+1)
 p=vals.slice(left,Math.max(left,right)).map((v,i)=>[new Date(1000*(c.firstBar+3600*(i+left))).toISOString().slice(0,16).replace('T',' '),v])
 }catch{}
 }
 if(stale())return
 let traces=[{x:p.map(a=>a[0]),y:p.map(a=>a[1]),mode:p.length===1?'markers':'lines',line:{color:'#5676aa',width:1.35},name:'Цена',hovertemplate:'%{x}<br>%{y:.8~g} USDT<extra>Цена</extra>'}]
 const x=[],avg=[]
 for(const [t,side,price,mean] of e){
   x.push(t);avg.push(mean)
   if(side==='SELL'){x.push(t);avg.push(null)}
 }
 if(tail){x.push(to);avg.push(avg.at(-1))}
 const targets=avg.map(v=>v===null?null:v*(1+tp/100))
 const levels={x,mode:'lines',connectgaps:false}
 traces.push({...levels,y:avg,name:'Средняя входа',line:{shape:'hv',color:'#8460b4',width:1.55},customdata:targets,hovertemplate:'Средняя %{y:.8~g} USDT<br>Цель +'+tp+'% · %{customdata:.8~g} USDT<extra></extra>'})
 traces.push({...levels,y:targets,name:'Цель +'+tp+'%',line:{shape:'hv',color:'#b18a3d',width:1.6,dash:'dot'},customdata:avg,hovertemplate:'Цель +'+tp+'% · %{y:.8~g} USDT<br>Средняя %{customdata:.8~g} USDT<extra></extra>'})
 for(const buy of [true,false]){
 const z=e.filter(a=>a[1]===(buy?'BUY':'SELL'))
 if(!z.length)continue
 traces.push({x:z.map(a=>a[0]),y:z.map(a=>a[2]),mode:'markers',name:buy?'Покупка':'Продажа +'+tp+'%',marker:{symbol:buy?'triangle-up':'triangle-down',size:buy?11:14,color:buy?'#008763':'#de5047',line:{width:1,color:'white'}},customdata:z.map(a=>buy?'Покупка на '+fmt(amount,2)+' USDT<br>Средняя '+Number(a[3].toPrecision(7)):'Прибыль +'+fmt(a[4]*tp/100,3)+' USDT'),hovertemplate:'%{x|%d.%m.%Y %H:%M}<br>Цена %{y:.8~g}<br>%{customdata}<extra></extra>'})
 }
 await Plotly.react(node,traces,{margin:{l:55,r:14,t:8,b:35},font:{family:'Arial',color:'#51647a'},legend:{orientation:'h',y:1.02,yanchor:'bottom'},xaxis:{type:'date',gridcolor:'#edf0f3',automargin:true},yaxis:{gridcolor:'#edf0f3',automargin:true},hovermode:'closest'},{responsive:true,displaylogo:false,scrollZoom:false,modeBarButtonsToRemove:['select2d','lasso2d']})
 if(!stale())await applyZoom(node)
}
const byId=new Map(report.rows.map(c=>[c.s,c])),chosen=new Map(),storage='dca-portfolio-v1'
try{for(const [id,v] of JSON.parse(localStorage.getItem(storage)||'[]'))if(byId.has(id)&&Number.isFinite(v)&&v>0)chosen.set(id,v)}catch{}
const ticker=s=>s.slice(0,-4),badge=c=>c.logo?'<img alt="" src="'+c.logo+'">':''
function remember(){
 $('portfolioTab').textContent='Мой портфель'+(chosen.size?' · '+chosen.size:'')
 try{localStorage.setItem(storage,JSON.stringify([...chosen]))}catch{}
}
function choose(id,on,amount=10){
 if(on)chosen.set(id,amount);else chosen.delete(id)
 remember()
 document.querySelectorAll('input[data-pick]').forEach(x=>{if(x.dataset.pick===id)x.checked=on})
 if(!$('portfolio').hidden)portfolio()
}
function check(id){
 return '<input type="checkbox" data-pick="'+id+'" aria-label="В портфель '+ticker(id)+'" '+(chosen.has(id)?'checked':'')+'>'
}
document.addEventListener('change',ev=>{const el=ev.target;if(el.dataset.pick)choose(el.dataset.pick,el.checked)})
function tab(port){
 clearChart();selected=''
 $('market').hidden=port;$('portfolio').hidden=!port
 $('portfolioTab').classList.toggle('selected',port);$('marketTab').classList.toggle('selected',!port)
 if(port)portfolio()
}
$('marketTab').onclick=()=>tab(false)
$('portfolioTab').onclick=()=>tab(true)
let limit=5
function winners(){
 $('ranking').hidden=!shown.length
 $('rankTitle').textContent=(topN?'Топ '+topN:'Все монеты')+' · результат в USDT'
 for(const b of $('limits').children)b.classList.toggle('selected',+b.value===limit)
 for(const sign of [1,-1]){
  const el=$(sign>0?'wins':'losses')
  let arr=shown.filter(c=>c.pnl*sign>0).sort((a,b)=>sign*(b.pnl-a.pnl)).slice(0,limit)
  el.innerHTML=arr.map((c,i)=>'<button><span class="coin">'+(i+1)+' '+badge(c)+ticker(c.s)+'</span><strong class="'+tone(c.pnl)+'">'+signed(c.pnl)+'</strong></button>').join('')||'<p>'+(sign>0?'Прибыльных монет нет.':closed?'Учтены только продажи по +'+tp+'%.':'Убыточных монет нет.')+'</p>'
  ;[...el.children].forEach((btn,i)=>btn.onclick=()=>{if(!arr[i])return;const tr=$('rows').querySelectorAll('tr.item')[shown.indexOf(arr[i])];if(selected!==arr[i].s)tr.click();tr.style.scrollMarginTop='56px';tr.scrollIntoView()})
 }
}
for(const b of $('limits').children)b.onclick=()=>{limit=+b.value;winners()}
$('jump').onclick=()=>$('ranking').scrollIntoView()
$('up').onclick=()=>$('tabs').scrollIntoView()
function picker(){
 const q=$('find').value.trim().toUpperCase()
 let options=report.rows.filter(c=>!chosen.has(c.s)&&c.s.includes(q)&&(q||visible(c)))
 options.sort((a,b)=>Number(ticker(b.s)===q)-Number(ticker(a.s)===q))
 $('options').innerHTML=options.slice(0,q?12:6).map(c=>'<label>'+check(c.s)+ticker(c.s)+'</label>').join('')||(q?'Нет других совпадений':'')
}
$('find').oninput=picker
$('example').onclick=()=>{
 for(const [id,v] of [['SOLUSDT',5],['BTCUSDT',15],['ETHUSDT',20]])if(byId.has(id)&&!chosen.has(id))choose(id,true,v)
}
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

const minDate='2023-01-01', maxDate=report.end.slice(0,10)
const ranges=new Map()
let finished=false
try {
 const prefs=JSON.parse(localStorage.getItem('dca-ranges-v1')||'{}')
 finished=prefs.finished===true
 for(const [id,a] of prefs.ranges||[]){
  if(byId.has(id)&&Array.isArray(a)&&a.length===2&&a.every(d=>/^\d{4}-\d\d-\d\d$/.test(d)&&d>=minDate&&d<=maxDate)&&a[0]<=a[1])ranges.set(id,a)
 }
}catch{}
function savePeriod(){
 try{localStorage.setItem('dca-ranges-v1',JSON.stringify({finished,ranges:[...ranges]}))}catch{}
}
function setMode(done){
 finished=done
 ;[...$('endMode').children].forEach((el,i)=>{
  el.classList.toggle('selected',!!i===done)
  el.setAttribute('aria-pressed',String(!!i===done))
 })
 $('modeNote').textContent=done?'В итог входят только циклы, закрытые по +'+tp+'%. Покупки после последней продажи исключены задним числом.':'После продажи снова покупаем с нового месяца. Остаток оценивается по последней цене к концу периода.'
 savePeriod()
 if(!$('portfolio').hidden)calculate()
}
;[...$('endMode').children].forEach((el,i)=>el.onclick=()=>setMode(!!i))
setMode(finished)
function dropPlot(node){
 node.ticket=null
 node.key=null
 if(node.data)Plotly.purge(node)
}
function updatePlot(i){
 const box=$('chart'+i),node=$('plot'+i)
 if(!box.open||box.hidden||!box.model){dropPlot(node);return}
 const {c,trades,v,from,to,key}=box.model
 if(node.key===key)return
 node.key=key
 drawTrades(node,c,trades,v,from,to)
}
function portfolio(){
 const expanded=new Set([...document.querySelectorAll('.tradeView[open]')].map(el=>el.dataset.id))
 document.querySelectorAll('.tradePlot').forEach(dropPlot)
 picker()
 $('group').hidden=!chosen.size
 $('batchMsg').textContent=''
 $('example').hidden=!!chosen.size
 $('assets').innerHTML=[...chosen].map(([s,v],i)=>{
 const c=byId.get(s),[from,to]=ranges.get(s)||[minDate,maxDate]
 return `<article>
  <div class="asset"><label class="coin">${check(s)}${badge(c)}${ticker(s)}</label>
  <label><input id="v${i}" type="number" step="0.01" min="0.01" value="${v}" aria-label="${ticker(s)} в месяц"> USDT / мес.</label></div>
  <div class="dates"><label>С <input type="date" id="a${i}" value="${from}" min="${minDate}" max="${maxDate}" required></label>
  <label>По <input type="date" id="b${i}" value="${to}" min="${minDate}" max="${maxDate}" required></label>
  <button id="reset${i}">Весь период</button></div>
  <div id="stat${i}"></div>
  <div id="band${i}" class="ribbon"></div>
  <details class="tradeView" id="chart${i}" data-id="${s}" ${expanded.has(s)?'open':''}>
    <summary>График сделок</summary>
    <div class="tradePlot" id="plot${i}"></div>
    <small id="caption${i}"></small>
  </details>
  <details id="detail${i}"><summary>Циклы DCA</summary><div id="history${i}" class="history"></div></details></article>`
 }).join('')
 ;[...chosen.keys()].forEach((s,i)=>{
 const el=$('v'+i),a=$('a'+i),b=$('b'+i)
 $('chart'+i).ontoggle=()=>updatePlot(i)
 el.required=true
 el.oninput=()=>{
 if(el.validity.valid&&el.valueAsNumber>0){chosen.set(s,el.valueAsNumber);remember()}
 calculate()
 }
 el.onblur=()=>{el.value=chosen.get(s);calculate()}
 a.onchange=b.onchange=()=>{
 if(a.validity.valid&&b.validity.valid&&a.value<=b.value){
 ranges.set(s,[a.value,b.value]);savePeriod()
 }
 calculate()
 }
 $('reset'+i).onclick=()=>{a.value=minDate;b.value=maxDate;a.onchange()}
 })
 calculate()
}
const px=v=>Number(v.toPrecision(7)).toString()
function calculate(){
 let paid=0,pnl=0,hits=0,monthly=0,real=0,invalid=false,benchmark=0
 const flows=[]
 ;[...chosen].forEach(([s,v],i)=>{
 const c=byId.get(s),a=$('a'+i),b=$('b'+i),details=$('detail'+i),stat=$('stat'+i)
 const band=$('band'+i)
 band.hidden=true
 const badAmount=!$('v'+i).validity.valid
 a.setAttribute('aria-invalid',!a.validity.valid||a.value>b.value)
 b.setAttribute('aria-invalid',!b.validity.valid||a.value>b.value)
 $('v'+i).setAttribute('aria-invalid',badAmount)
 if(badAmount||!a.validity.valid||!b.validity.valid||a.value>b.value){
  invalid=true;details.hidden=true
  $('chart'+i).hidden=true;updatePlot(i)
  stat.innerHTML='<p class="neg">'+(badAmount?'Введите сумму от 0,01 USDT.':'Проверьте даты. Начало должно быть не позднее конца периода.')+'</p>'
  return
 }
 const result=simulatePeriod(c,v,a.value,b.value,finished,tp)
 const {cycles:list,skipped,trades}=result
 flows.push(...cashFlows(trades,v))
 benchmark+=result.hold||0
 const completed=list.filter(r=>r.hit)
 const count=list.reduce((n,r)=>n+r.n,0),cost=count*v,net=list.reduce((n,r)=>n+r.gain,0)
 paid+=cost;pnl+=net;hits+=completed.length;monthly+=v;real+=completed.reduce((n,r)=>n+r.gain,0)
 details.hidden=!list.length
 const box=$('chart'+i)
 box.hidden=!list.length
 if(list.length){
  const from=a.value+' 00:00'
  const to=finished?list.at(-1).end:[b.value+' 23:00',c.last].sort()[0]
  box.model={c,trades,v,from,to,key:[from,to,v,finished,tp].join('/')}
  $('caption'+i).textContent=(finished?'До продажи '+date(to)+'. ':'До '+date(to)+'. ')+
   'Линия цены — закрытия. Продажа срабатывает по максимуму часа. Время UTC.'
 }else box.model=null
 updatePlot(i)
 if(!list.length){
  stat.innerHTML='<p>'+(skipped?'Цель +'+tp+'% не достигнута. В этом режиме цикл исключён.':'В этот период не было доступных покупок первого числа.')+'</p>'
  return
 }
 const last=list.at(-1),hint=skipped?'Последний цикл исключён. Покупок в нём — '+skipped+'.':!last.hit&&!c.active?'Пара неактивна. Оценка по цене на '+date(last.end)+'.':''
 const wasOpen=stat.querySelector('.risk')?.open
 stat.innerHTML=`<div class="stats"><span>Вложено <b>${fmt(cost,2)}</b></span><span>Итог <b class="${tone(net)}">${signed(net)} USDT</b></span><span>Покупок <b>${count}</b></span><span>Продаж +${tp}% <b>${completed.length}</b></span></div>`+summary(result,net,v)+(hint?'<p class="hint">'+hint+'</p>':'')
 const risk=stat.querySelector('.risk')
 if(wasOpen&&risk)risk.open=true
 band.hidden=false
 strip(band,list,()=>$('plot'+i),()=>{box.open=true;updatePlot(i)})
 const mean=completed.length?fmt(completed.reduce((n,r)=>n+r.days,0)/completed.length,1):null
 details.querySelector('summary').textContent='Циклы DCA · '+list.length
 $('history'+i).innerHTML=(mean?'<p>В среднем до цели '+mean+' дн.</p>':'')+
 '<table><thead><tr><th>№</th><th>Период</th><th>Дней</th><th>Покупок</th><th>Вложено</th><th>Средняя</th><th>Продажа / оценка</th><th>Итог, USDT</th></tr></thead><tbody>'+
 list.map((r,j)=>`<tr><td>${j+1}</td><td title="${r.start} — ${r.end} UTC">${date(r.start)} — ${date(r.end)}</td><td>${fmt(r.days,1)}</td><td>${r.n}</td><td>${fmt(r.cost,2)}</td><td>${px(r.avg)}</td><td>${px(r.price)} · ${r.hit?'+'+tp+'%':'оценка'}</td><td class="${tone(r.gain)}">${signed(r.gain)}</td></tr>`).join('')+'</tbody></table>'
 })
 const needed=capitalRequired(flows,tp)
 $('totals').innerHTML=invalid?'Проверьте выделенные поля для расчёта итога.':chosen.size?
 `<div class="stats"><span>Взносы / мес. <b>${fmt(monthly,2)}</b></span><span>Вложено <b>${fmt(paid,2)}</b></span><span>Продаж +${tp}% <b>${hits}</b></span><span>Итог <b class="${tone(pnl)}">${signed(pnl)} USDT${paid?' ('+signed(100*pnl/paid)+'%)':''}</b></span></div>`+
 (finished?'<small>Учитываются только завершённые циклы. Доходность каждого из них равна +'+tp+'% по условию.</small>':'<small>От продаж '+signed(real)+' USDT　·　Переоценка остатков '+signed(pnl-real)+' USDT</small>'):'Отметьте монеты здесь или в основном списке. Начальный взнос — 10 USDT в месяц на монету.'
 if(!invalid&&paid){
  $('totals').insertAdjacentHTML('beforeend',(finished?'':comparison(pnl,benchmark))+
   `<div class="fund">Пик вложений <b>${fmt(needed.peak,2)}</b> · Нужно пополнить с учётом продаж <b>${fmt(needed.funding,2)}</b></div>`)
 }
}
$('target').onchange=()=>{
 tp=Number($('target').value)
 saveControls();updateLabels()
 const current=selected
 reset()
 setMode(finished)
 if(current&&!$('market').hidden){
  const i=shown.findIndex(c=>c.s===current)
  if(i>=0)$('rows').rows[i].click()
 }
}
$('lot').onchange=()=>{
 const el=$('lot')
 if(!el.validity.valid||!Number.isFinite(el.valueAsNumber)){el.value=amount;return}
 amount=el.valueAsNumber
 saveControls()
 const current=selected
 reset()
 const i=shown.findIndex(c=>c.s===current)
 if(i>=0)$('rows').rows[i].click()
}
$('stable').onchange=$('stocks').onchange=()=>{saveControls();reset()}
for(const el of [$('fromAll'),$('toAll')]){
 el.min=minDate;el.max=maxDate;el.required=true
}
$('fromAll').value=minDate;$('toAll').value=maxDate
$('applyDates').onclick=()=>{
 const a=$('fromAll'),b=$('toAll')
 if(!a.validity.valid||!b.validity.valid||a.value>b.value){
  $('batchMsg').textContent='Проверьте границы периода.';return
 }
 for(const s of chosen.keys())ranges.set(s,[a.value,b.value])
 savePeriod();portfolio()
 $('batchMsg').textContent='Период обновлён для всех монет.'
}
$('split').onclick=()=>{
 const el=$('budget'),cents=Math.round(el.valueAsNumber*100),n=chosen.size
 if(!n||!el.validity.valid||!Number.isSafeInteger(cents)||cents<n){
  $('batchMsg').textContent='Укажите минимум 0,01 USDT на монету.';return
 }
 const base=Math.floor(cents/n)
 ;[...chosen.keys()].forEach((s,i)=>chosen.set(s,(base+(i<cents%n?1:0))/100))
 remember();portfolio()
 $('batchMsg').textContent='Распределено '+fmt(cents/100,2)+' USDT.'+(cents%n?' Остаток по 0,01 добавлен первым монетам.':'')
}

remember()
$('period').textContent='По '+date(report.end)+' · Покупки первого числа в 00:00 UTC.'
draw()
}

document.getElementById('loading').remove();document.getElementById('app').hidden=false;
