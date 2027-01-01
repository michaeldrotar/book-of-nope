// Records public/media/demo.mp4 and demo.jpg, its first frame: a map is played and lost, played
// again and won, then built from a blank one in the editor.
//   npm i --no-save playwright ffmpeg-static
//   npm run media
// Uses the installed Chrome, and starts the game itself. Time and chance go only as the recording
// says, so every recording of the same game is the same. If the editor or the rules change, look
// through the video: the building and both runs are played from the steps below.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const { chromium } = await import('playwright')
const { default: ffmpeg } = await import('ffmpeg-static')

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const OUT = fileURLToPath(new URL('../public/media/', import.meta.url))
const FPS = 30

// How many frames of the video each part of the building gets. Filming takes longer, so parts are sped up.
const PARTS = { blank: 12, floor: 23, ends: 10, traps: 34, triggers: 23, wire1: 48, preview: 24, wire2: 28, wire3: 29, wire4: 40, done: 22 }

// The keys held in each run, and for how many steps of the game: 1 is nothing, 2 is right, 5 is right and jump.
const LOSE = [[1, 12], [2, 193], [1, 90]]
const WIN = [[1, 4], [2, 131], [5, 64], [2, 92], [5, 48], [2, 53], [5, 82]]

/** Runs in the page before the game: frames come only when the recording asks for one. */
function holdTime() {
  let now = 1000
  let waiting = []
  let id = 0
  let seed = 7
  performance.now = () => now
  window.requestAnimationFrame = (run) => { waiting.push([++id, run]); return id }
  window.cancelAnimationFrame = (gone) => { waiting = waiting.filter(([one]) => one !== gone) }
  Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  window.tick = (ms) => {
    now += ms
    const run = waiting
    waiting = []
    for (const [, frame] of run) frame(now)
  }
}

/** Builds the map in the editor, then plays it. Gives the pictures of both, and what the camera needs to know. */
async function film(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1240 }, deviceScaleFactor: 2 })
  page.on('pageerror', (error) => console.error(error.message))
  await page.addInitScript(holdTime)
  await page.goto(`${url}editor?new=1`)
  await page.waitForSelector('#palette button')
  await page.waitForTimeout(2500)
  const cdp = await page.context().newCDPSession(page)
  // Taking pictures here would otherwise put the page back to normal size, and the picture would blur.
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1240, deviceScaleFactor: 2, mobile: false })
  const ev = (code) => page.evaluate(code)
  const tick = (ms = 1000 / FPS) => ev(`tick(${ms})`)

  const mouse = (type, { x, y }, { held = false, alt = false } = {}) => cdp.send('Input.dispatchMouseEvent', {
    type, x, y, button: held || type !== 'mouseMoved' ? 'left' : 'none', buttons: held ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1, modifiers: alt ? 1 : 0,
  })
  async function key(name, code, number) {
    const press = { key: name, code, windowsVirtualKeyCode: number }
    await cdp.send('Input.dispatchKeyEvent', { type: name.length === 1 ? 'keyDown' : 'rawKeyDown', ...press, ...(name.length === 1 ? { text: name } : {}) })
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...press })
  }
  const digit = (n) => key(`${n}`, `Digit${n}`, 48 + n)
  const letter = (l) => key(l, `Key${l.toUpperCase()}`, l.toUpperCase().charCodeAt())
  const type = (text) => cdp.send('Input.insertText', { text })
  const rect = (find) => ev(`(({ x, y, width, height }) => ({ x, y, width, height }))((${find}).getBoundingClientRect())`)
  const middle = async (find) => { const { x, y, width, height } = await rect(find); return { x: x + width / 2, y: y + height / 2 } }
  async function click(find) {
    const at = await middle(find)
    await mouse('mouseMoved', at)
    await mouse('mousePressed', at, { held: true })
    await mouse('mouseReleased', at)
  }
  const id = (name) => `document.getElementById('${name}')`

  // A blank map gets a title, a note and four sheets.
  await tick()
  await click(id('map-tab'))
  for (const [field, text] of [['title', 'Mind the margin'], ['page-note', 'Walk to the door. That\'s it. Promise.']]) {
    await click(id(field))
    await ev(`${id(field)}.select()`)
    await type(text)
    await key('Tab', 'Tab', 9)
    await ev('document.activeElement.blur()')
  }
  await click(id('layers-tab'))
  for (let i = 0; i < 3; i++) await click(id('add-layer'))
  /** Picks a sheet. 0 is the bottom one. */
  async function sheet(i) {
    const find = `[...document.querySelectorAll('.layer-select')].at(${-1 - i})`
    await ev(`${find}.scrollIntoView({ block: 'nearest' })`)
    await click(find)
  }
  await sheet(1)
  await tick()

  // Filming.
  const clip = { x: 0, y: 92, width: 1400, height: 900 }
  const building = []
  const marks = {}
  let paper
  let hand = await middle(id('page'))
  let held = false
  async function measure() {
    const { x, y, width } = await rect(id('page'))
    const cell = width / 40
    paper = { x: x + 4 * cell, y: y + 4 * cell, cell }
  }
  await measure()
  const mark = (name) => { marks[name] = building.length }
  const at = (x, y) => ({ x: paper.x + (x + 0.5) * paper.cell, y: paper.y + (y + 0.5) * paper.cell })
  async function shoot() {
    await tick()
    await measure()
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 97, optimizeForSpeed: true, clip: { ...clip, scale: 1 } })
    building.push({ hand, held, paper, picture: `data:image/jpeg;base64,${data}` })
  }
  const hold = async (frames) => { for (let i = 0; i < frames; i++) await shoot() }
  async function go(to) {
    hand = to
    await mouse('mouseMoved', to, { held })
  }
  async function glide(to, frames) {
    const from = hand
    for (let i = 1; i <= frames; i++) {
      const t = i / frames
      const k = t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t)
      await go({ x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k })
      await shoot()
    }
  }
  async function press(alt) {
    held = true
    await mouse('mousePressed', hand, { held, alt })
  }
  async function lift() {
    held = false
    await mouse('mouseReleased', hand)
  }
  /** Draws along cells, spread over that many frames. */
  async function draw(cells, frames) {
    await go(at(...cells[0]))
    await press()
    let done = 0
    for (let i = 1; i <= frames; i++) {
      const to = Math.round((i / frames) * (cells.length - 1))
      while (done < to) await go(at(...cells[++done]))
      await shoot()
    }
    await lift()
  }
  async function dot(x, y, travel, rest = 1) {
    await glide(at(x, y), travel)
    await press()
    await lift()
    await hold(rest)
  }
  /** Every cell of a block, up one column and down the next. */
  const block = (x0, x1, y0, y1) => Array.from({ length: x1 - x0 + 1 }, (_, i) => {
    const column = Array.from({ length: y1 - y0 + 1 }, (_, j) => [x0 + i, y0 + j])
    return i % 2 ? column.reverse() : column
  }).flat()

  mark('blank')
  await go(at(16, 8))
  await hold(8)
  await glide(await middle(`document.querySelector('#palette button')`), 9)
  await press()
  await hold(2)
  await lift()
  await hold(1)

  mark('floor')
  await glide(at(0, 14), 7)
  await draw(block(0, 9, 14, 17), 10)
  await draw(block(10, 11, 14, 17), 3)
  await draw(block(12, 24, 14, 17), 12)
  await draw([[25, 17], [25, 16], [25, 15], [26, 15], [26, 16], [26, 17]], 2)
  await draw(block(27, 31, 14, 17), 5)
  await hold(2)

  mark('ends')
  await sheet(3)
  await digit(4)
  await dot(2, 13, 7)
  await digit(3)
  await dot(29, 13, 8)

  mark('traps')
  await sheet(1)
  await digit(7)
  await dot(12, 13, 7)
  await digit(8)
  await dot(14, 13, 3)
  await digit(0)
  await dot(18, 13, 4)
  await digit(6)
  await glide(at(15, 11), 4)
  await draw([[15, 11], [16, 11], [17, 11]], 3)
  await digit(9)
  await glide(at(25, 14), 6)
  await draw([[25, 14], [26, 14]], 2)
  await digit(1)
  // The block that drops is in the second color.
  await letter('x')
  await glide(at(24, 5), 6)
  await draw(block(24, 27, 5, 6), 4)
  await digit(2)
  await letter('r')
  await letter('r')
  await glide(at(25, 7), 3)
  await draw([[25, 7], [26, 7]], 2)
  await letter('r')
  await letter('r')
  await sheet(0)
  await dot(21, 14, 6, 3)
  await sheet(3)
  await letter('c')
  await dot(26, 12, 5)
  await dot(17, 10, 5, 2)

  mark('triggers')
  await sheet(2)
  await digit(5)
  await dot(10, 13, 7, 3)
  await dot(16, 10, 6, 2)
  await glide(at(19, 9), 4)
  await draw([[19, 9], [19, 10], [19, 11], [19, 12], [19, 13]], 4)
  await glide(at(23, 11), 4)
  await draw([[23, 11], [23, 12], [23, 13]], 3)
  await hold(4)

  // Wiring. The hand stays where it is while the speeds are typed.
  const cue = '.cue.active'
  async function speed(value) {
    const rows = await ev(`document.querySelectorAll('${cue} .cue-row').length`)
    for (let i = 0; i < rows; i++) {
      const box = `document.querySelectorAll('${cue} .cue-row')[${i}].querySelector('.cue-speed input')`
      await ev(`${box}.scrollIntoView({ block: 'nearest' })`)
      await click(box)
      await ev('document.activeElement.select()')
      await type(`${value}`)
      await key('Enter', 'Enter', 13)
    }
  }
  async function aside(work) {
    const was = hand
    await work()
    await go(was)
  }
  await letter('v')
  await letter('t')
  mark('wire1')
  await glide(at(10, 13), 12)
  await press()
  await lift()
  await hold(7)
  await glide(at(10, 15), 8)
  await press()
  await hold(2)
  await glide(at(10, 20), 15)
  await lift()
  await hold(12)
  await aside(() => speed(25))
  await tick()
  mark('preview')
  await aside(async () => {
    await ev(`document.querySelector('${cue}').scrollIntoView({ block: 'nearest' })`)
    await click(`[...document.querySelectorAll('${cue} button')].find((b) => b.textContent.trim().startsWith('▶ Preview'))`)
    await hold(31)
  })
  mark('wire2')
  await letter('t')
  await glide(at(19, 11), 10)
  await press()
  await lift()
  await hold(4)
  // Alt-click reaches the block first, then the spike under it.
  await aside(async () => {
    await go(at(21, 14))
    for (let i = 0; i < 2; i++) {
      await press(true)
      await lift()
    }
  })
  await glide(at(21, 14), 7)
  await press()
  await hold(1)
  await glide(at(21, 13), 7)
  await lift()
  await hold(7)
  await aside(() => speed(18))
  mark('wire3')
  await glide(at(16, 10), 7)
  await press()
  await lift()
  await hold(3)
  await glide(at(15, 11), 4)
  await press()
  await glide(at(16, 11), 5)
  await lift()
  await hold(2)
  await glide(at(18, 13), 5)
  await press()
  await glide(at(15, 13), 8)
  await lift()
  await hold(6)
  await aside(() => speed(3))
  mark('wire4')
  await glide(at(23, 12), 10)
  await press()
  await lift()
  await hold(3)
  await glide(at(22, 4), 7)
  await press()
  await glide(at(28, 8), 8)
  await lift()
  await hold(2)
  await glide(at(25, 6), 4)
  await press()
  await glide(at(25, 9), 11)
  await lift()
  await hold(11)
  await aside(() => speed(6))
  mark('done')
  await key('Escape', 'Escape', 27)
  await glide(await middle(id('play-mode')), 14)
  await press()
  await hold(12)
  mark('end')
  await lift()
  await tick(0)
  console.log('built')

  // Playing it.
  const playing = []
  const shootGame = async () => playing.push(await ev(`${id('page')}.toDataURL('image/png')`))
  await ev('document.activeElement?.blur()')
  await tick(0)
  await shootGame()
  async function run(script, over) {
    const down = new Set()
    let taken = 0
    for (const [keys, steps] of [...script, [0, 900]]) {
      const want = new Set([...(keys % 3 === 2 ? ['ArrowRight'] : []), ...(keys >= 3 ? ['Space'] : [])])
      for (let i = 0; i < steps; i++) {
        for (const code of ['ArrowRight', 'Space']) if (want.has(code) !== down.has(code)) {
          await ev(`dispatchEvent(new KeyboardEvent('${want.has(code) ? 'keydown' : 'keyup'}', { code: '${code}', key: '${code}', bubbles: true, cancelable: true }))`)
          want.has(code) ? down.add(code) : down.delete(code)
        }
        await tick(1000 / 120 + 1e-7)
        if (++taken % 4) continue
        await shootGame()
        if (await ev(over)) return
      }
    }
    throw new Error('A run no longer ends the way it did. Change its steps.')
  }
  await run(LOSE, `/Fresh page/.test(${id('message')}.textContent)`)
  await run(WIN, `!${id('ending-actions')}.hidden`)
  await mouse('mouseMoved', { x: 5, y: 5 })
  for (let i = 0, after = 0; i < 240 && after < 9; i++) {
    await tick()
    await shootGame()
    if (!(await ev(`${id('watch-replay')}.hidden`))) after++
  }
  console.log('played')
  await page.close()
  return { clip, building, marks, playing }
}

/** Gives every frame of the video: the game first, then the building, followed by the camera. */
async function* cut(browser, { clip, building, marks, playing }) {
  const names = [...Object.keys(PARTS), 'end']
  const start = {}
  const frames = playing.map((picture) => ({ picture }))
  names.slice(0, -1).forEach((name, i) => {
    start[name] = frames.length
    const [from, to] = [marks[name], marks[names[i + 1]]]
    const span = name === 'preview' ? 26 : to - from
    for (let j = 0; j < PARTS[name]; j++) frames.push({ shot: Math.min(to - 1, from + Math.floor(((j + (name === 'done' ? 1 : 0.5)) * span) / PARTS[name])) })
  })
  start.end = frames.length

  const { paper } = building[0]
  const cells = (x, y, width) => [paper.x + x * paper.cell, paper.y + y * paper.cell, width * paper.cell]
  const WHOLE = cells(0, 0, 32)
  const WIDE = [10, 94, 1380]
  // When each move of the camera starts, how many frames it takes, and where it ends.
  const moves = [
    [start.blank + 2, 13, WIDE], [start.ends + 4, 13, cells(7.6, 4, 24.4)], [start.wire1 - 3, 14, cells(1.4, 11.4, 19.4)],
    [start.wire2 - 1, 12, cells(11, 6.6, 17)], [start.wire4 - 2, 12, cells(15.6, 4.7, 17.2)], [start.done - 2, 12, WIDE], [start.end - 9, 8, WHOLE],
  ]
  function camera(frame) {
    let [x, y, width] = WHOLE
    for (const [from, length, to] of moves) {
      const t = Math.max(0, Math.min(1, (frame - from) / length))
      const k = t * t * (3 - 2 * t)
      if (!k) continue
      const next = width * (to[2] / width) ** k
      const share = Math.abs(to[2] - width) < 0.01 ? k : (next - width) / (to[2] - width)
      x += (to[0] - x) * share
      y += (to[1] - y) * share
      width = next
    }
    return [x, y, width]
  }

  const page = await browser.newPage()
  await page.evaluate(() => {
    const out = Object.assign(document.createElement('canvas'), { width: 960, height: 540 })
    const pen = out.getContext('2d', { alpha: false })
    pen.imageSmoothingQuality = 'high'
    window.paint = async ({ picture, view, clip, hand, held, since }) => {
      const image = await createImageBitmap(await (await fetch(picture)).blob())
      if (!view) pen.drawImage(image, 0, 0, 960, 540)
      else {
        const [left, top, width] = view
        const zoom = 960 / width
        pen.fillStyle = '#ece3d3'
        pen.fillRect(0, 0, 960, 540)
        pen.drawImage(image, (clip.x - left) * zoom, (clip.y - top) * zoom, clip.width * zoom, clip.height * zoom)
        const [x, y] = [(hand.x - left) * zoom, (hand.y - top) * zoom]
        if (since < 8) {
          pen.strokeStyle = `rgba(52, 95, 135, ${(1 - since / 8) * 0.9})`
          pen.lineWidth = 3
          pen.beginPath()
          pen.arc(x, y, 8 + (20 * since) / 8, 0, 7)
          pen.stroke()
        }
        // The pointer.
        pen.save()
        pen.translate(x, y)
        pen.scale(held ? 1.5 : 1.7, held ? 1.5 : 1.7)
        pen.beginPath()
        for (const [a, b] of [[0, 0], [0, 17], [4, 13.3], [6.6, 19.4], [9.6, 18.1], [7, 12.2], [12.4, 12.2]]) pen.lineTo(a, b)
        pen.closePath()
        Object.assign(pen, { shadowColor: '#0005', shadowBlur: 4, shadowOffsetY: 2, fillStyle: '#29232a' })
        pen.fill()
        Object.assign(pen, { shadowColor: 'transparent', strokeStyle: '#fff', lineWidth: 1.5, lineJoin: 'round' })
        pen.stroke()
        pen.restore()
      }
      image.close()
      return out.toDataURL('image/png')
    }
  })
  let pressed = -99
  for (const [i, { picture, shot }] of frames.entries()) {
    let job = { picture }
    if (shot !== undefined) {
      for (let q = (frames[i - 1].shot ?? 0) + 1; q <= shot; q++) if (building[q].held && !building[q - 1].held) pressed = i
      const { hand, held } = building[shot]
      job = { picture: building[shot].picture, view: camera(i), clip, hand, held, since: i - pressed }
    }
    yield Buffer.from((await page.evaluate((job) => window.paint(job), job)).split(',')[1], 'base64')
  }
  await page.close()
}

function encode(args) {
  const run = spawn(ffmpeg, ['-y', '-loglevel', 'error', ...args], { stdio: ['pipe', 'inherit', 'inherit'] })
  return { input: run.stdin, done: once(run, 'close').then(([code]) => { if (code) throw new Error(`ffmpeg: ${code}`) }) }
}

const server = await createServer({ root: ROOT, logLevel: 'error', server: { port: 5393, hmr: false, watch: null } })
let browser
try {
  await server.listen()
  browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio', '--hide-scrollbars', '--force-color-profile=srgb'] })
  const shots = await film(browser, server.resolvedUrls.local[0])
  mkdirSync(OUT, { recursive: true })
  const video = encode([
    '-f', 'image2pipe', '-c:v', 'png', '-framerate', `${FPS}`, '-i', '-', '-an', '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'veryslow', '-crf', '25', '-g', '90',
    '-movflags', '+faststart', `${OUT}demo.mp4`,
  ])
  for await (const frame of cut(browser, shots)) if (!video.input.write(frame)) await once(video.input, 'drain')
  video.input.end()
  await video.done
  await encode(['-i', `${OUT}demo.mp4`, '-frames:v', '1', '-vf', 'scale=in_color_matrix=bt709:out_color_matrix=bt601:out_range=pc,format=yuvj420p', '-q:v', '3', `${OUT}demo.jpg`]).done
} finally {
  await browser?.close()
  await server.close()
}
