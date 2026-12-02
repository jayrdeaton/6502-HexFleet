// Carts calling the HexFleet line through modems: each emulator's serial port goes
// to a software Hayes modem (tools/modem.mjs), and the modems dial a real line
// (server/server.mjs) running here.
//   node test/dial.mjs call busy hangup ...      (test/run.sh runs the usual set)
// WATCH=1 prints what the modems and the line do. Screenshots go to test/out.
import net from 'node:net'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Emulator, checks } from './emulator.mjs'
import { Modem } from '../tools/modem.mjs'
import { startServer } from '../server/server.mjs'

const CART = process.env.CART ?? join(dirname(fileURLToPath(import.meta.url)), '../HexFleet.crt')
const say = process.env.WATCH ? (...a) => console.log('  ', ...a) : () => {}
const { eq, done } = checks()

const line = await startServer({ port: 0, log: m => say('line:', m), settleMs: 500 })
const closed = await new Promise(r => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)) }) })
// Where each number goes: the HexFleet line's is this one, CLOSED nobody answers,
// RING rings for ever
const resolve = number => {
  if (/^HEXFLEET\.INFINITETOKEN\.COM:6502$/.test(number)) return { host: '127.0.0.1', port: line.port }
  if (/^CLOSED/.test(number)) return { host: '127.0.0.1', port: closed }
  if (/^RING/.test(number)) return { ring: true }
  return null
}

const names = (process.env.MACHINES ?? 'A B C').split(' ')
const all = await Promise.all(names.map(name => Emulator.start({ cart: CART, name })))
const [a, b, c] = all
let live = [a, b]
for (const m of all) {
  m.inbox = []
  m.attach = opts => { m.modem = new Modem({ toMachine: bytes => m.inbox.push(...bytes), resolve, log: t => say(`${m.name} modem:`, t), ...opts }) }
  m.attach()
}

// --- Running the machines and their modems together ---
const step = async (n = 8000) => {
  await Promise.all(live.map(m => m.run(n)))
  for (const m of live) {
    const out = await m.out()
    m.ff = (m.ff ?? 0) + out.filter(v => v === 0xff).length
    if (!m.modem) continue
    m.modem.dtr(((await m.mem(0x9002))[0] & 1) === 1)
    if (out.length) m.modem.fromMachine(out)
    m.modem.tick(n)
  }
  await new Promise(r => setTimeout(r, 0))
  for (const m of live) if (m.inbox.length) await m.send(m.inbox.splice(0))
}
const steps = async cycles => { for (let i = 0; i < cycles / 8000; i++) await step() }
const until = async (f, limit = 12000000) => { for (let t = 0; t < limit; t += 8000) { if (await f()) return true; await step() } return false }

const ADDR = { state: 0x6e, turn: 0x73, mode: 0xe6, sel: 0x75, seat: 0xe05, bad: 0xe14, call: 0xe45, step: 0xe41, num: 0xc2b, cfgFac: 0xcd4, alive: 0x80c, lo: 0x810, hp: 0x814, c: 0x818, r: 0x81c, mine: 0xc60 }
const ST = { title: 0, plan: 2, over: 4, link: 6, wait: 7, dial: 8, edit: 9 }
const peek = async (m, at) => (await m.mem(at))[0]
const state = m => peek(m, ADDR.state)
const number = async m => Buffer.from(await m.mem(ADDR.num, 32)).toString('latin1').replace(/\0.*$/s, '')
// The side panel's text, row by row
const panel = async m => {
  const v = Buffer.from((await m.rpc('mem.read', { space: 'vram', address: 0x800, length: 40 * 30 })).data, 'base64')
  return Array.from({ length: 30 }, (_, r) => v.subarray(r * 40 + 29, r * 40 + 40).toString('latin1').trimEnd())
}
// The battle or the call is over, and the screen says why
const over = async (m, limit) => { const ok = await until(async () => (await state(m)) === ST.over, limit); await steps(100000); return ok }
// Back at the menu, with the link off and the phone down
const home = (m, limit = 6000000) => until(async () => (await state(m)) === ST.title && (await peek(m, 0xe04)) === 0, limit)
const shows = async (m, text) => (await panel(m)).some(row => row.includes(text))
const snap = async m => JSON.stringify([await m.mem(ADDR.alive, 2), await m.mem(ADDR.lo, 2), await m.mem(ADDR.hp, 2), await m.mem(ADDR.c, 2), await m.mem(ADDR.r, 2), await m.mem(ADDR.mine, 36), await peek(m, ADDR.turn)])

const press = async (m, bit) => { await m.stick(bit); await steps(40000); await m.stick(0); await steps(300000) }
const fire = m => press(m, 1), quit = m => press(m, 2)
const U = 16, D = 32, R = 128

// A machine switched on, set to call, with ship `faction`
const boot = async (m, faction = 0) => {
  m.modem?.hangUp(false)
  await m.rpc('session.reset'); await m.run(6000000); await m.drain()
  m.inbox = []; m.attach(m.opts)
  await m.poke(ADDR.cfgFac, faction, 0); await m.poke(ADDR.mode, 3)
  await steps(100000)
}
const plan = async (m, to, aim) => {
  await m.poke(0x71, ...to); await fire(m)
  if ((await peek(m, 0x70)) === 1) { await m.poke(0x71, ...aim); await fire(m) }
  await fire(m)
}
const spots = async m => ((await peek(m, ADDR.seat)) === 0 ? { to: [1, 1], aim: [3, 3] } : { to: [8, 13], aim: [6, 11] })
const FH = [-4, -3, -3, -2, -2, -1, -1, 0, 0, 1, 1, 2, 2, 3, 3]
const dist = (p, q) => { const dq = p[0] - FH[p[1]] - (q[0] - FH[q[1]]), dr = p[1] - q[1]; return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2 }
const hexes = []; for (let r = 0; r < 15; r++) for (let col = 0; col < (r % 2 ? 11 : 10); col++) hexes.push([col, r])
const nextTurn = async turn => {
  const ok = await until(async () => {
    const [x, y] = [await state(a), await state(b)], [tx, ty] = [await peek(a, ADDR.turn), await peek(b, ADDR.turn)]
    return (x === ST.over && y === ST.over) || (x === ST.plan && y === ST.plan && tx === turn + 1 && ty === turn + 1)
  }, 20000000)
  await steps(300000)
  return ok
}

// A and B through the line and into their first turn
const connect = async () => {
  live = [a, b]
  await boot(a, 0); await boot(b, 2)
  await fire(a)
  const waiting = await until(async () => (await state(a)) === ST.link && line.callers.size === 1, 4000000)
  await fire(b)
  const up = await until(async () => (await state(a)) === ST.plan && (await state(b)) === ST.plan, 8000000)
  await steps(200000)
  return { waiting, up }
}

const tests = {
  async call() {
    live = [a, b]
    await boot(a, 0); await boot(b, 2)
    eq('a new cart calls the HexFleet line', await number(a), 'HEXFLEET.INFINITETOKEN.COM:6502')
    await fire(a)
    eq('A dials and gets through to the line, waiting there', await until(async () => (await state(a)) === ST.link && line.callers.size === 1, 4000000), true)
    eq('it says so', [await shows(a, 'CONNECTED'), await shows(a, 'WAITING FOR')], [true, true]); await a.shot('dl-connected')
    eq('the modem was woken and dialled', [a.modem.last.toUpperCase(), a.modem.dialled], ['ATDTHEXFLEET.INFINITETOKEN.COM:6502', ['HEXFLEET.INFINITETOKEN.COM:6502']])
    await steps(1000000)
    eq('waiting, it stays connected', [await state(a), line.callers.size], [ST.link, 1])
    await fire(b)
    eq('B calls and both reach their first turn', await until(async () => (await state(a)) === ST.plan && (await state(b)) === ST.plan, 8000000), true)
    await steps(200000)
    const [sa, sb] = [await peek(a, ADDR.seat), await peek(b, ADDR.seat)]
    eq('one seat each, each its own ship', [sa + sb, sa !== sb, await peek(a, 0x800 + sa), await peek(b, 0x800 + sb)], [1, true, 0, 2])
    eq('both see the same battle', await snap(a), await snap(b)); await a.shot('dl-plan')
    const pa = await spots(a), pb = await spots(b)
    await plan(a, pa.to, pa.aim); await steps(300000)
    eq('the first to lock in waits', await state(a), ST.wait)
    await plan(b, pb.to, pb.aim)
    eq('the turn plays on both', await nextTurn(1), true)
    eq('and ends the same', await snap(a), await snap(b)); await b.shot('dl-turn2')
  },
  async busy() {
    const { up } = await connect()
    eq('A and B are playing', up, true)
    live = [a, b, c]; await boot(c, 1)
    await fire(c)
    eq('a third caller gets the line busy', await over(c, 6000000), true)
    eq('and says so', [await peek(c, ADDR.bad), await shows(c, 'LINE BUSY'), await peek(c, ADDR.call)], [4, true, 0]); await c.shot('dl-busy')
    await fire(c); await steps(200000)
    eq('back to the menu with no hanging up to do', [await state(c), c.modem.socket, c.modem.online], [ST.title, null, false])
    eq('A and B play on', [await state(a), await state(b), line.callers.size], [ST.plan, ST.plan, 2])
    live = [a, b]
  },
  async hangup() {
    const { up } = await connect()
    eq('connected', up, true)
    const pa = await spots(a); await plan(a, pa.to, pa.aim); await steps(300000)
    eq('A waits for B', await state(a), ST.wait)
    await quit(a)
    eq('A hangs up and goes back to the menu', await home(a), true)
    eq('its modem put the phone down', [a.modem.socket, a.modem.online], [null, false])
    eq('B hears the call drop', await over(b, 3000000), true)
    eq('and says so', [await peek(b, ADDR.bad), await shows(b, 'NO CARRIER'), await peek(b, ADDR.call)], [3, true, 0]); await b.shot('dl-dropped')
    await fire(b); await steps(300000)
    eq('B goes straight back to the menu', await state(b), ST.title)
    eq('the line is free', line.callers.size, 0)
  },
  // A modem that doesn't watch DTR is hung up with +++ and ATH
  async escape() {
    a.opts = { watchDtr: false }
    const { up } = await connect()
    eq('connected', up, true)
    const pa = await spots(a); await plan(a, pa.to, pa.aim); await steps(300000)
    await quit(a)
    eq('A goes back to the menu', await home(a), true)
    eq('its modem was escaped and hung up', [a.modem.socket, a.modem.online, a.modem.last.toUpperCase()], [null, false, 'ATH'])
    eq('B hears the call drop', await until(async () => (await state(b)) === ST.over && (await peek(b, ADDR.bad)) === 3, 3000000), true)
    a.opts = undefined
  },
  // A modem still online from before is escaped and hung up before dialling
  async online() {
    live = [a, b]
    await boot(a, 0)
    a.modem.run('DTHEXFLEET.INFINITETOKEN.COM:6502')
    await until(async () => a.modem.online, 400000)
    a.inbox = []
    eq('the modem is online when the cart starts', [a.modem.online, line.callers.size], [true, 1])
    await fire(a)
    eq('the cart gets it back and calls', await until(async () => (await state(a)) === ST.link, 12000000), true)
    eq('dialled again, and the old call let go', [a.modem.dialled.length, line.callers.size], [2, 1])
    await quit(a); await home(a)
  },
  async nomodem() {
    live = [a]
    a.opts = { none: true }; await boot(a, 0); a.modem = null
    await fire(a)
    eq('no answer to anything: no modem', await over(a, 12000000), true)
    eq('it says so', [await shows(a, 'NO MODEM'), await peek(a, ADDR.call)], [true, 0]); await a.shot('dl-nomodem')
    a.opts = undefined
  },
  async noanswer() {
    live = [a]
    await boot(a, 0)
    await a.poke(ADDR.num, ...Buffer.from('CLOSED:1\0'))
    await fire(a)
    eq('nobody there: no answer', await over(a, 6000000), true)
    eq('it says so', [await shows(a, 'NO ANSWER'), await peek(a, ADDR.call), a.modem.dialled], [true, 0, ['CLOSED:1']])
  },
  async cancel() {
    live = [a]
    await boot(a, 0)
    await a.poke(ADDR.num, ...Buffer.from('RING\0'))
    await fire(a); await steps(1000000)
    eq('dialling, and saying so', [await state(a), await peek(a, ADDR.step), a.modem.dialling, await shows(a, 'DIALING'), await shows(a, 'RING')], [ST.dial, 2, true, true, true]); await a.shot('dl-dialing')
    await quit(a)
    eq('B/X stops it and goes back to the menu', await home(a), true)
    eq('the modem stopped dialling', [a.modem.dialling, a.modem.online], [false, false])
  },
  // Typed the way a person would, on the title screen
  async edit() {
    live = [a]
    await boot(a, 0); await a.poke(ADDR.mode, 0); await steps(100000)
    for (let i = 0; i < 3; i++) await press(a, R)
    eq('right three times on the mode reaches DIAL', [await peek(a, ADDR.mode), await shows(a, '>DIAL')], [3, true])
    await press(a, D); await press(a, D)
    eq('down twice reaches the number', [await peek(a, ADDR.sel), await shows(a, '>NUMBER'), await shows(a, 'HEXFLEET.IN'), await shows(a, 'LT/RT: TYPE')], [5, true, true, true])
    await a.shot('dl-title')
    await press(a, R)
    eq('right starts typing', [await state(a), await shows(a, 'ENTER: DONE'), await shows(a, '.COM:6502_')], [ST.edit, true, true])
    // input.type needs a running machine, and these step it paused: a key at a time
    const KEYS = { '\b': 'Backspace', '\r': 'Enter', '\x1b': 'Escape', ':': 'Semicolon', '.': 'Period', '-': 'Minus' }
    const type = async text => {
      for (const ch of text) {
        const shift = /[A-Z:]/.test(ch), code = KEYS[ch] ?? (/[a-z]/i.test(ch) ? 'Key' + ch.toUpperCase() : 'Digit' + ch)
        if (shift) await a.rpc('input.key', { code: 'ShiftLeft' })
        await a.rpc('input.key', { code }); await steps(24000)
        await a.rpc('input.key', { code, down: false })
        if (shift) await a.rpc('input.key', { code: 'ShiftLeft', down: false })
        await steps(24000)
      }
      await steps(100000)
    }
    await type('\b'.repeat(31) + 'localhost:6502')
    eq('Backspace rubs out, and letters come out capitals', [await number(a), await shows(a, 'LOCALHOST:6'), await shows(a, '502_')], ['LOCALHOST:6502', true, true]); await a.shot('dl-typing')
    await type('\r')
    eq('Enter keeps it', [await state(a), await number(a), await shows(a, 'LT/RT: TYPE')], [ST.title, 'LOCALHOST:6502', true])
    await a.rpc('session.reset'); await a.run(6000000)
    eq('it was saved: still there after a reset', await number(a), 'LOCALHOST:6502')
    await a.poke(ADDR.mode, 3); await steps(100000); await press(a, D); await press(a, D); await press(a, R)
    await type('X1')
    await press(a, 2)
    eq('B puts it back as it was', [await state(a), await number(a)], [ST.title, 'LOCALHOST:6502'])
    await press(a, R); await type('\b'.repeat(14) + '\r')
    eq('left empty, it\'s the HexFleet line again', [await state(a), await number(a)], [ST.title, 'HEXFLEET.INFINITETOKEN.COM:6502'])
    await a.rpc('session.reset'); await a.run(6000000)
    eq('and saved that way', await number(a), 'HEXFLEET.INFINITETOKEN.COM:6502')
  },
  // A modem in plain TCP mode against one in Telnet mode, through a whole battle
  async plain() {
    a.opts = { telnet: false }
    const { up } = await connect()
    eq('a plain TCP modem and a Telnet one are linked', up, true)
    a.ff = b.ff = 0
    let seed = 99, same = true, turn = 1
    const rand = n => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 8) % n
    for (; turn < 40; turn++) {
      for (const m of [a, b]) {
        const me = await peek(m, ADDR.seat), at = [await peek(m, ADDR.c + me), await peek(m, ADDR.r + me)]
        const reach = hexes.filter(h => dist(h, at) <= 3), to = reach[rand(reach.length)]
        const aims = hexes.filter(h => dist(h, at) && dist(h, to))
        await plan(m, to, aims[rand(aims.length)])
      }
      if (!(await nextTurn(turn))) { same = false; for (const m of [a, b]) console.log('stuck', m.name, 'state', await state(m), 'turn', await peek(m, ADDR.turn), 'phase', await peek(m, 0x70), 'have plan', await peek(m, 0xe15), 'ack', await peek(m, 0xe16), 'up', await peek(m, 0xe13), 'seat', await peek(m, ADDR.seat), 'cur', await m.mem(0x71, 2)); await a.shot('dl-stuck-a'); await b.shot('dl-stuck-b'); break }
      if ((await snap(a)) !== (await snap(b))) { same = false; break }
      if ((await state(a)) === ST.over) break
    }
    eq(`in step for ${turn} turns, every frame through the line`, [same, await peek(a, ADDR.bad), await peek(b, ADDR.bad)], [true, 0, 0])
    eq('$FF bytes went both ways among them', [a.ff > 0, b.ff > 0], [true, true])
    a.opts = undefined
  }
}

try {
  for (const t of process.argv.slice(2)) {
    if (!tests[t]) throw new Error(`no test ${t}: ${Object.keys(tests).join(' ')}`)
    await tests[t]()
  }
} finally {
  done()
  await Promise.all(all.map(m => m.stop()))
  await line.close()
}
