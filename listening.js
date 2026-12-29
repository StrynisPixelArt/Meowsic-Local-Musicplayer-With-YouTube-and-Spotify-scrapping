// Store local calendar days so a change of reporting period never changes the history.
function dayStamp(date){
  const two=value=>String(value).padStart(2,'0')
  return [date.getFullYear(),two(date.getMonth()+1),two(date.getDate())].join('-')
}
function timeLabel(seconds){
  if(seconds<=0)return '0 min'
  if(seconds<60)return '<1 min'
  const units=[[525600,'yr'],[43200,'mo'],[10080,'wk'],[1440,'d'],[60,'hr'],[1,'min']]
  let minutes=Math.floor(seconds/60)
  const parts=[]
  for(const [size,label] of units){
    const number=Math.floor(minutes/size)
    if(number)parts.push(number+' '+label)
    minutes%=size
    if(parts.length===3)break
  }
  return parts.join(' ')
}
function periodStart(range,date){
  const start=new Date(date.getFullYear(),date.getMonth(),date.getDate())
  if(range==='week')start.setDate(start.getDate()-(start.getDay()+6)%7)
  if(range==='month'||range==='year')start.setDate(1)
  if(range==='year')start.setMonth(0)
  return dayStamp(start)
}
function newDay(date){
  return {date,total:0,songs:{},playlists:{},songLabels:{},listLabels:{}}
}
const diary=new Map()
const savedTitles=new Map()
const savedNames=new Map()
function rememberLabels(day){
  for(const [id,title] of Object.entries(day.songLabels||{}))savedTitles.set(id,title)
  for(const [id,name] of Object.entries(day.listLabels||{}))savedNames.set(id,name)
}
function archiveLabel(type,id,label){
  const key=type==='songs'?'songLabels':'listLabels'
  for(const [stamp,day] of diary){
    if(!day[type][id])continue
    day[key][id]=label
    dirtyDays.add(stamp)
  }
  if(type==='songs')savedTitles.set(id,label)
  else savedNames.set(id,label)
  saveDiary()
}
let statsVersion=0
let period='month'
let reportDate=new Date()
let followToday=true
let scope='month'
let originCollection=null
let statsReady=false

async function loadDiary(){
  for(const day of await req(store('listening').getAll())){diary.set(day.date,day);rememberLabels(day)}
  statsReady=true
  statsVersion++
}
function credit(id,source,seconds,now){
  // Split playback at local midnight, including when a track crosses into a new month.
  let stop=now
  while(seconds>0){
    const date=new Date(stop-1)
    const stamp=dayStamp(date)
    const midnight=new Date(date.getFullYear(),date.getMonth(),date.getDate()).getTime()
    const share=Math.min(seconds,(stop-midnight)/1000)
    if(share<=0)break
    const day=diary.get(stamp)||newDay(stamp)
    if(!day.songLabels[id]){
      day.songLabels[id]=tracks.find(t=>t.id===id)?.title||'Removed song'
      savedTitles.set(id,day.songLabels[id])
    }
    if(source&&!day.listLabels[source]){
      day.listLabels[source]=source==='liked'?'Liked songs':lists.find(l=>'list:'+l.id===source)?.name||savedNames.get(source)||'Removed playlist'
      savedNames.set(source,day.listLabels[source])
    }
    day.total+=share
    day.songs[id]=(day.songs[id]||0)+share
    if(source)day.playlists[source]=(day.playlists[source]||0)+share
    diary.set(stamp,day)
    dirtyDays.add(stamp)
    statsVersion++
    seconds-=share
    stop=midnight
  }
}
const dirtyDays=new Set()
function saveDiary(){
  if(!statsReady||!dirtyDays.size)return
  const keys=[...dirtyDays]
  const tx=db.transaction('listening','readwrite')
  tx.onabort=()=>{
    for(const key of keys)dirtyDays.add(key)
    toast('Could not save listening history.')
  }
  for(const key of keys){
    tx.objectStore('listening').put(diary.get(key))
    dirtyDays.delete(key)
  }
}
function attachClock(player){
  let sample=null
  function reset(){
    sample={id:current,source:originCollection,position:player.currentTime,wall:performance.now()}
  }
  function tick(){
    if(!sample||player.seeking)return
    const elapsed=(performance.now()-sample.wall)/1000
    const advanced=player.currentTime-sample.position
    if(advanced>0){
      const seconds=Math.min(elapsed,advanced/player.playbackRate)
      credit(sample.id,sample.source,seconds,Date.now())
      reset()
    }
  }
  function finish(){
    tick()
    sample=null
    saveDiary()
    refreshTime()
  }
  player.addEventListener('playing',()=>{if(current&&!player.paused)reset()})
  player.addEventListener('timeupdate',tick)
  player.addEventListener('seeking',()=>{sample=null})
  player.addEventListener('seeked',()=>{if(!player.paused&&current)reset()})
  for(const event of ['pause','waiting','ended','error','emptied'])player.addEventListener(event,finish)
  window.addEventListener('pagehide',finish)
  document.addEventListener('visibilitychange',()=>{tick();saveDiary()})
  setInterval(()=>{tick();saveDiary()},4000)
  let painted=-1,lastDay=''
  setInterval(()=>{
    if(!statsReady)return
    const today=dayStamp(new Date())
    if(painted===statsVersion&&lastDay===today)return
    if(view==='reports'&&reports.querySelector('button:active'))return
    painted=statsVersion
    lastDay=today
    refreshTime()
  },1000)
  return finish
}

function aggregate(start='',end='9999-12-31',includeSongs=true){
  const sums=newDay('')
  for(const [date,day] of diary){
    if(date<start||date>end)continue
    sums.total+=day.total
    for(const type of includeSongs?['songs','playlists']:['playlists']){
      for(const [id,value] of Object.entries(day[type]))sums[type][id]=(sums[type][id]||0)+value
    }
  }
  return sums
}
function rankedSongs(sums){
  return tracks.filter(t=>sums.songs[t.id]>0).sort((a,b)=>sums.songs[b.id]-sums.songs[a.id])
}
function topMode(){return view==='home'&&!$('search').value.trim()}
function topSongs(){
  const now=new Date()
  const sums=aggregate(periodStart(period,now),dayStamp(now))
  return rankedSongs(sums).slice(0,5)
}
function cardTime(card,key){
  const timer=el('span','cardTime')
  timer.dataset.timeKey=key
  card.append(timer)
}
function updateCards(){
  const all=aggregate('',undefined,false)
  for(const node of $('cards').querySelectorAll('[data-time-key]')){
    const key=node.dataset.timeKey
    const total=key==='library'?all.total:all.playlists[key]||0
    node.textContent=timeLabel(total)
    node.title='Total listening time · '+Math.floor(total)+' seconds'
  }
}
function periodButtons(onChange){
  const modes=el('div','rangeChoices')
  for(const unit of ['day','week','month','year']){
    const option=el('button','',unit[0].toUpperCase()+unit.slice(1))
    option.dataset.range=unit
    option.onclick=()=>onChange(unit)
    modes.append(option)
  }
  return modes
}
function indicate(controls,value){
  for(const button of controls.children)button.setAttribute('aria-pressed',String(button.dataset.range===value))
}
const periodTabs=periodButtons(value=>{
  period=value
  selected.clear()
  render()
})
$('trackTitle').after(periodTabs)
const details=el('button','detailsButton','Time Details')
$('count').before(details)
details.onclick=()=>{
  followToday=true
  scope=period
  navigate('reports')
  mainPane.scrollTop=0
}
const reports=el('section','reports')
$('cards').after(reports)
const viewHeading=$('viewTitle').parentElement
function setupInsights(){
  const home=topMode()
  const report=view==='reports'
  details.hidden=!home
  periodTabs.hidden=!home
  $('trackTitle').textContent=home?'Top 5 songs':'Tracks'
  indicate(periodTabs,period)
  grid.classList.toggle('ranking',home)
  document.querySelector('.tablehead span:nth-last-child(2)').textContent=home?'Listened':'Time'
  document.querySelector('.tablehead').hidden=report||view==='library'
  document.querySelector('.trackTools').hidden=grid.hidden=report
  document.querySelector('main>header').hidden=viewHeading.hidden=report
  reports.hidden=!report
  document.querySelector('.tablehead').classList.toggle('ranking',home)
  if(report)renderReport()
  if(home)updateCards()
}
function liveTimes(){
  const now=new Date()
  const sums=aggregate(periodStart(period,now),dayStamp(now))
  for(const row of grid.querySelectorAll('.row')){
    const time=sums.songs[row.dataset.id]||0
    row.children[4].textContent=timeLabel(time)
    row.children[4].title=Math.floor(time)+' seconds listened'
  }
}
function refreshTime(){
  if(view==='reports'){
    renderReport()
    return
  }
  if(!topMode())return
  const ids=topSongs().map(t=>t.id)
  const previous=Array.from(grid.querySelectorAll('.row'),row=>row.dataset.id)
  const changed=ids.length!==previous.length||ids.some((id,i)=>previous[i]!==id)
  if(changed&&!sweep&&!drag&&!selected.size&&!popup.matches(':popover-open')&&!document.querySelector('dialog[open]')){
    render()
  }else{
    updateCards()
    liveTimes()
  }
}

function reportButton(text,fn){
  const node=el('button','reportButton',text)
  node.onclick=fn
  return node
}
function renderReport(){
  const reference=followToday?new Date():new Date(reportDate)
  const today=new Date()
  const stamp=dayStamp(reference)
  const fromDay=periodStart(scope,reference)
  const sums=aggregate(fromDay,stamp)
  const top=el('div','reportTop')
  top.append(reportButton('‹  Home',()=>navigate('home')),el('h1','','Time Details'))
  const tabs=periodButtons(mode=>{
    scope=mode
    followToday=true
    renderReport()
  })
  indicate(tabs,scope)
  top.append(tabs)
  const summary=el('div','reportSummary')
  const format=d=>d.toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'})
  const startDay=new Date(fromDay+'T12:00:00')
  const caption=fromDay===stamp?format(reference):format(startDay)+' – '+format(reference)
  const existing=new Map(tracks.map(t=>[t.id,t]))
  const songs=Object.keys(sums.songs).map(id=>existing.get(id)||{
    id,title:(savedTitles.get(id)||'Song')+' · Removed',removed:true
  }).sort((a,b)=>sums.songs[b.id]-sums.songs[a.id])
  const playlists=lists.map(l=>({key:'list:'+l.id,name:l.name}))
  playlists.push({key:'liked',name:'Liked songs'})
  const known=new Set(playlists.map(l=>l.key))
  for(const key of Object.keys(sums.playlists)){
    if(!known.has(key))playlists.push({key,name:(savedNames.get(key)||'Playlist')+' · Removed',removed:true})
  }
  const ranked=playlists.filter(l=>sums.playlists[l.key]).sort((a,b)=>sums.playlists[b.key]-sums.playlists[a.key])
  for(const [label,value] of [[caption,timeLabel(sums.total)],['Songs heard',Object.keys(sums.songs).length],['Playlists played',Object.keys(sums.playlists).length]]){
    const metric=el('div')
    metric.append(el('small','',label),el('strong','',value))
    summary.append(metric)
  }
  const body=el('div','reportBody')
  const month=el('section','monthView')
  const heading=el('div','monthHeading')
  function shift(amount){
    reportDate=new Date(reference.getFullYear(),reference.getMonth()+amount+1,0,12)
    followToday=reportDate>=new Date()
    scope='month'
    renderReport()
  }
  const next=reportButton('›',()=>shift(1))
  next.disabled=periodStart('month',reference)===periodStart('month',today)
  const previous=reportButton('‹',()=>shift(-1))
  previous.setAttribute('aria-label','Previous month')
  next.setAttribute('aria-label','Next month')
  heading.append(previous,el('h3','',reference.toLocaleDateString(undefined,{month:'long',year:'numeric'})),next)
  const calendar=el('div','calendar')
  for(const d of ['Mo','Tu','We','Th','Fr','Sa','Su'])calendar.append(el('small','',d))
  const first=new Date(reference.getFullYear(),reference.getMonth(),1,12)
  const days=new Date(first.getFullYear(),first.getMonth()+1,0).getDate()
  const dayTotals=Array.from({length:days},(_,i)=>{
    const date=new Date(first.getFullYear(),first.getMonth(),i+1,12)
    return {date,time:diary.get(dayStamp(date))?.total||0}
  })
  const max=Math.max(1,...dayTotals.map(x=>x.time))
  for(let i=0;i<(first.getDay()+6)%7;i++)calendar.append(el('span'))
  for(const {date,time} of dayTotals){
    const key=dayStamp(date)
    const day=el('button','dayCell')
    day.disabled=key>dayStamp(today)
    day.title=format(date)+' · '+timeLabel(time)
    day.setAttribute('aria-label',day.title)
    day.classList.toggle('inRange',key>=fromDay&&key<=stamp)
    day.classList.toggle('chosenDay',key===stamp)
    day.style.setProperty('--intensity',String(.12+.78*Math.sqrt(time/max)))
    day.append(el('span','',date.getDate()),el('small','',time?timeLabel(time):'–'))
    day.onclick=()=>{scope='day';followToday=false;reportDate=date;renderReport()}
    calendar.append(day)
  }
  month.append(heading,calendar,el('small','reportTip','Choose a date to see its listening time and rankings.'))
  const rankings=el('div','charts')
  function chart(title,items,getValue,getName,action){
    const panel=el('section','rankChart')
    panel.append(el('h3','',title))
    if(!items.length)panel.append(el('small','','No listening time recorded for this period.'))
    for(const item of items.slice(0,10)){
      const button=el('button','rankBar')
      const bar=el('span','barFill')
      bar.style.width=(100*getValue(item)/getValue(items[0]))+'%'
      button.append(bar,el('span','barLabel',getName(item)),el('span','',timeLabel(getValue(item))))
      button.title=getName(item)+' · '+Math.floor(getValue(item))+' seconds'
      button.disabled=!!item.removed
      button.onclick=()=>action(item)
      panel.append(button)
    }
    rankings.append(panel)
  }
  chart('Most played playlists',ranked,p=>sums.playlists[p.key],p=>p.name,p=>navigate(p.key))
  chart('Most played songs',songs,t=>sums.songs[t.id],t=>t.title,t=>start(t.id))
  body.append(month,rankings)
  const lifetime=aggregate('',undefined,false)
  const totals=el('section','totals')
  totals.append(el('h3','','All-time listening'))
  const totalLine=(name,time)=>{
    const line=el('div','totalLine')
    line.append(el('span','',name),el('strong','',timeLabel(time)))
    line.title=Math.floor(time)+' seconds'
    totals.append(line)
  }
  totalLine('All music',lifetime.total)
  for(const key of Object.keys(lifetime.playlists).sort((a,b)=>lifetime.playlists[b]-lifetime.playlists[a])){
    const entry=playlists.find(p=>p.key===key)
    totalLine(entry?.name||(savedNames.get(key)||'Playlist')+' · Removed',lifetime.playlists[key])
  }
  // Keep the calendar and period buttons usable while the clock updates.
  const buttons=[...reports.querySelectorAll('button')]
  const focused=buttons.indexOf(document.activeElement)
  reports.replaceChildren(top,summary,body,totals)
  if(focused>=0)reports.querySelectorAll('button')[focused]?.focus({preventScroll:true})
}


const finishListen=attachClock(audio)
init()

