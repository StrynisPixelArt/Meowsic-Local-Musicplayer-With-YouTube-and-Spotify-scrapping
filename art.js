const covers=new Map()
let artworkDB
async function loadArtwork(){
  const opening=indexedDB.open('meowsic-art',1)
  opening.onupgradeneeded=()=>opening.result.createObjectStore('pictures',{keyPath:'id'})
  artworkDB=await req(opening)
  for(const entry of await req(artworkDB.transaction('pictures').objectStore('pictures').getAll())){
    covers.set(entry.id,entry)
  }
}
function picture(node,id){
  const entry=covers.get(id)
  if(!entry?.src)return
  const image=el('img','art')
  image.draggable=false
  image.alt=''
  image.src=entry.src
  node.replaceChildren(image)
  node.classList.add('pictured')
  node.style.filter='none'
}
function refreshPictures(){
  document.querySelectorAll('[data-cover]').forEach(node=>picture(node,node.dataset.cover))
  nowCover()
}
function nowCover(){
  $('mini').replaceChildren()
  $('mini').classList.remove('pictured')
  picture($('mini'),current)
}
async function thumbnail(file){
  const image=await createImageBitmap(file)
  try{
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=Math.min(512,image.width,image.height)
    const side=Math.min(image.width,image.height)
    canvas.getContext('2d').drawImage(image,(image.width-side)/2,(image.height-side)/2,side,side,0,0,canvas.width,canvas.height)
    return canvas.toDataURL('image/webp',.92)
  }finally{image.close()}
}
async function savePicture(id,src,manual){
  const entry={id,src,manual}
  await req(artworkDB.transaction('pictures','readwrite').objectStore('pictures').put(entry))
  covers.set(id,entry)
}
async function readCover(track){
  if(covers.has(track.id))return
  let src=null
  try{
    const {common}=await tags.parseBlob(track.blob,{skipPostHeaders:true})
    const cover=tags.selectCover(common.picture)
    if(cover)src=await thumbnail(new Blob([cover.data],{type:cover.format}))
  }catch{return}
  if(!covers.has(track.id)&&tracks.includes(track))await savePicture(track.id,src,false)
}
async function scan(){
  for(const track of tracks){
    if(covers.has(track.id))continue
    await readCover(track)
    if(covers.get(track.id)?.src)refreshPictures()
  }
}
function choosePicture(id){
  const picker=el('input')
  picker.type='file'
  picker.accept='image/png,image/jpeg,image/webp,image/gif,image/bmp'
  picker.onchange=async()=>{
    if(!picker.files.length)return
    try{
      const src=await thumbnail(picker.files[0])
      await savePicture(id,src,true)
      render()
      toast('Picture saved')
    }catch(err){toast('Could not save picture. '+err.message)}
  }
  picker.click()
}
function listMenu(list,e){
  selectPlaylist(list)
  e.preventDefault()
  popup.replaceChildren()
  const button=el('button','','Choose playlist picture')
  button.onclick=()=>{popup.hidePopover();choosePicture(list.id)}
  const remove=el('button','danger','Delete playlist')
  remove.onclick=()=>{
    popup.hidePopover()
    deletePlaylist(list).catch(err=>toast(err.message))
  }
  const rename=el('button','','Rename playlist')
  rename.onclick=()=>{popup.hidePopover();renameItem(list,'playlist')}
  popup.append(rename,button,remove)
  showMenu(e)
}
function listHeader(){
  const list=activeList()
  $('listPicture')?.remove()
  if(!list)return
  const button=el('button','listPicture','＋ Add picture')
  button.id='listPicture'
  button.title='Choose playlist picture'
  button.onclick=()=>choosePicture(list.id)
  picture(button,list.id)
  $('viewTitle').before(button)
}

