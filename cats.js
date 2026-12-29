// Decode once so each click can restart on frame zero regardless of the GIF's loop flag.
async function loadCatClip(name) {
  const response = await fetch(name + '.gif')
  if (!response.ok) throw new Error('Could not load ' + name)
  const decoder = new ImageDecoder({
    type: 'image/gif',
    data: await response.arrayBuffer(),
    preferAnimation: true
  })
  const frames = []
  try {
    await decoder.tracks.ready
    for (let frameIndex = 0; frameIndex < decoder.tracks.selectedTrack.frameCount; frameIndex++) {
      const { image } = await decoder.decode({ frameIndex })
      frames.push({ image, delay: image.duration / 1000 || 100 })
    }
    return frames
  } finally {
    decoder.close()
  }
}

async function animateCat(canvas, name) {
  const [idle, first, second] = await Promise.all(
    ['Idle', 'Animation1', 'Animation2'].map(suffix => loadCatClip(name + suffix))
  )
  const reactions = [first, second]
  const context = canvas.getContext('2d')
  let clip = idle
  let next = 0
  let index = 0
  let timer

  function showFrame() {
    const frame = clip[index]
    context.clearRect(0, 0, canvas.width, canvas.height)
    context.drawImage(frame.image, 0, 0)
    timer = setTimeout(() => {
      index++
      if (index === clip.length) {
        clip = idle
        index = 0
      }
      showFrame()
    }, frame.delay)
  }

  canvas.setAttribute('role','button')
  canvas.tabIndex = 0
  canvas.title = 'Click for a reaction'
  canvas.onkeydown = event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      canvas.click()
    }
  }
  canvas.addEventListener('click', () => {
    if (clip !== idle) return
    clearTimeout(timer)
    clip = reactions[next]
    next = (next + 1) % reactions.length
    index = 0
    showFrame()
  })
  showFrame()
}

for (const color of ['Black', 'White']) {
  const canvas = document.getElementById(color.toLowerCase() + 'Cat')
  animateCat(canvas, color + 'Cat').catch(error => console.error(error))
}

