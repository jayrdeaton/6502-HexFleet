// The HexFleet line on its own: callers are plain sockets standing in for modems,
// in Telnet mode or plain TCP.
//   node test/server.mjs
import net from 'node:net'
import { startServer } from '../server/server.mjs'
import { Telnet } from '../server/telnet.mjs'
import { checks } from './emulator.mjs'

const { eq, done } = checks()
const wait = ms => new Promise(r => setTimeout(r, ms))

// The link's HELLO frame, checked as link.asm checks it
const frame = (type, ...body) => {
  const f = [0xa5, type, ...body]
  while (f.length < 9) f.push(0)
  let a = 0x5a, b = 0xa5
  for (let i = 1; i < 9; i++) { a = (a + f[i]) & 255; b = (b + a) & 255 }
  return Buffer.from([...f, a, b])
}
const hello = nonce => frame(1, 0, nonce & 255, nonce >> 8, 0, 0, 1)

// A caller: what it's been sent (Telnet taken out), and whether it's been hung up on
const call = (port, { telnet = true } = {}) => new Promise(resolve => {
  const socket = net.connect({ port, host: '127.0.0.1' })
  const c = { socket, got: Buffer.alloc(0), closed: false }
  c.telnet = telnet ? new Telnet(b => socket.write(b)) : null
  c.send = bytes => socket.write(c.telnet ? c.telnet.encode(bytes) : Buffer.from(bytes))
  c.text = () => c.got.toString('latin1')
  socket.on('data', d => { c.got = Buffer.concat([c.got, c.telnet ? c.telnet.decode(d) : d]) })
  socket.on('close', () => { c.closed = true })
  socket.on('connect', () => resolve(c))
})

const quiet = () => {}
const tests = {
  async pair() {
    const line = await startServer({ port: 0, log: quiet, settleMs: 300 })
    const a = await call(line.port), b = await call(line.port)
    await wait(100)
    eq('both hear they are waiting', [a.text().includes('WAITING FOR ANOTHER CALLER'), b.text().includes('HEXFLEET')], [true, true])
    a.send(hello(0x1234)); b.send(hello(0xff0d)); await wait(500)
    a.send(hello(0x1234)); b.send(hello(0xff0d)); await wait(200)
    eq('two carts are linked', [a.text().includes('LINKED'), b.text().includes('LINKED')], [true, true])
    a.got = Buffer.alloc(0); b.got = Buffer.alloc(0)
    const every = Buffer.from([...Array(256).keys()])
    a.send(every); b.send(Buffer.from([0xff, 0xff, 13, 0, 13, 10, 0xff])); await wait(200)
    eq('every byte value passes, $FF and CR among them', [b.got.equals(every), [...a.got]], [true, [0xff, 0xff, 13, 0, 13, 10, 0xff]])
    a.socket.end(); await wait(200)
    eq('one hanging up hangs up the other', [b.closed, line.callers.size], [true, 0])
    await line.close()
  },
  async busy() {
    const line = await startServer({ port: 0, log: quiet, settleMs: 200 })
    const a = await call(line.port), b = await call(line.port)
    await wait(300)
    a.send(hello(1)); b.send(hello(2)); await wait(200)
    const c = await call(line.port); await wait(200)
    eq('a third caller hears BUSY and is hung up on', [c.text().includes('BUSY'), c.closed, a.closed, b.closed], [true, true, false, false])
    a.socket.end(); await wait(200)
    const d = await call(line.port); await wait(200)
    eq('once a place is free the next one gets in', [d.text().includes('WAITING'), d.closed], [true, false])
    await line.close()
  },
  async strangers() {
    const line = await startServer({ port: 0, log: quiet, settleMs: 200 })
    const a = await call(line.port), s = await call(line.port), b = await call(line.port)
    await wait(300)
    s.send(Buffer.from('hello?\r\n')); a.send(hello(1)); b.send(hello(2)); await wait(200)
    eq('a caller that isn\'t a cart takes no place: the carts either side of it are linked', [a.text().includes('LINKED'), b.text().includes('LINKED'), s.text().includes('LINKED'), s.closed], [true, true, false, false])
    const c = await call(line.port); await wait(200)
    eq('and the next caller hears BUSY while they play', [c.text().includes('BUSY'), c.closed], [true, true])
    await line.close()
  },
  async late() {
    const line = await startServer({ port: 0, log: quiet, settleMs: 200 })
    const a = await call(line.port), b = await call(line.port), c = await call(line.port)
    await wait(300)
    a.send(hello(1)); b.send(hello(2)); await wait(200)
    c.send(hello(3)); await wait(200)
    eq('a cart that shows itself once the line is full hears BUSY', [c.text().includes('BUSY'), c.closed, a.closed, b.closed], [true, true, false, false])
    a.got = Buffer.alloc(0); b.send([1, 2, 3]); await wait(200)
    eq('and the game goes on', [...a.got], [1, 2, 3])
    await line.close()
  },
  async unknown() {
    const line = await startServer({ port: 0, log: quiet, settleMs: 200, unknown: 2 })
    const s1 = await call(line.port), s2 = await call(line.port), s3 = await call(line.port)
    await wait(200)
    eq('past UNKNOWN callers not yet carts the next hears BUSY', [s1.closed, s2.closed, s3.text().includes('BUSY'), s3.closed], [false, false, true, true])
    s1.socket.end(); await wait(200)
    const a = await call(line.port); await wait(300)
    a.send(hello(1)); await wait(200)
    eq('once one goes a cart gets in', [a.closed, line.callers.size], [false, 2])
    await line.close()
  },
  async lines() {
    const line = await startServer({ port: 0, log: quiet, settleMs: 200, lines: 2 })
    const cs = []
    for (let i = 0; i < 5; i++) cs.push(await call(line.port))
    await wait(300)
    for (let i = 0; i < 5; i++) cs[i].send(hello(100 + i))
    await wait(200)
    eq('two lines: four carts in two games, the fifth busy', [cs.slice(0, 4).map(c => c.text().includes('LINKED')), cs[4].text().includes('BUSY'), cs[4].closed], [[true, true, true, true], true, true])
    cs[0].got = Buffer.alloc(0); cs[1].got = Buffer.alloc(0); cs[2].got = Buffer.alloc(0)
    cs[0].send([1, 2, 3]); await wait(200)
    eq('the first two callers play each other', [[...cs[1].got], cs[2].got.length], [[1, 2, 3], 0])
    await line.close()
  },
  async plain() {
    const line = await startServer({ port: 0, log: quiet, settleMs: 300 })
    const a = await call(line.port, { telnet: false }), b = await call(line.port)
    await wait(400)
    a.send(hello(0xffff)); b.send(hello(0x00ff)); await wait(200)
    eq('a plain TCP caller is linked with a Telnet one', [a.text().includes('LINKED'), b.text().includes('LINKED')], [true, true])
    a.got = Buffer.alloc(0); b.got = Buffer.alloc(0)
    a.send([0xff, 0xfb, 0, 0xff, 13, 0]); b.send([0xff, 0xfd, 3, 13, 0])
    await wait(200)
    eq('$FF passes both ways as it is', [[...b.got], [...a.got]], [[0xff, 0xfb, 0, 0xff, 13, 0], [0xff, 0xfd, 3, 13, 0]])
    await line.close()
  },
  async person() {
    const line = await startServer({ port: 0, log: quiet, settleMs: 100, helloMs: 400 })
    const p = await call(line.port)
    p.send(Buffer.from('hello?\r\n')); await wait(600)
    eq('someone who isn\'t a cart is told what the line is for', [p.text().includes('THIS LINE IS FOR HEXFLEET CARTS'), p.closed], [true, true])
    await line.close()
  },
  async waiting() {
    const line = await startServer({ port: 0, log: quiet, settleMs: 100, waitMs: 400 })
    const a = await call(line.port); await wait(150); a.send(hello(7)); await wait(500)
    eq('a cart nobody calls gives up in time', [a.text().includes('NO ONE ELSE CALLED'), a.closed], [true, true])
    await line.close()
  }
}
try {
  for (const t of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(tests)) {
    if (!tests[t]) throw new Error(`no test ${t}: ${Object.keys(tests).join(' ')}`)
    await tests[t]()
  }
} finally {
  done()
}
