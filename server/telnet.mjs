// Telnet, as much of it as a modem and the HexFleet line need: both ends agree to
// send 8-bit binary (RFC 856) and to suppress go-ahead, and a $FF in the data is
// sent twice (IAC IAC) so it isn't read as a command. Anything else the far end
// asks for is refused. Until binary is agreed, a CR goes out as CR NUL and comes
// in with the NUL dropped (RFC 854), so the bytes still arrive as they were sent.
export const IAC = 255, DONT = 254, DO = 253, WONT = 252, WILL = 251, SB = 250, SE = 240
export const BINARY = 0, SGA = 3
const WANTED = new Set([BINARY, SGA])
const CR = 13, NUL = 0

export class Telnet {
  // `send` writes raw bytes to the connection. `offer` starts the negotiation, as
  // the line does; a modem only answers.
  constructor(send, { offer = false } = {}) {
    this.send = send
    this.state = 'data'
    this.us = new Set()       // options we have agreed to do (WILL)
    this.them = new Set()     // options the far end has agreed to do (DO)
    this.askedUs = new Set()
    this.askedThem = new Set()
    this.heard = false        // the far end has said something in Telnet
    if (offer) this.offer()
  }

  offer() {
    const out = []
    for (const opt of WANTED) {
      this.askedUs.add(opt); out.push(IAC, WILL, opt)
      this.askedThem.add(opt); out.push(IAC, DO, opt)
    }
    this.send(Buffer.from(out))
  }

  // Bytes from the connection: the data in them, with Telnet's own taken out
  // and answered.
  decode(chunk) {
    const out = []
    for (const b of chunk) {
      switch (this.state) {
        case 'data':
          if (b === IAC) this.state = 'iac'
          else {
            out.push(b)
            if (b === CR && !this.them.has(BINARY)) this.state = 'cr'
          }
          break
        case 'cr':
          this.state = 'data'
          if (b === NUL) break
          if (b === IAC) { this.state = 'iac'; break }
          out.push(b)
          if (b === CR && !this.them.has(BINARY)) this.state = 'cr'
          break
        case 'iac':
          if (b === IAC) { out.push(IAC); this.state = 'data' }
          else if (b >= WILL && b <= DONT) { this.verb = b; this.state = 'option' }
          else if (b === SB) this.state = 'sb'
          else this.state = 'data'             // a two-byte command: nothing to do
          break
        case 'option':
          this.state = 'data'
          this.heard = true
          this.negotiate(this.verb, b)
          break
        case 'sb':
          if (b === IAC) this.state = 'sbiac'
          break
        case 'sbiac':
          this.state = b === SE ? 'data' : 'sb'
          break
      }
    }
    return Buffer.from(out)
  }

  negotiate(verb, opt) {
    const reply = (v) => this.send(Buffer.from([IAC, v, opt]))
    if (verb === WILL) {
      if (!WANTED.has(opt)) return reply(DONT)
      if (this.them.has(opt)) return
      this.them.add(opt)
      if (!this.askedThem.has(opt)) reply(DO)
    } else if (verb === WONT) {
      const had = this.them.delete(opt)
      if (had && !this.askedThem.has(opt)) reply(DONT)
      this.askedThem.delete(opt)
    } else if (verb === DO) {
      if (!WANTED.has(opt)) return reply(WONT)
      if (this.us.has(opt)) return
      this.us.add(opt)
      if (!this.askedUs.has(opt)) reply(WILL)
    } else if (verb === DONT) {
      const had = this.us.delete(opt)
      if (had && !this.askedUs.has(opt)) reply(WONT)
      this.askedUs.delete(opt)
    }
  }

  // Data to go out over the connection.
  encode(data) {
    const out = []
    for (const b of data) {
      out.push(b)
      if (b === IAC) out.push(IAC)
      else if (b === CR && !this.us.has(BINARY)) out.push(NUL)
    }
    return Buffer.from(out)
  }
}
