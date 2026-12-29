// Both displays share a single sample of the player's audio.
function attachSpectrum(player) {
  const footer = document.getElementById('playerSpectrum')
  const count = 80
  const levels = new Float32Array(count)
  let context, analyser, bins, boundaries, animation, row

  function connect() {
    context = new AudioContext()
    analyser = context.createAnalyser()
    analyser.fftSize = 4096
    analyser.smoothingTimeConstant = 0.62
    analyser.minDecibels = -88
    analyser.maxDecibels = -18
    bins = new Uint8Array(analyser.frequencyBinCount)
    const upper = Math.min(16000, context.sampleRate / 2)
    boundaries = Array.from({length: count + 1}, (_, i) =>
      Math.round(36 * (upper / 36) ** (i / count) * analyser.fftSize / context.sampleRate))
    const source = context.createMediaElementSource(player)
    source.connect(context.destination)
    source.connect(analyser)
  }

  function draw(canvas) {
    if (!canvas || !canvas.offsetWidth) return
    const scale = window.devicePixelRatio
    const width = Math.round(canvas.clientWidth * scale)
    const height = Math.round(canvas.clientHeight * scale)
    const pen = canvas.getContext('2d')
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
      const gradient = pen.createLinearGradient(0, 0, width, 0)
      gradient.addColorStop(0, '#9d143d')
      gradient.addColorStop(.21, '#fc4671')
      gradient.addColorStop(.48, '#cf193e')
      gradient.addColorStop(.72, '#ff7163')
      gradient.addColorStop(1, '#a81238')
      canvas.spectrumGradient = gradient
      pen.fillStyle = gradient
    }
    pen.clearRect(0, 0, width, height)
    const bars = Math.min(220, Math.floor(canvas.clientWidth / 4))
    const pitch = width / bars
    for (let i = 0; i < bars; i++) {
      const position = i * (count - 1) / (bars - 1)
      const left = Math.floor(position)
      const level = levels[left] + (levels[Math.min(left + 1, count - 1)] - levels[left]) * (position - left)
      const h = Math.round(level * (height - 2))
      if (h < 1) continue
      const x = Math.round(i * pitch)
      const w = Math.max(1, Math.round((i + 1) * pitch) - x - Math.round(scale))
      pen.globalAlpha = .18
      pen.fillRect(x, height - h * 1.4, w, h * 1.4)
      pen.globalAlpha = .93
      pen.fillRect(x, height - h, w, h)
      pen.globalAlpha = .36
      pen.fillStyle = '#ffdbce'
      pen.fillRect(x, height - h, w, Math.min(h, Math.ceil(scale)))
      pen.fillStyle = canvas.spectrumGradient
    }
    pen.globalAlpha = 1
  }

  function frame() {
    analyser.getByteFrequencyData(bins)
    for (let i = 0; i < count; i++) {
      let peak = 0
      const end = Math.max(boundaries[i] + 1, boundaries[i + 1])
      for (let j = boundaries[i]; j < end; j++) peak = Math.max(peak, bins[j])
      const target = (peak / 255) ** 1.55
      levels[i] += (target - levels[i]) * (target > levels[i] ? .6 : .17)
    }
    if (!row?.isConnected) row = document.querySelector('.current .trackSpectrum')
    draw(row)
    draw(footer)
    animation = requestAnimationFrame(frame)
  }

  function stop() {
    cancelAnimationFrame(animation)
    levels.fill(0)
    for (const canvas of document.querySelectorAll('.spectrum')) {
      canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height)
    }
  }
  player.addEventListener('playing', async () => {
    try {
      if (!context) connect()
      if (context.state === 'suspended') await context.resume()
      cancelAnimationFrame(animation)
      if (!player.paused) frame()
    } catch (error) {
      console.error('Audio visualizer unavailable', error)
    }
  })
  for (const event of ['pause', 'ended', 'emptied', 'waiting', 'error']) {
    player.addEventListener(event, stop)
  }
}
attachSpectrum(document.getElementById('audio'))
