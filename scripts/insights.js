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
