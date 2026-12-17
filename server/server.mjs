// The HexFleet line: a small Telnet server that HexFleet carts call through their
// modems. Callers are paired in the order they call, two to a game, and their bytes
// passed between them, so the carts play as if on a cable. While every line is in
// use the next cart hears BUSY and is hung up on, as a phone line would be.
//
//   node server/server.mjs
//   PORT (6502), HOST (all interfaces), LINES (1: games at once),
//   UNKNOWN (8: callers at once not yet known to be carts), QUIET=1 for no log
//
// A caller joins the queue once it's shown it's a HexFleet cart, by sending the
// link's HELLO frame (src/link.asm); one that hasn't in 30 seconds is told what the
// line is for and hung up on, so a person trying it with a Telnet client learns
// what it is. Only carts take a line's places, so a caller like that, or something
// on the internet trying every port, never holds up a game: past UNKNOWN of them
// at once the next caller hears BUSY instead. Addresses are never logged.
//
// A modem in Telnet mode answers the negotiation the line opens with, and gets its
// $FF bytes doubled; one that connects plainly (raw TCP) doesn't, and its bytes
// pass as they are. Which it is is settled in the first two seconds, before any
// game starts.
import net from 'node:net'
import { fileURLToPath } from 'node:url'
import { Telnet, IAC, WILL, WONT, DO, DONT, BINARY, SGA } from './telnet.mjs'

const SYNC = 0xa5, FRAME = 11, HELLO = 1
const SETTLE_MS = 2000

// A frame's check, worked out as link.asm's FrameCheck does
export const frameOk = f => {
  let a = 0x5a, b = 0xa5
  for (let i = 1; i < FRAME - 2; i++) { a = (a + f[i]) & 255; b = (b + a) & 255 }
  return a === f[FRAME - 2] && b === f[FRAME - 1]
}

// An answer to the line's opening negotiation, the only Telnet a modem in Telnet
// mode sends before the cart's own bytes
const isReply = (buf, i) => buf[i] === IAC && buf[i + 1] >= WILL && buf[i + 1] <= DONT && (buf[i + 2] === BINARY || buf[i + 2] === SGA)

export function startServer({ port = 6502, host, lines = 1, unknown = 8, log = console.log, settleMs = SETTLE_MS, helloMs = 30000, waitMs = 15 * 60000, idleMs = 10 * 60000 } = {}) {
  const callers = new Set()
  let next = 1
  const carts = () => [...callers].filter(c => c.cart).length

  const pair = () => {
    const ready = [...callers].filter(c => c.cart && !c.partner && !c.closed)
    while (ready.length >= 2) {
      const [a, b] = ready.splice(0, 2)
      a.partner = b; b.partner = a
      for (const c of [a, b]) { c.text('LINKED'); clearTimeout(c.waitTimer); c.touch() }
      log(`#${a.id} and #${b.id} linked`)
    }
  }

  const server = net.createServer(socket => {
    socket.setNoDelay(true)
    const full = carts() >= lines * 2
    if (full || callers.size - carts() >= unknown) {
      log(`a caller heard BUSY (${full ? 'every line in use' : unknown + ' callers not yet carts'})`)
      socket.end('\r\nBUSY\r\n')
      return
    }
    const c = { id: next++, socket, cart: false, partner: null, closed: false, raw: null, held: [], scan: [] }
    callers.add(c)
    log(`#${c.id} called (${callers.size} on the line)`)
    c.telnet = new Telnet(bytes => socket.write(bytes), { offer: true })
    c.text = line => socket.write(`\r\n${line}\r\n`)
    c.send = bytes => socket.write(c.raw ? bytes : c.telnet.encode(bytes))
    c.hangUp = why => {
      if (c.closed) return
      c.closed = true
      callers.delete(c)
      for (const t of [c.settleTimer, c.helloTimer, c.waitTimer, c.idleTimer]) clearTimeout(t)
      if (why) c.text(why)
      socket.end()
      log(`#${c.id} hung up${why ? ': ' + why.toLowerCase() : ''} (${callers.size} on the line)`)
      const p = c.partner
      if (p) { c.partner = null; p.partner = null; p.hangUp() }
    }
    // No bytes either way for idleMs: both are gone
    c.touch = () => {
      clearTimeout(c.idleTimer)
      if (c.partner) c.idleTimer = setTimeout(() => c.hangUp(), idleMs)
    }
    c.text('HEXFLEET')
    c.text('WAITING FOR ANOTHER CALLER')
    c.helloTimer = setTimeout(() => c.hangUp('THIS LINE IS FOR HEXFLEET CARTS'), helloMs)
    c.waitTimer = setTimeout(() => c.hangUp('NO ONE ELSE CALLED'), waitMs)

    // Settled: Telnet or plain, and what's come in so far taken as that
    const settle = raw => {
      if (c.raw !== null) return
      c.raw = raw
      clearTimeout(c.settleTimer)
      const held = Buffer.concat(c.held)
      c.held = null
      take(held)
    }
    c.settleTimer = setTimeout(() => settle(true), settleMs)

    // The cart's bytes: to the other caller once linked, until then looked over
    // for a HELLO
    const take = chunk => {
      const data = c.raw ? chunk : c.telnet.decode(chunk)
      if (!data.length) return
      if (c.partner) { c.partner.send(data); c.touch(); c.partner.touch(); return }
      if (c.cart) return
      for (const b of data) {
        if (!c.scan.length && b !== SYNC) continue
        c.scan.push(b)
        if (c.scan.length < FRAME) continue
        if (c.scan[1] === HELLO && frameOk(c.scan)) {
          c.cart = true
          clearTimeout(c.helloTimer)
          log(`#${c.id} is a HexFleet cart${c.raw ? ' (plain TCP)' : ''}`)
          if (carts() > lines * 2) return c.hangUp('BUSY')   // every line filled while it called
          pair()
          return
        }
        const again = c.scan.indexOf(SYNC, 1)   // as Resync does
        c.scan = again < 0 ? [] : c.scan.slice(again)
      }
    }

    socket.on('data', chunk => {
      if (c.closed) return
      if (c.raw === null) {
        c.held.push(chunk)
        const all = Buffer.concat(c.held)
        for (let i = 0; i + 2 < all.length; i++) if (isReply(all, i)) return settle(false)
        return
      }
      take(chunk)
    })
    socket.on('close', () => c.hangUp())
    socket.on('error', () => c.hangUp())
  })

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => {
      const { port: bound } = server.address()
      log(`the HexFleet line is open on port ${bound}, ${lines} game${lines === 1 ? '' : 's'} at a time`)
      resolve({
        port: bound,
        callers,
        close: () => new Promise(done => { for (const c of [...callers]) c.hangUp(); server.close(() => done()) })
      })
    })
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = process.env
  const line = await startServer({ port: Number(env.PORT ?? 6502), host: env.HOST, lines: Number(env.LINES ?? 1), unknown: Number(env.UNKNOWN ?? 8), log: env.QUIET ? () => {} : (...a) => console.log(new Date().toISOString(), ...a) })
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { await line.close(); process.exit(0) })
}
