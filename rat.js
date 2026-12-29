(() => {
  const cheese = document.createElement('button')
  cheese.id = 'cheese'
  cheese.title = 'Catch the rat!'
  cheese.setAttribute('aria-label',cheese.title)
  const wedge = new Image()
  wedge.alt = ''
  wedge.src = 'Cheese.png'
  wedge.draggable = false
  cheese.append(wedge)
  document.getElementById('viewTitle').after(cheese)

  const rat = document.createElement('button')
  rat.id = 'flyingRat'
  rat.setAttribute('aria-label','Catch the rat')
  const spin = new Image()
  spin.alt = ''
  spin.draggable = false
  spin.src = 'rat-spin.gif'
  rat.append(spin)
  const caught = new Image()
  caught.id = 'caughtRat'
  caught.alt = ''
  caught.src = 'RatCaught.png'
  caught.draggable = false
  let phase = 'ready'
  let frame
  let x, y, vx, vy, lastTime, speed, nextTurn

  function setHeading(angle, time) {
    vx = speed * Math.cos(angle)
    vy = speed * Math.sin(angle)
    nextTurn = time + 350 + Math.random() * 850
  }

  function fly(time) {
    if (phase !== 'flying') return
    const dt = Math.min(.05, (time - lastTime) / 1000)
    lastTime = time
    const right = innerWidth - rat.offsetWidth
    const bottom = innerHeight - rat.offsetHeight
    if (time >= nextTurn) {
      // Steer left or right without changing the speed.
      const turn = (Math.random() < .5 ? -1 : 1) * (.45 + Math.random() * 1.85)
      setHeading(Math.atan2(vy, vx) + turn, time)
    }
    x += vx * dt
    y += vy * dt
    if (x >= right || x <= 0) vx = x <= 0 ? Math.abs(vx) : -Math.abs(vx)
    if (y >= bottom || y <= 0) vy = y <= 0 ? Math.abs(vy) : -Math.abs(vy)
    x = Math.max(0, Math.min(x, right))
    y = Math.max(0, Math.min(y, bottom))
    rat.style.transform = 'translate3d('+x+'px,'+y+'px,0)'
    spin.style.transform = vx > 0 ? 'scaleX(-1)' : 'scaleX(1)'
    frame = requestAnimationFrame(fly)
  }

  cheese.onclick = () => {
    if (phase !== 'ready') return
    phase = 'flying'
    cheese.setAttribute('aria-disabled','true')
    const bounds = cheese.getBoundingClientRect()
    document.body.append(rat)
    x = bounds.right + 8
    y = bounds.top
    speed = 2 * Math.hypot(160 + Math.random()*45, 100 + Math.random()*55)
    lastTime = performance.now()
    const inward = x < innerWidth / 2 ? 0 : Math.PI
    setHeading(inward + (Math.random() - .5) * 2.4, lastTime)
    fly(lastTime)
  }

  function follow(e) {
    const size = caught.offsetWidth
    const left = e.clientX + size + 8 > innerWidth ? e.clientX - size - 4 : e.clientX + 6
    const top = Math.min(innerHeight - size, Math.max(0, e.clientY - 5))
    caught.style.transform = 'translate3d('+left+'px,'+top+'px,0)'
  }
  rat.onclick = e => {
    if (phase !== 'flying') return
    phase = 'caught'
    cancelAnimationFrame(frame)
    const bounds = rat.getBoundingClientRect()
    rat.remove()
    document.body.append(caught)
    follow(e.detail ? e : {clientX:bounds.left,clientY:bounds.top})
    window.addEventListener('pointermove',follow,true)
    const fade = caught.animate([{opacity:1},{opacity:0}],{
      delay:3000,duration:550,easing:'ease-out',fill:'both'
    })
    fade.onfinish = () => {
      window.removeEventListener('pointermove',follow,true)
      caught.remove()
      fade.cancel()
      phase = 'ready'
      cheese.removeAttribute('aria-disabled')
    }
  }
})()
