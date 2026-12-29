const $=id=>document.getElementById(id), audio=$('audio');
let db,tracks=[],lists=[],view='home',current=null,shuffle=false,repeat=false,objectUrl=null,dialogAction=null;
const uid=()=>crypto.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2);
const fmt=s=>Number.isFinite(s)?Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0'):'0:00';
function toast(s){$('toast').textContent=s;$('toast').style.display='block';clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('toast').style.display='none',3200)}
function req(r){return new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)})}
function store(name,mode='readonly'){return db.transaction(name,mode).objectStore(name)}
async function put(name,item){await req(store(name,'readwrite').put(item))}
async function init(){
  try{
    const opening=indexedDB.open('pixelplayer',2)
    opening.onupgradeneeded=()=>{
      for(const name of ['tracks','lists','listening']){
        if(!opening.result.objectStoreNames.contains(name)){
          opening.result.createObjectStore(name,{keyPath:name==='listening'?'date':'id'})
        }
      }
    }
    db=await req(opening)
    tracks=ordered(await req(store('tracks').getAll()),JSON.parse(localStorage.getItem('libraryOrder')))
    lists=ordered(await req(store('lists').getAll()),JSON.parse(localStorage.getItem('playlistOrder')))
    await loadDiary()
    render()
    await loadArtwork()
    render()
    scan().catch(e=>toast(e.message))
  }catch(e){toast('Storage unavailable: '+e.message)}
}
function el(tag,cls,txt){let e=document.createElement(tag);if(cls)e.className=cls;if(txt!=null)e.textContent=txt;return e}
function ask(title,desc,placeholder,action){$('dialogTitle').textContent=title;$('dialogText').textContent=desc;$('dialogInput').value='';$('dialogInput').placeholder=placeholder;dialogAction=action;$('dialog').showModal();$('dialogInput').focus()}
$('cancel').onclick=()=>$('dialog').close();
$('dialogForm').onsubmit=async e=>{e.preventDefault();let v=$('dialogInput').value.trim();if(!v)return;$('dialog').close();try{await dialogAction(v)}catch(err){toast(err.message)}};
// Folder membership is independent of playlist membership and the original files.
let folders=JSON.parse(localStorage.getItem('musicFolders')||'[]')
let folderId=null
let originList=null
let queue=[]
let anchorId=null
const grid=$('tracks')
const libraryRoot=document.querySelector('[data-view="library"]')
const mainPane=document.querySelector('main')
const locationBar=el('div','folderBar')
const backLibrary=el('button','','Library')
const newFolder=el('button','accent','＋ New folder')
const returnSongs=el('button','returnSongs','Move back to Library')
returnSongs.hidden=true
returnSongs.onclick=()=>moveItems([...selected],null)
$('selectionActions').after(returnSongs)
const folderButtons=el('div','folderButtons')
const hint=el('small','gridHint')
locationBar.append(backLibrary,folderButtons)
$('trackTitle').before(locationBar)
$('trackTitle').after(newFolder)
$('viewTitle').after(hint)
const currentFolder=()=>folders.find(f=>f.id===folderId)
function persistFolders(next){
  localStorage.setItem('musicFolders',JSON.stringify(next))
  folders=next
}
function selectedFolders(ids=selected){
  return folders.filter(item=>ids.has(item.id))
}
function selectedItems(){
  return Array.from(grid.querySelectorAll('[data-id]'),node=>node.dataset.id).filter(id=>selected.has(id))
}
function moveItems(ids,parent,target=null,after=false){
  const moving=new Set(ids)
  const group=selectedFolders(moving)
  const folderIds=new Set(group.map(f=>f.id))
  const songs=ids.filter(id=>!folderIds.has(id))
  if(parent&&(!folders.some(f=>f.id===parent)||ancestry(parent).some(f=>moving.has(f.id)))){
    return toast('A folder cannot contain itself.')
  }
  if(moving.has(target))return
  const rest=folders.filter(f=>!moving.has(f.id))
  const names=rest.filter(f=>(f.parent||null)===parent).map(f=>f.name)
  for(const item of group){
    if(names.some(name=>alphabet.compare(name,item.name)===0))return toast('A folder named '+item.name+' already exists here.')
    names.push(item.name)
  }
  const position=target?rest.findIndex(f=>f.id===target)+Number(after):rest.length
  rest.splice(position,0,...group.map(f=>({...f,parent})))
  const next=rest.map(f=>{
    if(!songs.length)return f
    const kept=f.ids.filter(id=>!moving.has(id))
    return {...f,ids:f.id===parent?[...kept,...songs]:kept}
  })
  persistFolders(next)
  if(!target){
    selected.clear()
    $('search').value=''
    toast('Moved '+ids.length+' to '+(folders.find(f=>f.id===parent)?.name||'Library'))
  }
  render()
}
function playlistSongs(ids){
  const included=new Set(ids)
  for(const f of folders){
    if(ancestry(f.id).some(item=>included.has(item.id)))for(const id of f.ids)included.add(id)
  }
  return tracks.filter(t=>included.has(t.id)).map(t=>t.id)
}
function groupMenu(e){
  e.preventDefault()
  const ids=selectedItems()
  const items=selectedFolders()
  popup.replaceChildren(el('small','',ids.length+' SELECTED'))
  function option(label,fn){
    const button=el('button','',label)
    button.onclick=async()=>{
      popup.hidePopover()
      try{await fn()}catch(err){toast(err.message)}
    }
    popup.append(button)
  }
  option('Move to folder…',()=>moveMenu(ids,e))
  if(folderId)option('Move back to Library',()=>moveItems(ids,null))
  if(items.length===ids.length)option('Delete folders',()=>deleteFolders(items))
  const songs=playlistSongs(ids)
  if(songs.length){
    popup.append(el('hr'),el('small','','ADD '+songs.length+' TRACKS TO PLAYLIST'))
    for(const list of lists)option('＋ '+list.name,()=>addSongs(list,songs))
    option('＋ New playlist',()=>newList(songs))
  }
  option('Clear selection',()=>selectAll(false))
  showMenu(e)
}

function newFolderDialog(ids=[]){
  ask('New folder','Give your music folder a name.','Folder name',name=>{
    if(folders.some(f=>(f.parent||null)===folderId&&alphabet.compare(f.name,name)===0))return toast('That folder already exists.')
    const created={id:uid(),name,ids:[],parent:folderId}
    persistFolders([...folders,created])
    if(ids.length)moveItems(ids,created.id)
    else openFolder(folderId)
  })
}
newFolder.onclick=()=>newFolderDialog()
function openFolder(id){
  selected.clear()

  anchorId=null
  folderId=id
  $('search').value=''
  view='library'
  mainPane.scrollTop=0
  render()
}
backLibrary.onclick=()=>openFolder(null)
function ancestry(id){
  const chain=[]
  const visited=new Set()
  while(id&&!visited.has(id)){
    const folder=folders.find(f=>f.id===id)
    if(!folder)break
    chain.unshift(folder)
    visited.add(id)
    id=folder.parent
  }
  return chain
}
function folderTarget(node,id){
  function intent(e){
    if(drag?.kind==='tracks')return 'target'
    if(drag?.kind!=='folder'||drag.ids.includes(id))return null
    if(drag.ids.length!==selectedFolders(new Set(drag.ids)).length||!node.classList.contains('folderTile'))return 'target'
    const rect=node.getBoundingClientRect()
    const ratio=(e.clientX-rect.left)/rect.width
    if(ratio<.24)return 'before'
    if(ratio>.76)return 'after'
    return 'target'
  }
  node.ondragover=e=>{
    const side=intent(e)
    if(!side)return
    e.preventDefault()
    e.dataTransfer.dropEffect='move'
    clearMarks()
    node.classList.add(side)
  }
  node.ondragleave=e=>{if(!node.contains(e.relatedTarget))clearMarks()}
  node.ondrop=e=>{
    const side=intent(e)
    if(!side)return
    e.preventDefault()
    const {kind,ids}=drag
    finishDrag()
    try{
      if(side==='target')moveItems(ids,id)
      else moveItems(ids,folderId,id,side==='after')
    }catch(err){toast(err.message)}
  }
}
folderTarget(backLibrary,null)
folderTarget(libraryRoot,null)

function renameItem(item,kind){
  const track=kind==='song'
  const field=track?'title':'name'
  ask('Rename '+kind,'Enter a new '+(track?'title':'name')+'.',item[field],async value=>{
    if(kind==='folder'){
      if(folders.some(f=>f.id!==item.id&&(f.parent||null)===(item.parent||null)&&alphabet.compare(value,f.name)===0))return toast('That folder already exists.')
      persistFolders(folders.map(f=>f.id===item.id?{...f,name:value}:f))
    }else{
      await put(track?'tracks':'lists',{...item,[field]:value})
      item[field]=value
    }
    render()
  })
  $('dialogInput').value=item[field]
  $('dialogInput').select()
}
async function deleteFolders(items){
  if(!items.length)return
  const label=items.length===1?'“'+items[0].name+'”':items.length+' folders'
  if(!await confirmRemoval('Delete folders?', 'Delete '+label+'? Songs and subfolders will move up one level. Original files will stay on this computer.','Delete'))return
  const parent=items[0].parent||null
  const removed=new Set(items.map(f=>f.id))
  const next=folders.filter(f=>!removed.has(f.id)).map(f=>removed.has(f.parent)?{...f,parent}:f)
  if(parent){
    const owner=next.find(f=>f.id===parent)
    owner.ids=[...new Set([...owner.ids,...items.flatMap(f=>f.ids)])]
  }
  persistFolders(next)
  openFolder(parent)
}
function folderMenu(folder,e){
  e.preventDefault()
  popup.replaceChildren()
  function command(label,fn){
    const button=el('button','',label)
    button.onclick=()=>{popup.hidePopover();fn()}
    popup.append(button)
  }
  command('Open folder',()=>openFolder(folder.id))
  command('Move to folder…',()=>moveMenu([folder.id],e))
  if(folder.parent)command('Move back to Library',()=>moveItems([folder.id],null))
  command('Rename folder',()=>renameItem(folder,'folder'))
  command('Delete folder',()=>deleteFolders([folder]).catch(err=>toast(err.message)))
  showMenu(e)
}
function moveMenu(ids,e){
  popup.replaceChildren(el('small','', 'MOVE TO'))
  function destination(label,fn){
    const button=el('button','',label)
    button.onclick=()=>{
      popup.hidePopover()
      try{fn()}catch(err){toast(err.message)}
    }
    popup.append(button)
  }
  destination('Library',()=>moveItems(ids,null))
  for(const folder of folders)if(!ancestry(folder.id).some(f=>ids.includes(f.id)))destination('▰  '+ancestry(folder.id).map(f=>f.name).join(' / '),()=>moveItems(ids,folder.id))
  destination('＋ New folder',()=>newFolderDialog(ids))
  showMenu(e)
}
function folderTile(folder){
  const tile=el('div','tile folderTile')
  tile.dataset.folder=folder.id
  tile.dataset.id=folder.id
  const grip=el('span','grip','⠿')
  grip.title='Drag to reorder or move to a folder or playlist'
  grip.draggable=true
  grip.ondragstart=e=>beginDrag(e,'tracks',group(folder.id),tile)
  tile.append(grip)
  tile.tabIndex=0
  const art=el('div','folderArt')
  const childCount=folders.filter(f=>f.parent===folder.id).length
  const count=el('span','folderCount',folder.ids.length+(folder.ids.length===1?' track':' tracks'))
  if(childCount)count.append(el('small','',childCount+(childCount===1?' folder':' folders')))
  art.append(count)
  tile.append(art,el('strong','',folder.name))
  tile.title=folder.name
  tile.ondblclick=e=>{if(!e.target.closest('.grip'))openFolder(folder.id)}
  tile.onkeydown=e=>{if(e.key==='Enter')openFolder(folder.id)}
  tile.oncontextmenu=e=>{
    if(!selected.has(folder.id))selectRange(tile,[])
    if(selected.size>1)return groupMenu(e)
    folderMenu(folder,e)
  }
  folderTarget(tile,folder.id)
  return tile
}
function songTile(t){
  const tile=el('div','tile'+(current===t.id?' current':''))
  tile.dataset.id=t.id
  tile.tabIndex=0
  const art=el('div','tileArt','♫')
  art.dataset.cover=t.id
  picture(art,t.id)
  tile.append(art,el('strong','',t.title),el('small','',t.artist))
  tile.title=t.title+' — '+t.artist
  const grip=el('span','grip','⠿')
  grip.title='Drag to reorder or move to a folder or playlist'
  grip.draggable=true
  grip.ondragstart=e=>beginDrag(e,'tracks',group(t.id),tile)
  tile.append(grip)
  tile.ondblclick=e=>{if(!e.target.closest('.grip'))start(t.id)}
  tile.onkeydown=e=>{if(e.key==='Enter')start(t.id)}
  tile.oncontextmenu=e=>{
    e.preventDefault()
    options(t,e)
  }
  dropTarget(tile,'tracks',t.id)
  return tile
}
function renderExplorer(shown){
  $('cheese').hidden=view!=='home'
  const library=view==='library'
  document.querySelector('.importActions').hidden=!library
  grid.classList.toggle('explorer',library)
  document.querySelector('.tablehead').hidden=library
  locationBar.hidden=newFolder.hidden=hint.hidden=!library
  const list=activeList()
  const title=$('viewTitle')
  title.parentElement.classList.toggle('playlistHeading',!!list)
  title.classList.toggle('editable',!!list)
  title.title=list?'Rename playlist':''
  title.onclick=list?()=>renameItem(list,'playlist'):null
  title.oncontextmenu=list?e=>listMenu(list,e):null
  title.onkeydown=list?e=>{if(e.key==='Enter')renameItem(list,'playlist')}:null
  if(list){title.tabIndex=0;title.setAttribute('role','button')}
  else{title.removeAttribute('tabindex');title.removeAttribute('role')}
  $('trackTitle').hidden=library
  $('linkBtn').hidden=library
  $('viewTitle').parentElement.classList.toggle('gridHeading',library)
  if(!library)return
  const folder=currentFolder()
  $('viewTitle').textContent=folder?.name||'Music library'
  $('count').textContent=shown.length+(shown.length===1?' track':' tracks')
  hint.textContent=folder?'Drop onto a parent to move back':'Drop on a folder to nest · Drop at its edge to reorder'
  backLibrary.hidden=!folder
  backLibrary.textContent='‹ Library'
  backLibrary.title='Return to the library or drop items here'
  folderButtons.replaceChildren()
  for(const entry of ancestry(folderId)){
    const name=el('button','folderName',entry.name)
    const here=entry.id===folderId
    name.title=here?'Rename folder':'Open or drop here to move to '+entry.name
    name.onclick=()=>here?renameItem(entry,'folder'):openFolder(entry.id)
    name.oncontextmenu=e=>folderMenu(entry,e)
    if(!here)folderTarget(name,entry.id)
    folderButtons.append(el('span','','/'),name)
  }
  const query=$('search').value.trim().toLowerCase()
  for(const child of folders){
    if((child.parent||null)===folderId&&child.name.toLowerCase().includes(query)){
      grid.append(folderTile(child))
    }
  }


  const tiles=document.createDocumentFragment()
  for(const t of shown)tiles.append(songTile(t))
  grid.append(tiles)
  if(!grid.children.length)grid.append(el('div','empty',query?'No matches.':folder?'This folder is empty.':'Import music or create a folder.'))
}
function selectRange(tile,base){
  selected.clear()
  for(const id of base)selected.add(id)
  if(tile?.dataset.id)selected.add(tile.dataset.id)
  syncSelection()
}
const marquee=el('div','marquee')
document.body.append(marquee)
let boxDrag=null
function sweepGrid(){
  const state=boxDrag
  const bounds=mainPane.getBoundingClientRect()
  const startY=state.top-mainPane.scrollTop
  const left=Math.min(state.x,state.endX)
  const right=Math.max(state.x,state.endX)
  const top=Math.max(bounds.top,Math.min(startY,state.endY))
  const bottom=Math.min(bounds.bottom,Math.max(startY,state.endY))
  Object.assign(marquee.style,{display:'block',left:left+'px',top:top+'px',width:right-left+'px',height:(bottom-top)+'px'})
  selected.clear()
  for(const id of state.base)selected.add(id)
  const origin=grid.getBoundingClientRect()
  for(const item of state.items){
    if(item.x+origin.left<=right && item.right+origin.left>=left &&
       item.y+origin.top<=Math.max(startY,state.endY) && item.bottom+origin.top>=Math.min(startY,state.endY)){
      selected.add(item.id)
    }
  }
  syncSelection()
}
grid.addEventListener('pointerdown',e=>{
  if(view!=='library'||e.button!==0||e.target.closest('.grip'))return
  if(e.detail===2)return
  const tile=e.target.closest('.tile')
  const id=tile?.dataset.id
  const base=e.ctrlKey?[...selected]:[]
  if(id&&e.shiftKey&&anchorId){
    const ids=Array.from(grid.querySelectorAll(".tile"),n=>n.dataset.id)
    const a=ids.indexOf(anchorId),b=ids.indexOf(id)
    if(a>=0)base.push(...ids.slice(Math.min(a,b),Math.max(a,b)+1))
  }else if(id)anchorId=id
  const origin=grid.getBoundingClientRect()
  const items=Array.from(grid.querySelectorAll('[data-id]'),node=>{
    const r=node.getBoundingClientRect()
    return {id:node.dataset.id,x:r.left-origin.left,y:r.top-origin.top,right:r.right-origin.left,bottom:r.bottom-origin.top}
  })
  boxDrag={base,items,x:e.clientX,top:e.clientY+mainPane.scrollTop,pointer:e.pointerId}
  if(e.ctrlKey&&selected.has(id))selectRange(null,base.filter(x=>x!==id))
  else selectRange(tile,base)
  ;(tile||grid).setPointerCapture(e.pointerId)
})
grid.onpointermove=e=>{
  if(!boxDrag||e.pointerId!==boxDrag.pointer)return
  if(!boxDrag.started&&Math.hypot(e.clientX-boxDrag.x,e.clientY+mainPane.scrollTop-boxDrag.top)<5)return
  boxDrag.started=true
  boxDrag.endX=e.clientX
  boxDrag.endY=e.clientY

  sweepGrid()
}
grid.onlostpointercapture=()=>{
  boxDrag=null
  marquee.style.display='none'
}
setInterval(()=>{
  if(!boxDrag?.started)return
  const bounds=mainPane.getBoundingClientRect()
  const dy=boxDrag.endY>bounds.bottom-24?12:boxDrag.endY<bounds.top+24?-12:0
  if(dy){mainPane.scrollTop+=dy;sweepGrid()}
},45)

function markPlaying(){
  for(const button of document.querySelectorAll('[data-source]')){
    button.classList.toggle('playingList',!audio.paused&&button.dataset.source===originList)
  }
  const playing=activeList()&&originList===view&&!audio.paused
  $('viewTitle').parentElement.classList.toggle('playingHeader',!!playing)
}
audio.addEventListener('playing',markPlaying)
audio.addEventListener('pause',markPlaying)
audio.addEventListener('ended',markPlaying)
function hearts(){
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return
  const logo=document.querySelector('.brand span')
  const rect=logo.getBoundingClientRect()
  for(let i=0;i<9;i++){
    const heart=el('div','pixelHeart')
    heart.style.left=rect.left+Math.random()*rect.width+'px'
    heart.style.top=rect.bottom-6+'px'
    heart.style.color=['#de535c','#ed9c98','#aa354a','#ffbdac'][i%4]
    const drift=Math.random()*48-24
    document.body.append(heart)
    const animation=heart.animate([
      {transform:'translate(0,0)',opacity:0},
      {transform:'translate('+drift/3+'px,-9px)',opacity:1,offset:.16},
      {transform:'translate('+drift+'px,78px)',opacity:0}
    ],{duration:900+Math.random()*550,delay:i*60,easing:'ease-in',fill:'both'})
    animation.onfinish=()=>heart.remove()
  }
}
document.querySelector('.brand span').onmouseenter=hearts

function confirmRemoval(title,message,label){
  if(document.querySelector('dialog[open]'))return Promise.resolve(false)
  const box=el('dialog','confirmRemoval')
  const heading=el('h2','',title)
  const controls=el('div','actions')
  const cancel=el('button','','Cancel')
  const yes=el('button','accent',label)
  cancel.autofocus=true
  controls.append(cancel,yes)
  box.append(heading,el('p','',message),controls)
  document.body.append(box)
  return new Promise(resolve=>{
    function finish(accepted){
      box.close()
      box.remove()
      resolve(accepted)
    }
    cancel.onclick=()=>finish(false)
    yes.onclick=()=>finish(true)
    box.oncancel=e=>{e.preventDefault();finish(false)}
    box.showModal()
  })
}
async function removeFromList(list,ids){
  const members=new Set(ids)
  const description=ids.length===1?'this song':ids.length+' songs'
  if(await confirmRemoval('Remove from playlist?','Remove '+description+' from “'+list.name+'”? Your songs will stay in the library.','Remove')){
    await saveList(list,list.ids.filter(id=>!members.has(id)))
    selectAll(false)
  }
}
function confirmLibrary(ids){
  const label=ids.length===1?'“'+tracks.find(t=>t.id===ids[0]).title+'”':ids.length+' songs'
  return confirmRemoval('Remove from library?','Remove '+label+' from your library and every playlist? Original files stay on your computer.','Remove')
}


function navigate(v){if(view==='reports')$('search').value='';contextPlaylist=null;folderId=null;anchorId=null;selected.clear();view=v;render()}
function render(){
 document.querySelectorAll('.nav').forEach(b=>b.classList.toggle('active',b.dataset.view===view));
 $('playlists').replaceChildren(...lists.map(sidebarPlaylist))
 $('hero').style.display=view==='home'&&!$('search').value?'block':'none';
 $('viewTitle').textContent=view==='home'?'Your collection':view==='library'?'Music library':view==='liked'?'Liked songs':lists.find(l=>l.id===view.slice(5))?.name||'Playlist';
 const shown=visible()
 const total=view==='home'&&!$('search').value?tracks.length:shown.length
 $('count').textContent=total+(total===1?' track':' tracks')
 $('cards').replaceChildren();
 if(view==='home'&&!$('search').value){
 let items=[['♥','Liked songs',tracks.filter(t=>t.liked).length+' tracks','liked'],['▤','All music',tracks.length+' tracks','library'],...lists.map(l=>['♫',l.name,l.ids.length+' tracks','list:'+l.id])];
 items.forEach((a,i)=>{let b=el('button','card');let c=el('div','cover',a[0]);c.style.filter='hue-rotate('+i*35+'deg)';if(a[3].startsWith('list:')){picture(c,a[3].slice(5));bindPlaylist(b,lists[i-2])}b.append(c,el('strong','',a[1]),el('small','',a[2]));cardTime(b,a[3]);b.onclick=()=>navigate(a[3]);$('cards').append(b)})
 }
 $('tracks').replaceChildren();
 renderExplorer(shown)
 if(view!=='library'){
 if(!shown.length){let d=el('div','empty',topMode()?'Play music to start your Top 5 for this '+period+'.':tracks.length?'No matching tracks.':'Your library is empty. Import audio files to start listening.');$('tracks').append(d)}
 shown.forEach((t,index)=>{
   const row=el('div','row'+(current===t.id?' current':''))
   bindRow(row,t,index)
   $('tracks').append(row)
 })
 }
 const valid=new Set(Array.from(grid.querySelectorAll('[data-id]'),node=>node.dataset.id))
 for(const id of selected)if(!valid.has(id))selected.delete(id)
 $('sortTracks').hidden=view!=='library'
 $('sortTracks').value=librarySort
 listSort.hidden=!activeList()&&view!=='liked'
 listSort.value=playlistMode()
 $('allTracks').disabled=!shown.length
 syncSelection()
 setupInsights()
 if(topMode())liveTimes()
 listHeader();updateNow();syncPlaybackRows();markPlaying();paintPlaylistSelection()
}
function activeList(){
  return lists.find(l=>'list:'+l.id===view)
}
function ordered(items,ids){
  if(!ids)return items
  const rank=new Map(ids.map((id,i)=>[id,i]))
  return [...items].sort((a,b)=>(rank.get(a.id)??Infinity)-(rank.get(b.id)??Infinity))
}
const selected=new Set()
const alphabet=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'})
const listSort=$('sortTracks').cloneNode(true)
listSort.id='sortList'
listSort.setAttribute('aria-label','Sort playlist')
listSort.querySelector('[value=recent]').textContent='Recently added'
$('linkBtn').before(listSort)
function playlistMode(){
  return activeList()?.sortMode||(view==='liked'&&localStorage.getItem('likedSort'))||'manual'
}
listSort.onchange=async()=>{
  const list=activeList()
  const mode=listSort.value
  if(list){
    await put('lists',{...list,sortMode:mode})
    list.sortMode=mode
  }else if(view==='liked')localStorage.setItem('likedSort',mode)
  render()
}
function playlistTracks(list){
  const members=list&&new Set(list.ids)
  const items=tracks.filter(t=>list?members.has(t.id):t.liked)
  const mode=list?list.sortMode:localStorage.getItem('likedSort')
  if(mode==='alpha')return items.sort((a,b)=>alphabet.compare(a.title,b.title)||alphabet.compare(a.artist,b.artist))
  if(mode==='recent'){
    if(list)return ordered(items,[...(list.additionOrder||list.ids)].reverse())
    return items.sort((a,b)=>(b.likedAt||b.addedAt||0)-(a.likedAt||a.addedAt||0))
  }
  return ordered(items,list?list.ids:JSON.parse(localStorage.getItem('likedOrder')))
}
function updatedList(list,ids){
  const keep=new Set(ids)
  const previous=new Set(list.ids)
  const additionOrder=(list.additionOrder||list.ids).filter(id=>keep.has(id))
  for(const id of ids)if(!previous.has(id))additionOrder.push(id)
  return {...list,ids,additionOrder}
}


let librarySort=localStorage.getItem('librarySort')||'alpha'
let drag=null
let sweep=null


function sortedLibrary(){
  if(librarySort==='alpha'){
    return [...tracks].sort((a,b)=>alphabet.compare(a.title,b.title)||alphabet.compare(a.artist,b.artist))
  }
  if(librarySort==='recent'){
    return [...tracks].sort((a,b)=>(b.addedAt||0)-(a.addedAt||0))
  }
  return tracks
}
function visible(){
  if(topMode())return topSongs()
  if(view==='reports')return []
  const query=$('search').value.trim().toLowerCase()
  const list=activeList()
  let source=tracks
  if(list||view==='liked'){
    source=playlistTracks(list)
  }else if(view==='library'){
    source=sortedLibrary()
    const folder=currentFolder()
    if(folder||!query){
      const ids=new Set(folder?folder.ids:folders.flatMap(f=>f.ids))
      source=source.filter(t=>ids.has(t.id)===!!folder)
    }
  }
  return source.filter(track=>(track.title+' '+track.artist).toLowerCase().includes(query))
}

function setSort(mode){
  localStorage.setItem('librarySort',mode)
  librarySort=mode
}
$('sortTracks').onchange=e=>{setSort(e.target.value);render()}

function syncSelection(){
  if(contextPlaylist&&(selected.size)){contextPlaylist=null;paintPlaylistSelection()}
  for(const row of $('tracks').children){
    row.classList.toggle('selected',selected.has(row.dataset.id))
  }
  returnSongs.hidden=view!=='library'||!currentFolder()||!selected.size
  $('selectionActions').hidden=!selected.size
  $('selectionActions').draggable=selected.size>0
  $('selectionActions').title='Click for options or drag the selection to a folder or playlist'
  $('selectionActions').textContent=selected.size+' selected  ⋯'
  $('allTracks').checked=selected.size>0 && selected.size===$('tracks').querySelectorAll('[data-id]').length
  $('allTracks').indeterminate=selected.size>0&&!$('allTracks').checked
}
function selectAll(enabled){

  selected.clear()
  if(enabled)for(const node of grid.querySelectorAll('[data-id]'))selected.add(node.dataset.id)
  syncSelection()
}
$('allTracks').onchange=e=>selectAll(e.target.checked)
$('selectionActions').onclick=e=>{
  const chosen=selectedFolders()
  if(chosen.length)return selected.size===1?folderMenu(chosen[0],e):groupMenu(e)
  const track=tracks.find(t=>selected.has(t.id))
  if(track)options(track,e)
}
document.addEventListener('keydown',e=>{
  if(document.querySelector('dialog[open]'))return
  if(view==='reports')return
  if(e.target.closest('input,textarea,select,dialog,[contenteditable=true]')||popup.matches(':popover-open'))return
  if(e.key==='F2'){
    const target=lists.find(l=>'list:'+l.id===contextPlaylist)
    if(target)return renameItem(target,'playlist')
    if(selected.size>1)return
    const folder=selectedFolders()[0]
    const song=selected.size===1&&tracks.find(t=>selected.has(t.id))
    if(folder)renameItem(folder,'folder')
    else if(song)renameItem(song,'song')
    else if(activeList())renameItem(activeList(),'playlist')
    return
  }
  if(e.ctrlKey&&e.key.toLowerCase()==='a'){
    e.preventDefault()
    selectAll(true)
  }
  if(e.key==='Escape'){contextPlaylist=null;paintPlaylistSelection();selectAll(false)}
  if(e.key==='Delete'&&contextPlaylist)deletePlaylist(lists.find(l=>'list:'+l.id===contextPlaylist)).catch(err=>toast(err.message))
  else if(e.key==='Delete'&&selectedFolders().length){
    const group=selectedFolders()
    if(group.length!==selected.size)return toast('Select just folders or just songs to delete them.')
    deleteFolders(group).catch(err=>toast(err.message))
  }
  else if(e.key==='Delete'&&selected.size)removeItems([...selected]).catch(err=>toast(err.message))
})
function group(id){
  return selected.has(id)?selectedItems():[id]
}
let contextPlaylist=null
function paintPlaylistSelection(){
  for(const element of document.querySelectorAll('[data-source]')){
    element.classList.toggle('contextSelected',element.dataset.source===contextPlaylist)
  }
  $('viewTitle').parentElement.classList.toggle('contextSelected',!!contextPlaylist&&view===contextPlaylist)
}
function selectPlaylist(list){
  selectAll(false)
  contextPlaylist='list:'+list.id
  paintPlaylistSelection()
}
function selectSong(id,keepGroup=false){

  if(!keepGroup||!selected.has(id)){
    selected.clear()
    selected.add(id)
    anchorId=id
  }
  syncSelection()
}
function bindTitle(name,id){
  let suppressClick=false
  name.title='Click to select. Left-drag to select songs. Ctrl+A selects all.'
  name.onclick=e=>{
    if(suppressClick)return
    if(e.ctrlKey){
      if(selected.has(id))selected.delete(id)
      else selected.add(id)
      syncSelection()
    }else selectSong(id)
  }
  name.onpointerdown=e=>{
    if(e.button!==0)return
    suppressClick=false
    const rows=[...grid.querySelectorAll('.row')]
    const origin=grid.getBoundingClientRect()
    const limits=rows.map(node=>node.getBoundingClientRect().bottom-origin.top)
    sweep={start:id,scrollStart:mainPane.scrollTop,x:e.clientX,y:e.clientY,ids:rows.map(row=>row.dataset.id),limits,base:e.ctrlKey?[...selected]:[]}
    name.setPointerCapture(e.pointerId)
  }
  name.onpointermove=e=>{
    if(!sweep||!(e.buttons&1))return
    if(!sweep.active&&Math.hypot(e.clientX-sweep.x,e.clientY-sweep.y)<4)return
    sweep.active=true
    suppressClick=true
    sweep.xPos=e.clientX
    sweep.yPos=e.clientY
    updateSweep()
  }
  name.onlostpointercapture=()=>{
    sweep=null
    marquee.style.display='none'
  }
}
function updateSweep(){
  const main=document.querySelector('main')
  const rect=main.getBoundingClientRect()
  const y=Math.max(rect.top+1,Math.min(sweep.yPos,rect.bottom-2))
  const localY=y-grid.getBoundingClientRect().top
  const hit=sweep.limits.findIndex(bottom=>localY<bottom)
  const index=hit<0?sweep.ids.length-1:hit
  const startY=sweep.y+(sweep.scrollStart-main.scrollTop)
  const left=Math.max(rect.left,Math.min(sweep.x,sweep.xPos))
  const top=Math.max(rect.top,Math.min(startY,y))
  Object.assign(marquee.style,{
    display:'block',left:left+'px',top:top+'px',
    width:Math.max(2,Math.min(rect.right,Math.max(sweep.x,sweep.xPos))-left)+'px',
    height:Math.max(2,Math.min(rect.bottom,Math.max(startY,y))-top)+'px'
  })
  const first=sweep.ids.indexOf(sweep.start)
  selected.clear()
  for(const id of sweep.base)selected.add(id)
  for(const id of sweep.ids.slice(Math.min(first,index),Math.max(first,index)+1))selected.add(id)
  syncSelection()
}
setInterval(()=>{
  if(!sweep?.active)return
  const main=document.querySelector('main')
  const box=main.getBoundingClientRect()
  const delta=sweep.yPos>box.bottom-32?14:sweep.yPos<box.top+32?-14:0
  if(delta){main.scrollTop+=delta;updateSweep()}
},45)


async function saveList(list,ids){
  const next=updatedList(list,ids)
  await put('lists',next)
  Object.assign(list,next)
  render()
}
async function addSongs(list,ids){
  const combined=[...new Set([...list.ids,...ids])]
  const added=combined.length-list.ids.length
  if(!added)return toast('Already in '+list.name)
  await saveList(list,combined)
  toast('Added '+added+' to '+list.name)
}
function clearMarks(){
  document.querySelectorAll('.before,.after,.target').forEach(node=>node.classList.remove('before','after','target'))
}
function finishDrag(){
  drag=null
  clearMarks()
  document.querySelectorAll('.moving').forEach(node=>node.classList.remove('moving'))
}
document.addEventListener('dragend',finishDrag)
$('selectionActions').ondragstart=e=>beginDrag(e,'tracks',selectedItems(),e.currentTarget)
function beginDrag(e,kind,ids,node){
  if(kind==='tracks'&&view==='library'){
    if(!selected.has(ids[0]))selectSong(ids[0])
    if(selectedFolders(new Set(ids)).length)kind='folder'
  }
  drag={kind,ids}
  e.dataTransfer.effectAllowed='copyMove'
  e.dataTransfer.setData('text/plain',ids.join(','))
  e.dataTransfer.setDragImage(node,18,16)
  node.classList.add('moving')
}
function dropTarget(node,kind,id){
  function side(e){
    const box=node.getBoundingClientRect()
    const after=(node.classList.contains('card')||node.classList.contains('tile'))?e.clientX>box.left+box.width/2:e.clientY>box.top+box.height/2
    return after?'after':'before'
  }
  node.ondragover=e=>{
    if(!drag||(kind==='tracks'&&drag.kind!=='tracks'))return
    e.preventDefault()
    const copy=drag.kind!==kind
    e.dataTransfer.dropEffect=copy?'copy':'move'
    clearMarks()
    node.classList.add(copy?'target':side(e))
  }
  node.ondragleave=e=>{if(!node.contains(e.relatedTarget))clearMarks()}
  node.ondrop=async e=>{
    if(!drag||(kind==='tracks'&&drag.kind!=='tracks'))return
    e.preventDefault()
    const moving=drag
    finishDrag()
    try{
      if(kind===moving.kind)await reorder(kind,moving.ids,id,side(e)==='after')
      else if(kind==='lists'){
        const ids=moving.kind==='folder'?playlistSongs(moving.ids):moving.ids
        if(!ids.length)return toast('These folders are empty.')
        await addSongs(lists.find(l=>l.id===id),ids)
      }
    }catch(err){toast(err.message)}
  }
}
function bindPlaylist(button,list){
  button.dataset.source='list:'+list.id
  button.draggable=true
  button.oncontextmenu=e=>listMenu(list,e)
  button.ondragstart=e=>beginDrag(e,'lists',[list.id],button)
  dropTarget(button,'lists',list.id)
}
function sidebarPlaylist(list){
  const button=el('button',view==='list:'+list.id?'active':'')
  const cover=el('span','thumb','♫')
  picture(cover,list.id)
  button.append(cover,el('span','listName',list.name))
  button.title=list.name
  button.onclick=()=>navigate('list:'+list.id)
  bindPlaylist(button,list)
  return button
}
async function deletePlaylist(list){
  if(!await confirmRemoval('Delete playlist?', 'Delete “'+list.name+'”? Its songs will stay in the library.','Delete'))return
  await req(store('lists','readwrite').delete(list.id))
  archiveLabel('playlists','list:'+list.id,list.name)
  if(originList==='list:'+list.id){originList=null;originCollection=null}
  if(contextPlaylist==='list:'+list.id)contextPlaylist=null
  lists=lists.filter(item=>item.id!==list.id)
  covers.delete(list.id)
  if(artworkDB)artworkDB.transaction('pictures','readwrite').objectStore('pictures').delete(list.id)
  if(view==='list:'+list.id)navigate('library')
  else render()
}
async function reorder(kind,ids,target,after){
  const moving=new Set(ids)
  if(moving.has(target))return
  if(kind==='tracks'&&(activeList()||view==='liked')&&playlistMode()!=='manual'){
    return toast('Choose Custom order to rearrange songs.')
  }
  if(kind==='tracks'&&topMode())return toast('Top songs are ordered by listening time.')
  const shown=kind==='lists'?lists.map(l=>l.id):visible().map(t=>t.id)
  const result=shown.filter(id=>!moving.has(id))
  if(!result.includes(target))return
  result.splice(result.indexOf(target)+Number(after),0,...shown.filter(id=>moving.has(id)))
  if(kind==='lists'){
    localStorage.setItem('playlistOrder',JSON.stringify(result))
    lists=ordered(lists,result)
    render()
    return
  }
  const list=activeList()
  let all=tracks.map(t=>t.id)
  if(list)all=list.ids
  else if(view==='liked')all=ordered(tracks.filter(t=>t.liked),JSON.parse(localStorage.getItem('likedOrder'))).map(t=>t.id)
  else if(view==='library')all=sortedLibrary().map(t=>t.id)
  const slots=new Set(shown)
  let index=0
  const order=all.map(id=>slots.has(id)?result[index++]:id)
  if(list)return saveList(list,order)
  if(view==='liked')localStorage.setItem('likedOrder',JSON.stringify(order))
  else{
    localStorage.setItem('libraryOrder',JSON.stringify(order))
    tracks=ordered(tracks,order)
    if(view==='library')setSort('manual')
  }
  render()
}
function bindRow(row,t,index){
  row.dataset.id=t.id
  const grip=el('span','grip','⠿')
  grip.title=topMode()?'Drag to a playlist':'Drag to reorder'
  grip.draggable=true
  grip.ondragstart=e=>beginDrag(e,'tracks',group(t.id),row)
  const play=el('button','number')
  play.setAttribute('aria-label','Play '+t.title)
  play.append(el('span','ordinal',current===t.id?'♫':String(index+1)),el('span','triangle','▶'))
  play.dataset.index=String(index+1)
  play.dataset.title=t.title
  play.onclick=()=>toggleTrack(t.id)
  const thumb=el('span','thumb','♫')
  thumb.dataset.cover=t.id
  picture(thumb,t.id)
  const name=el('div','songTitle')

  const info=el('div','trackText')
  info.append(el('strong','',t.title),el('small','',t.artist))
  name.append(info)
  bindTitle(name,t.id)
  const menu=el('button','','⋯')
  menu.title='Track options'
  menu.onclick=e=>options(t,e)
  row.append(grip,play,thumb,name,el('span','',fmt(t.duration)),menu)
  row.oncontextmenu=e=>{e.preventDefault();options(t,e)}
  dropTarget(row,'tracks',t.id)
}
async function editSongs(ids,liked){
  const chosen=new Set(ids)
  const tx=db.transaction(['tracks','lists'],'readwrite')
  const songs=tx.objectStore('tracks')
  const done=new Promise((ok,no)=>{tx.oncomplete=ok;tx.onabort=()=>no(tx.error)})
  for(const t of tracks){
    if(!chosen.has(t.id))continue
    if(liked===undefined)songs.delete(t.id)
    else songs.put({...t,liked,likedAt:liked&&!t.liked?Date.now():t.likedAt})
  }
  const updated=liked===undefined?lists.map(l=>updatedList(l,l.ids.filter(id=>!chosen.has(id)))):lists
  if(liked===undefined)for(const list of updated)tx.objectStore('lists').put(list)
  await done
  if(liked!==undefined){
    for(const t of tracks)if(chosen.has(t.id)){
      if(liked&&!t.liked)t.likedAt=Date.now()
      t.liked=liked
    }
  }else{
    if(chosen.has(current)){
      finishListen()
      stopPlayback()
      audio.removeAttribute('src')
      if(objectUrl)URL.revokeObjectURL(objectUrl)
      current=null
    }
    for(const song of tracks)if(chosen.has(song.id))archiveLabel('songs',song.id,song.title)
    tracks=tracks.filter(t=>!chosen.has(t.id))
    persistFolders(folders.map(f=>({...f,ids:f.ids.filter(id=>!chosen.has(id))})))
    lists=updated
    const pictures=artworkDB?.transaction('pictures','readwrite').objectStore('pictures')
    for(const id of ids){pictures?.delete(id);covers.delete(id)}
  }
  selectAll(false)
  render()
}
async function removeItems(ids){
  const list=activeList()
  if(list)return removeFromList(list,ids)
  if(await confirmLibrary(ids))await editSongs(ids)
}

const popup=el('div','popup')
popup.popover='auto'
document.body.append(popup)
function options(t,e){
  selectSong(t.id,true)
  if(selectedFolders().length)return groupMenu(e)
  popup.replaceChildren()
  function action(label,fn,disabled=false){
    const button=el('button','',label)
    button.disabled=disabled
    button.onclick=async()=>{
      popup.hidePopover()
      try{await fn()}catch(err){toast(err.message)}
    }
    popup.append(button)
  }
  const ids=group(t.id)
  const chosen=new Set(ids)
  const count=ids.length
  popup.append(el('small','',count>1?'ADD '+count+' SONGS TO PLAYLIST':'ADD TO PLAYLIST'))
  for(const list of lists){
    const members=new Set(list.ids)
    const included=ids.every(id=>members.has(id))
    action((included?'✓  ':'＋ ')+list.name,()=>addSongs(list,ids),included)
  }
  action('＋ New playlist',()=>newList(ids))
  popup.append(document.createElement('hr'))
  const liked=tracks.every(song=>!chosen.has(song.id)||song.liked)
  action((liked?'Unlike ':'Like ')+(count===1?'song':count+' songs'),()=>editSongs(ids,!liked))
  if(count===1)action('Rename song',()=>renameItem(t,'song'))
  if(folders.some(f=>f.ids.some(id=>chosen.has(id))))action('Move back to Library',()=>moveItems(ids,null))
  action('Move to folder…',()=>moveMenu(ids,e))
  if(count===1)action('Choose song picture',()=>choosePicture(t.id))
  const list=activeList()
  if(list)action('Remove from playlist',()=>removeFromList(list,ids))
  action('Remove from library',async()=>{
    if(await confirmLibrary(ids))await editSongs(ids)
  })
  popup.append(document.createElement('hr'))
  action('Select all tracks',()=>selectAll(true))
  if(selected.size)action('Clear selection',()=>selectAll(false))
  showMenu(e)
}
function showMenu(e){
  popup.showPopover()
  const box=(e.currentTarget||$('tracks')).getBoundingClientRect()
  popup.style.left=Math.max(6,Math.min(e.clientX||box.left,innerWidth-popup.offsetWidth-8))+'px'
  popup.style.top=Math.max(6,Math.min(e.clientY||box.bottom,innerHeight-popup.offsetHeight-8))+'px'
  popup.scrollTop=0
}
function newList(ids=[]){
  ask('New playlist','Give your playlist a name.','Playlist name',async name=>{
    const list={id:uid(),name,ids}
    await put('lists',list)
    lists.push(list)
    if(ids.length){render();toast('Added to '+name)}
    else navigate('list:'+list.id)
  })
}


document.querySelectorAll('.nav').forEach(b=>b.onclick=()=>navigate(b.dataset.view));
$('search').oninput=()=>{selected.clear();render()};
['importTop'].forEach(id=>$(id).onclick=()=>$('files').click());
for(const [key,name] of [['youtube','Meowsic Converter'],['spotify','Sunnify-Meowsic']]){
  const button=$(key)
  button.onclick=async()=>{
    button.disabled=true
    try{
      const started=await window.companions.launch(key)
      toast(started?'Opening '+name+'…':'Could not open '+name)
    }catch{
      toast('Could not open '+name)
    }finally{
      setTimeout(()=>{button.disabled=false},2500)
    }
  }
}
function durationOf(blob){return new Promise(resolve=>{let a=new Audio(),u=URL.createObjectURL(blob);let done=n=>{clearTimeout(timer);a.removeAttribute('src');URL.revokeObjectURL(u);resolve(n)};let timer=setTimeout(()=>done(0),6000);a.onloadedmetadata=()=>done(Number.isFinite(a.duration)?a.duration:0);a.onerror=()=>done(0);a.src=u})}
$('files').onchange=async e=>{let files=[...e.target.files];e.target.value='';for(let f of files){try{let stem=f.name.replace(/\.[^.]+$/,'');let parts=stem.split(' - ');let t={id:uid(),title:parts.length>1?parts.slice(1).join(' - '):stem,artist:parts.length>1?parts[0]:'Local audio',blob:f,duration:await durationOf(f),liked:false,addedAt:Date.now()};await put('tracks',t);tracks.push(t);if(view==='library'&&currentFolder())persistFolders(folders.map(f=>f.id===folderId?{...f,ids:[...f.ids,t.id]}:f));await readCover(t).catch(err=>toast(err.message))}catch(err){toast('Could not import '+f.name)}}render();toast('Import finished')};
$('newPlaylist').onclick=()=>newList();
$('linkBtn').onclick=()=>ask('Link info','Paste a YouTube or Spotify track link. This local player accepts audio files for playback.','https://…',async s=>{let u;try{u=new URL(s)}catch{toast('Invalid URL');return}let h=u.hostname.toLowerCase();if(['youtube.com','www.youtube.com','m.youtube.com','youtu.be'].includes(h)){toast('YouTube link recognized. Import an audio file you have permission to use.')}else if(h==='open.spotify.com'){toast('Spotify link recognized. Import a matching audio file you own.')}else toast('Use a YouTube or Spotify link.')});
function updateNow(){nowCover();let t=tracks.find(x=>x.id===current);$('nowTitle').textContent=t?.title||'Nothing playing';$('nowArtist').textContent=t?.artist||'Local library';$('heart').textContent=t?.liked?'♥':'♡';$('heart').classList.toggle('on',!!t?.liked)}
async function start(id,advance=false){
  const t=tracks.find(x=>x.id===id)
  if(!t)return
  finishListen()
  if(!advance){
    originList=activeList()?view:null
    originCollection=originList||(view==='liked'?'liked':null)
    queue=visible().map(song=>song.id)
    if(!queue.includes(id))queue=tracks.map(song=>song.id)
  }

  if(objectUrl)URL.revokeObjectURL(objectUrl)
  current=id
  objectUrl=URL.createObjectURL(t.blob)
  audio.src=objectUrl
  updateNow()
  syncPlaybackRows()
  try{
    await audio.play()
  }catch(error){
    if(error.name!=='AbortError'&&current===id)toast('This audio format could not be played.')
  }
}
function toggleTrack(id){
  if(current!==id||audio.error)return start(id)
  if(!audio.paused)audio.pause()
  else audio.play().catch(()=>toast('Playback failed'))
}
function syncPlaybackRows(){
  const playing=!audio.paused&&!audio.ended
  for(const node of grid.querySelectorAll('.current,[data-id]')){
    const active=node.dataset.id===current
    node.classList.toggle('current',active)
    const button=node.querySelector('.number')
    if(button){
      const pause=active&&playing
      button.querySelector('.triangle').textContent=pause?'Ⅱ':'▶'
      button.querySelector('.ordinal').textContent=active?'♫':button.dataset.index
      button.setAttribute('aria-label',(pause?'Pause ':'Play ')+button.dataset.title)
    }
    const holder=node.querySelector('.songTitle,.tileArt')
    if(!holder)continue
    const meter=holder.querySelector('.trackSpectrum')
    if(!active)meter?.remove()
    else if(!meter){
      const canvas=el('canvas','spectrum trackSpectrum')
      canvas.setAttribute('aria-hidden','true')
      holder.append(canvas)
    }
  }
}
audio.addEventListener('play',syncPlaybackRows)
audio.addEventListener('pause',syncPlaybackRows)

$('heart').onclick=async()=>{let t=tracks.find(x=>x.id===current);if(!t)return;t.liked=!t.liked;if(t.liked)t.likedAt=Date.now();await put('tracks',t);render()};
$('play').onclick=()=>{if(!current){let t=visible()[0]||tracks[0];if(t)start(t.id);else $('files').click()}else if(audio.paused)audio.play().catch(()=>toast('Playback failed'));else audio.pause()};
function step(dir){
  const source=lists.find(l=>'list:'+l.id===originList)
  const available=new Set(tracks.map(t=>t.id))
  let ids=(source?playlistTracks(source).map(t=>t.id):originCollection==='liked'?playlistTracks(null).map(t=>t.id):queue).filter(id=>available.has(id))
  if(!ids.length)ids=visible().map(t=>t.id)
  if(!ids.length)return
  const i=ids.indexOf(current)
  if(i<0)return start(ids[dir<0?ids.length-1:0],true)
  const jump=shuffle&&ids.length>1?1+Math.floor(Math.random()*(ids.length-1)):dir
  start(ids[(i+jump+ids.length)%ids.length],true)
}
$('prev').onclick=()=>audio.currentTime>3?audio.currentTime=0:step(-1);$('next').onclick=()=>step(1);
$('shuffle').onclick=()=>{shuffle=!shuffle;$('shuffle').classList.toggle('on',shuffle)};
$('repeat').onclick=()=>{repeat=!repeat;audio.loop=repeat;$('repeat').classList.toggle('on',repeat)};
function stopPlayback(){
  audio.pause()
  audio.currentTime=0
}
function mediaCommand(action){
  if(action==='toggle')$('play').click()
  if(action==='next')step(1)
  if(action==='previous')step(-1)
  if(action==='stop')stopPlayback()
}
window.keyboardPlayer.listen(mediaCommand,key=>toast(key+' is in use by another application.'))
window.keyboardPlayer.enable()
const arrowButton=$('arrowMode')
const defaultKeys=['[',']','\\']
const keyActions=['Back','Next','Pause/Play']
let bindings=JSON.parse(localStorage.getItem('playbackKeys')||'null')||defaultKeys
function displayKeys(){
  arrowButton.firstElementChild.replaceChildren(...bindings.map(key=>el('span','',key)))
  const rows=bindings.map((key,i)=>{
    const row=el('span','shortcutRow')
    row.append(el('kbd','',key),el('span','',keyActions[i]))
    return row
  })
  $('arrowHelp').replaceChildren(...rows)
  arrowButton.classList.toggle('longKeys',bindings.join('  ').length>11)
}
function showMode(active){
  arrowButton.setAttribute('aria-pressed',String(active))
  localStorage.setItem('bracketMode',String(active))
}
async function setArrowMode(enabled){
  arrowButton.disabled=true
  try{
    const active=await window.keyboardPlayer.arrows(enabled,bindings)
    showMode(active)
    if(enabled&&!active)toast('Could not enable playback shortcuts. Another app may be using them.')
  }catch(err){
    toast(err.message)
  }finally{
    arrowButton.disabled=false
  }
}
function readShortcut(e){
  const names={Space:'Space',ArrowUp:'Up',ArrowDown:'Down',ArrowLeft:'Left',ArrowRight:'Right',
    BracketLeft:'[',BracketRight:']',Backslash:'\\',Slash:'/',Semicolon:';',Quote:"'",Comma:',',
    Period:'.',Minus:'-',Equal:'=',Backquote:'`',NumpadAdd:'numadd',NumpadSubtract:'numsub',
    NumpadMultiply:'nummult',NumpadDivide:'numdiv',NumpadDecimal:'numdec',NumpadEnter:'Enter'}
  let key=names[e.code]
  if(/^Key[A-Z]$/.test(e.code))key=e.code.slice(3)
  if(/^Digit\d$/.test(e.code))key=e.code.slice(5)
  if(/^Numpad\d$/.test(e.code))key='num'+e.code.slice(6)
  if(/^(F([1-9]|1\d|2[0-4])|Enter|Insert|Delete|Home|End|PageUp|PageDown|Backspace|Tab)$/.test(e.code))key=e.code
  if(!key)return null
  return [e.ctrlKey&&'Ctrl',e.altKey&&'Alt',e.shiftKey&&'Shift',e.metaKey&&'Super',key].filter(Boolean).join('+')
}
async function editPlaybackKeys(event){
  event.preventDefault()
  if(arrowButton.disabled)return
  const wasOn=arrowButton.getAttribute('aria-pressed')==='true'
  arrowButton.disabled=true
  const box=el('dialog','keyEditor')
  const draft=[...bindings]
  const note=el('p','','Click a key, then press a new key or combination.')
  const error=el('small','keyError')
  error.setAttribute('role','alert')
  const controls=el('div','actions')
  const reset=el('button','','Reset defaults')
  const cancel=el('button','','Cancel')
  const save=el('button','accent','Save')
  let recording=-1
  const fields=[]
  function paint(){
    fields.forEach((field,i)=>{
      field.textContent=i===recording?'Press a key…':draft[i]
      field.classList.toggle('recording',i===recording)
    })
    save.disabled=recording!==-1||new Set(draft).size!==3
    error.textContent=new Set(draft).size!==3?'Choose a different shortcut for each action.':''
  }
  box.append(el('h2','','Playback shortcuts'),note)
  keyActions.forEach((label,i)=>{
    const line=el('div','keyLine')
    const field=el('button','keyField')
    field.setAttribute('aria-label','Change '+label)
    field.onclick=()=>{recording=i;paint()}
    fields.push(field)
    line.append(el('span','',label),field)
    box.append(line)
  })
  controls.append(reset,cancel,save)
  box.append(error,controls)
  document.body.append(box)
  box.onkeydown=e=>{
    if(recording<0||e.key==='Escape')return
    e.preventDefault()
    e.stopPropagation()
    if(e.repeat||['Control','Alt','Shift','Meta'].includes(e.key))return
    const key=readShortcut(e)
    if(!key){error.textContent='Try a letter, number, function key or navigation key.';return}
    draft[recording]=key
    recording=-1
    paint()
  }
  reset.onclick=()=>{recording=-1;draft.splice(0,3,...defaultKeys);paint()}
  cancel.onclick=()=>box.close()
  let saved=false
  box.onclose=async()=>{
    box.remove()
    arrowButton.disabled=false
    if(!saved&&wasOn)await setArrowMode(true)
  }
  save.onclick=async()=>{
    save.disabled=cancel.disabled=reset.disabled=true
    box.oncancel=e=>e.preventDefault()
    try{
      const available=await window.keyboardPlayer.arrows(true,draft)
      if(!available){error.textContent='One of these shortcuts is unavailable. Try another key.';return}
      if(!wasOn)await window.keyboardPlayer.arrows(false)
      bindings=[...draft]
      localStorage.setItem('playbackKeys',JSON.stringify(bindings))
      displayKeys()
      showMode(wasOn)
      saved=true
      box.close()
    }catch(err){error.textContent=err.message}
    finally{save.disabled=cancel.disabled=reset.disabled=false;box.oncancel=null}
  }
  paint()
  try{
    if(wasOn)await window.keyboardPlayer.arrows(false)
    box.showModal()
  }catch(err){box.remove();arrowButton.disabled=false;toast(err.message)}
}
arrowButton.oncontextmenu=editPlaybackKeys
arrowButton.onclick=()=>setArrowMode(arrowButton.getAttribute('aria-pressed')!=='true')
displayKeys()
if(localStorage.getItem('bracketMode')==='true')setArrowMode(true)

audio.onplay=()=>{
  $('play').textContent='Ⅱ'
}
audio.onpause=()=>$('play').textContent='▶'
audio.onended=()=>step(1)
audio.ontimeupdate=()=>{$('elapsed').textContent=fmt(audio.currentTime);$('duration').textContent=fmt(audio.duration);$('seek').value=audio.duration?audio.currentTime/audio.duration*100:0};
$('seek').oninput=()=>{if(Number.isFinite(audio.duration))audio.currentTime=Number($('seek').value)/100*audio.duration};
audio.volume=.75;$('volume').oninput=()=>audio.volume=Number($('volume').value)/100;

