// Builds HexFleet's cartridge label (label/), on the AC6502 label template: AC6502-VCS's Cart Label Template, 3 x 1½ in with
// R3 corners, the art run 1.5 mm past the cut, and a white strip along the bottom for the symbols (label/README.md). Run with
// `make label`.
//
// The art is the HexFleet app's own, drawn the way its App Store header is: the app's store art script
// (../HexFleet/store/creative/build.mjs) draws the ships in Skia at full size, with its hexes, beams, hits and backdrop, and this
// lays them out for the label instead. The title is the cart's own HEXFLEET wordmark, from itch/banner.png, drawn pixel for pixel
// as squares so it stays sharp at any size. Needs ../HexFleet (with its node_modules), Google Chrome and ffmpeg.
//
// Writes:
//   label/label.png          to print: 936 x 486 at 300 dpi, the label with its bleed (cut 18 px in all round)
//   label/label-preview.png  the label as it looks cut: 900 x 450 with its rounded corners, on transparency
//   label/work/label-1200.png  the same as label.png at 1200 dpi, for a printer that takes more (not kept in git)
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const app = join(root, '..', 'HexFleet')
const out = join(root, 'label')
const work = join(out, 'work')
mkdirSync(work, { recursive: true })
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

// The store art script's pieces, without running it: its own folder kept (it finds the app from there), its work folder moved
// here, and its last lines (which draw the store art) left off
const storeScript = join(app, 'store/creative/build.mjs')
let source = readFileSync(storeScript, 'utf8')
const patch = (from, to) => {
  if (!source.includes(from)) throw new Error(`${storeScript} has changed: no ${JSON.stringify(from)}`)
  source = source.replace(from, to)
}
patch('const HERE = path.dirname(fileURLToPath(import.meta.url))', `const HERE = ${JSON.stringify(dirname(storeScript))}`)
patch("const WORK = path.join(OUT, 'creative')", `const WORK = ${JSON.stringify(work)}`)
source = source.slice(0, source.indexOf('const only = process.argv[2]'))
source += '\nexport { CK, renderShip, hexCenter, hexPoints, grid, tile, beam, flare, flareDef, torpedo, trailDef, FILTERS, LIGHT, along, facing, backdrop }\n'
const piecesFile = join(work, 'store-art.mjs')
writeFileSync(piecesFile, source)
const { CK, renderShip, hexCenter, hexPoints, grid, tile, beam, flare, flareDef, torpedo, trailDef, FILTERS, LIGHT, along, facing, backdrop } = await import(pathToFileURL(piecesFile).href)

// --- The template, at 1200 dpi (four times the 300 dpi print) ---

const MM = 1200 / 25.4
const W = 3744 // 936 at 300 dpi: 76.2 mm and 1.524 mm of bleed either side
const H = 1944 // 486 at 300 dpi
const BLEED = 72
const TRIM = { x: BLEED, y: BLEED, w: W - 2 * BLEED, h: H - 2 * BLEED }
const SAFE = 2 * MM // words and logos this far in from the cut
const STRIP = TRIM.y + TRIM.h - 11.2 * MM // the white strip, from here down
const TILE = 7.2 * MM
const GAP = 0.6 * MM
const SYMBOLS = [
  ['VDP', 1], // needs the PICOVDP, with BIOS 2.x
  ['JOY or KEY', 2], // needs a joystick or a keyboard
  ['SID outline', 1], // sound if there's a SID
  ['SER outline', 1] // link and dial play on the serial port, if it's fitted
]

// --- The wordmark: itch/banner.png is the title screen's at 4x; read back to the screen's own pixels ---

const banner = CK.MakeImageFromEncoded(readFileSync(join(root, 'itch/banner.png')))
const bw = banner.width()
const bh = banner.height()
const rgba = banner.readPixels(0, 0, { width: bw, height: bh, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB })
const on = (x, y) => rgba[(y * bw + x) * 4 + 3] > 127
let [x0, y0, x1, y1] = [bw, bh, -1, -1]
for (let y = 0; y < bh; y++)
  for (let x = 0; x < bw; x++)
    if (on(x, y)) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)]
const UNIT = 4
const cols = (x1 - x0 + 1) / UNIT
const rows = (y1 - y0 + 1) / UNIT
if (!Number.isInteger(cols) || !Number.isInteger(rows)) throw new Error('itch/banner.png is no longer the wordmark at 4x')
const ink = [...rgba.slice((y0 * bw + x0) * 4, (y0 * bw + x0) * 4 + 3)]
const cells = []
for (let r = 0; r < rows; r++)
  for (let c = 0; c < cols; c++) if (on(x0 + c * UNIT + 1, y0 + r * UNIT + 1)) cells.push([c, r])

// The wordmark's squares at `px` each, as one path
const wordmark = px => cells.map(([c, r]) => `M${c * px} ${r * px}h${px}v${px}h${-px}z`).join('')

// --- The picture ---

const TITLE_PX = Math.round((5.8 * MM) / rows) // a screen pixel of the wordmark, about 6 mm tall
const title = { w: cols * TITLE_PX, h: rows * TITLE_PX }
title.x = Math.round((W - title.w) / 2)
title.y = Math.round(TRIM.y + SAFE + 0.6 * MM)

// The App Store header's battle: a duel either side of the middle, and a ship lower down on each flank, under the title and clear
// of the strip
const R = 210
const SHIP = R * 1.95
const origin = { x: W / 2, y: 742 }
const at = (q, r) => hexCenter(origin, R, q, r)
const vanguard = at(-1, 0)
const raiders = at(1, 0)
const swarm = at(-3, 1)
const wraiths = at(2, 1)
const hit = along(raiders, vanguard, SHIP * 0.44)
const muzzle = along(vanguard, raiders, SHIP * 0.47)
const wraithHit = along(raiders, wraiths, SHIP * 0.3)
const wraithMuzzle = along(wraiths, raiders, SHIP * 0.36)
const torpedoFrom = along(swarm, raiders, SHIP * 0.5)
const torpedoAt = along(swarm, raiders, 760)
const factions = ['vanguard', 'raiders', 'swarm', 'wraiths']

const ship = (faction, { x, y }, angle) => {
  const file = renderShip(faction, { size: SHIP, angle })
  const side = Math.round(SHIP * 3)
  return `<img src="${pathToFileURL(file).href}" style="position:absolute;left:${Math.round(x - side / 2)}px;top:${Math.round(y - side / 2)}px;width:${side}px;height:${side}px">`
}

const defs = `${FILTERS}${factions.map(f => flareDef(LIGHT[f])).join('')}${trailDef(LIGHT.swarm, torpedoFrom, torpedoAt)}`
const board = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="position:absolute;inset:0"><defs>${defs}<radialGradient id="fade" cx="50%" cy="42%" r="64%"><stop offset="0.4" stop-color="white"/><stop offset="1" stop-color="black"/></radialGradient><mask id="gridMask"><rect width="${W}" height="${H}" fill="url(#fade)"/></mask></defs><g mask="url(#gridMask)">${grid(W, H, origin, R, 0.17)}</g>${factions.map(f => tile({ vanguard, raiders, swarm, wraiths }[f], R, LIGHT[f])).join('')}</svg>`
const effects = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="position:absolute;inset:0;z-index:5"><defs>${defs}</defs>${beam(muzzle, hit, LIGHT.vanguard, 0.9)}${beam(wraithMuzzle, wraithHit, LIGHT.wraiths, 0.8)}${flare(hit, LIGHT.vanguard, 100)}${flare(wraithHit, LIGHT.wraiths, 74)}${torpedo(torpedoFrom, torpedoAt, LIGHT.swarm, 24)}</svg>`
const ships = [ship('vanguard', vanguard, facing(vanguard, raiders)), ship('raiders', raiders, facing(raiders, vanguard)), ship('swarm', swarm, facing(swarm, raiders)), ship('wraiths', wraiths, facing(wraiths, raiders))].join('')
const bg = backdrop('large-magellanic-cloud-pia07136.jpg', W, H, 'x=(iw-ow)/2:y=(ih-oh)/2+80', 1.1)

// The wordmark: a dark edge so it reads over anything, the cart's cyan, and a little of its glow
const shape = wordmark(TITLE_PX)
const edge = TITLE_PX * 0.9
const words = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="position:absolute;inset:0;z-index:10"><defs><filter id="titleGlow" filterUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><feGaussianBlur stdDeviation="${TITLE_PX * 1.6}"/></filter></defs><g transform="translate(${title.x} ${title.y})"><path d="${shape}" fill="rgb(${ink})" opacity="0.55" filter="url(#titleGlow)"/><path d="${shape}" fill="#05070e" stroke="#05070e" stroke-width="${edge * 2}" stroke-linejoin="miter" transform="translate(0 ${TITLE_PX * 0.7})"/><path d="${shape}" fill="#05070e" stroke="#05070e" stroke-width="${edge * 2}" stroke-linejoin="miter"/><path d="${shape}" fill="rgb(${ink})"/></g></svg>`

// The strip and its symbols, centered, 0.6 mm apart, 2 mm up from the cut
const widths = SYMBOLS.map(([, tiles]) => tiles * TILE)
const top = TRIM.y + TRIM.h - SAFE - TILE - STRIP
let left = (W - widths.reduce((a, b) => a + b) - GAP * (SYMBOLS.length - 1)) / 2
const symbols = SYMBOLS.map(([name], i) => {
  const img = `<img src="${pathToFileURL(join(out, 'symbols', `${name}.svg`)).href}" style="position:absolute;left:${left}px;top:${top}px;width:${widths[i]}px;height:${TILE}px">`
  left += widths[i] + GAP
  return img
}).join('')
const strip = `<div style="position:absolute;left:0;top:${STRIP}px;width:${W}px;height:${H - STRIP}px;background:#fff;z-index:20">${symbols}</div>`

const body = `<img src="${bg}" style="position:absolute;inset:0;width:${W}px;height:${H}px;opacity:0.6"><div style="position:absolute;inset:0;background:radial-gradient(ellipse 64% 80% at 50% 48%, rgba(5,8,18,0) 0%, rgba(5,8,18,0.25) 55%, rgba(5,7,14,0.85) 100%)"></div>${board}${ships}${effects}${words}${strip}`

// --- Out ---

const page = (name, width, height, html, transparent = false) => {
  const file = join(work, `${name}.html`)
  writeFileSync(file, `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;width:${width}px;height:${height}px;overflow:hidden;background:${transparent ? 'transparent' : '#05070e'}}*{box-sizing:border-box}</style></head><body><div style="position:relative;width:${width}px;height:${height}px;overflow:hidden">${html}</div></body></html>`)
  return file
}
const shoot = (file, width, height, png, transparent = false) =>
  execFileSync(CHROME, ['--headless', '--disable-gpu', '--hide-scrollbars', '--no-first-run', `--user-data-dir=${join(work, 'profile')}`, '--allow-file-access-from-files', '--force-device-scale-factor=1', ...(transparent ? ['--default-background-color=00000000'] : []), `--window-size=${width},${height}`, `--screenshot=${png}`, pathToFileURL(file).href], { stdio: 'ignore' })
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args])
const dpi = (file, n) => execFileSync('sips', ['-s', 'dpiWidth', String(n), '-s', 'dpiHeight', String(n), file], { stdio: 'ignore' })

const raw = join(work, 'label-raw.png')
shoot(page('label', W, H, body), W, H, raw)
const big = join(work, 'label-1200.png')
const print = join(out, 'label.png')
ffmpeg('-i', raw, '-pix_fmt', 'rgb24', big)
ffmpeg('-i', raw, '-vf', `scale=${W / 4}:${H / 4}:flags=lanczos`, '-pix_fmt', 'rgb24', print)
dpi(big, 1200)
dpi(print, 300)

// The preview: cut at the trim, corners R3
const cut = `<div style="position:absolute;left:0;top:0;width:900px;height:450px;border-radius:${(3 * 300) / 25.4}px;overflow:hidden"><img src="${pathToFileURL(print).href}" style="position:absolute;left:-18px;top:-18px;width:936px;height:486px"></div>`
shoot(page('preview', 900, 450, cut, true), 900, 450, join(out, 'label-preview.png'), true)

console.log(`label/label.png (936 x 486 at 300 dpi), label/label-preview.png and label/work/label-1200.png`)
