// A Hayes modem in software, dialling out over the internet as a WiFi modem or
// tcpser does: ATDT host:port opens a TCP connection, CONNECT, and the bytes pass
// both ways until either end hangs up (NO CARRIER). In Telnet mode (the default,
// as tcpser) it answers the far end's negotiation and doubles $FF; ATNET0 or
// `telnet: false` makes it plain TCP, as some WiFi modems are.
//
// The tests drive it from the emulator's debug protocol (test/dial.mjs). On its
// own it's the modem for the 6502 desktop app: give the app one end of a
// virtual null-modem cable and this the other.
//   socat -d -d pty,raw,echo=0,link=/tmp/ace pty,raw,echo=0,link=/tmp/modem
//   6502 run --vdp picovdp --cart HexFleet.crt --serial /tmp/ace
//   node tools/modem.mjs /tmp/modem [--plain] [--book NUMBER=host:port ...]
//
// What it understands: A/ to repeat, ATZ, E, V, Q, X, H, O, D (T and P ignored, and
// a host:port, a host alone for port 23, or a number in the phone book), I, &C,
// &D, &K, &F, &W, Sn=v and Sn?, NET0/NET1. Everything else is OK.
import net from 'node:net'
import { openSync, createReadStream, createWriteStream } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Telnet } from '../server/telnet.mjs'

const CR = 13, LF = 10, BS = 8
const CODES = { OK: 0, CONNECT: 1, RING: 2, 'NO CARRIER': 3, ERROR: 4, 'NO DIALTONE': 6, BUSY: 7, 'NO ANSWER': 8 }

export class Modem {
  // toMachine(bytes): bytes for the machine's serial port. book: number -> host:port.
  constructor({ toMachine, telnet = true, watchDtr = true, book = {}, resolve, log = () => {} } = {}) {
    Object.assign(this, { toMachine, watchDtr, book, resolve, log })
    this.defaults = { telnet }
    this.reset()
    this.now = 0                  // microseconds, as tick() says
    this.dialled = []             // every number dialled, for the tests
  }

  reset() {
    this.hangUp(false)
    this.echo = true; this.verbose = true; this.quiet = false
    this.telnetMode = this.defaults.telnet
    this.s = { 2: 43, 12: 50 }    // S2 the escape character, S12 the guard time in 1/50 s
    this.line = ''; this.last = ''
    this.online = false
  }

  get guard() { return this.s[12] * 20000 }

  // Time passes: `us` microseconds of the machine's time
  tick(us) {
    this.now += us
    if (this.plus === 3 && this.now - this.lastIn >= this.guard) {
      this.plus = 0
      this.online = false           // escaped: commands again, the call still up
      this.say('OK')
    }
  }

  // The machine's DTR: dropping it hangs up (&D2), unless the modem ignores it
  // (`watchDtr: false`), as many WiFi modems do
  dtr(on) {
    if (this.watchDtr && this.dtrOn && !on && (this.socket || this.dialling)) { this.log('DTR dropped: hung up'); this.hangUp(true) }
    this.dtrOn = on
  }

  say(words) {
    if (this.quiet) return
    const text = this.verbose ? `\r\n${words}\r\n` : `${CODES[words.split(' ')[0] === 'CONNECT' ? 'CONNECT' : words] ?? 4}\r`
    this.toMachine(Buffer.from(text, 'latin1'))
  }

  // Bytes from the machine
  fromMachine(bytes) {
    for (const b of bytes) {
      if (this.dialling) { this.log('dialling stopped by a key'); this.hangUp(true); continue }
      if (this.online) { this.data(b); continue }
      this.command(b)
    }
  }

  data(b) {
    // the escape: S2 three times, quiet before and after
    const quietBefore = this.now - this.lastIn >= this.guard
    if (b === this.s[2] && (this.plus > 0 ? this.plus < 3 : quietBefore)) this.plus++
    else this.plus = 0
    this.lastIn = this.now
    if (this.socket) this.socket.write(this.telnet ? this.telnet.encode([b]) : Buffer.from([b]))
  }

  command(b) {
    this.lastIn = this.now
    if (this.echo) this.toMachine(Buffer.from([b]))
    if (b === CR) {
      const line = this.line.trim()
      this.line = ''
      if (/^AT/i.test(line)) { this.last = line; this.run(line.slice(2)) }
      return
    }
    if (b === BS || b === 127) { this.line = this.line.slice(0, -1); return }
    if (b === LF) return
    this.line += String.fromCharCode(b)
    if (/^A\/$/i.test(this.line)) { this.line = ''; if (this.last) this.run(this.last.slice(2)) }
  }

  run(cmd) {
    const up = cmd.toUpperCase()
    let i = 0
    const num = () => { let n = ''; while (i < up.length && /\d/.test(up[i])) n += up[i++]; return n === '' ? 0 : Number(n) }
    while (i < up.length) {
      const c = up[i++]
      if (c === ' ') continue
      if (c === 'D') return this.dial(cmd.slice(i))
      if (c === 'Z') { this.reset(); num(); continue }
      if (c === 'E') { this.echo = num() !== 0; continue }
      if (c === 'V') { this.verbose = num() !== 0; continue }
      if (c === 'Q') { this.quiet = num() !== 0; continue }
      if (c === 'H') { num(); this.hangUp(false); continue }
      if (c === 'O') { num(); if (this.socket) { this.online = true; return this.say('CONNECT 19200') } return this.say('ERROR') }
      if (c === 'I') { num(); this.toMachine(Buffer.from('\r\nHEXFLEET SOFTWARE MODEM\r\n')); continue }
      if ('XMLB'.includes(c)) { num(); continue }
      if (c === '&') { i++; num(); continue }
      if (c === 'S') {
        const n = num()
        if (up[i] === '=') { i++; this.s[n] = num() } else if (up[i] === '?') { i++; this.toMachine(Buffer.from(`\r\n${String(this.s[n] ?? 0).padStart(3, '0')}\r\n`)) }
        continue
      }
      if (up.startsWith('NET', i - 1)) { i += 2; this.telnetMode = num() !== 0; continue }
      return this.say('ERROR')
    }
    this.say('OK')
  }

  dial(rest) {
    let number = rest.replace(/^[TP]/i, '').trim()
    this.dialled.push(number)
    if (!number) return this.say('ERROR')
    const target = this.book[number] ?? this.book[number.toUpperCase()] ?? number
    const at = this.resolve ? this.resolve(target) : parse(target)
    if (!at) return this.say('NO ANSWER')
    this.dialling = true
    if (at.ring) return this.log(`dialling ${number}: it rings and rings`)   // for the tests
    this.log(`dialling ${number} (${at.host}:${at.port})`)
    const socket = net.connect({ host: at.host, port: at.port })
    socket.setNoDelay(true)
    this.socket = socket
    this.telnet = this.telnetMode ? new Telnet(bytes => socket.write(bytes)) : null
    socket.on('connect', () => {
      if (this.socket !== socket) return
      this.dialling = false
      this.online = true
      this.plus = 0
      this.lastIn = this.now
      this.say('CONNECT 19200')
    })
    socket.on('data', chunk => {
      if (this.socket !== socket || !this.online) return   // escaped to commands: let go
      const data = this.telnet ? this.telnet.decode(chunk) : chunk
      if (data.length) this.toMachine(data)
    })
    const gone = err => {
      if (this.socket !== socket) return
      const wasDialling = this.dialling
      this.socket = null; this.dialling = false; this.online = false
      this.log(wasDialling ? `no answer: ${err?.code ?? 'closed'}` : 'the line hung up')
      this.say(wasDialling ? 'NO ANSWER' : 'NO CARRIER')
    }
    socket.on('error', gone)
    socket.on('close', () => gone())
  }

  hangUp(tell) {
    const s = this.socket
    this.socket = null
    const was = s || this.dialling
    this.dialling = false; this.online = false; this.plus = 0
    if (s) s.destroy()
    if (was && tell) this.say('NO CARRIER')
  }
}

// host:port, host port, or a host alone for Telnet's port 23
const parse = text => {
  const m = text.trim().match(/^"?([^\s:"]+)(?:[:\s]+(\d+))?"?$/)
  return m ? { host: m[1].toLowerCase(), port: Number(m[2] ?? 23) } : null
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), book = {}
  let path, telnet = true
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--plain') telnet = false
    else if (args[i] === '--book') { const [n, a] = args[++i].split('='); book[n.toUpperCase()] = a }
    else path = args[i]
  }
  if (!path) { console.error('usage: node tools/modem.mjs <serial device> [--plain] [--book NUMBER=host:port]'); process.exit(1) }
  const fd = openSync(path, 'r+')
  const out = createWriteStream(null, { fd, autoClose: false })
  const modem = new Modem({ toMachine: b => out.write(b), telnet, book, log: m => console.log(new Date().toISOString(), m) })
  const start = Date.now()
  setInterval(() => modem.tick((Date.now() - start) * 1000 - modem.now), 10)
  createReadStream(null, { fd, autoClose: false }).on('data', b => modem.fromMachine(b))
  console.log(`modem on ${path}${telnet ? '' : ', plain TCP'}`)
}
