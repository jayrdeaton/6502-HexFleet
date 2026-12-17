HexFleet
========

HexFleet for the [AC6502 ACE](https://github.com/acwright/6502-ACE): the hex
fleet battle from the HexFleet app, as a cartridge for up to four ships: people and CPUs
in any mix on one machine, all against all or in two teams, or two machines linked over
their serial ports, by cable or by modem over the internet. Everyone plans in secret,
then every ship moves and fires at once.

It runs on an ACE with a [6502-PICOVDP](https://github.com/acwright/6502-PICOVDP)
on BIOS 2.x, as a 128 KB Flash Cart.

## Playing it

Load `HexFleet.crt` in the [AC6502 emulator](https://github.com/acwright/6502-EMULATOR)
(3.0 or newer) with the video card set to PICOVDP, or from a terminal:

```sh
6502 run --vdp picovdp --cart HexFleet.crt
```

## Controls

Either joystick, or the keyboard:

| | Joystick | Keyboard |
| --- | --- | --- |
| Move the cursor | Stick | W A S D or the arrow keys |
| Pick | A | Space or Enter |
| Swap Laser, Torpedo and your special | B | X |

On the title screen, up and down move through the list and left and right change what's
picked:

- **Battle:** Free 4 All, Teams (seats 1 and 2 against 3 and 4), Link (a cable) or Dial
  (a modem). Switching to Teams turns any empty seats into CPUs.
- **Each of the four seats:** who flies it (PLR a person, CPU, EZY an easy CPU, or OFF) and
  its ship. It starts as you against three CPUs. Set seats to OFF for a smaller battle.
- **Music:** on or off.

Fire starts the battle, once there are at least two sides. People take turns planning,
passing the controls between them. Against only CPUs you plan straight away. In a team
battle your teammates are marked while you plan, you see each other's mines and cloaks,
and friendly fire is on: a CPU teammate tries not to hit you, but you can still hit it.

On your turn, pick a hex up to 3 away (your own hex holds position), pick a target,
then press fire again to lock in. Picking your destination again also swaps, for
one-button sticks, and picking your ship goes back to the move.

## Sound

The app's sound effects and its menu and battle music, rebuilt for the SID's three
voices (`tools/build-sound.mjs`). Music plays on all three. An effect takes over a voice
and the music picks it up again at its next note. The title screen's Music line turns
the music off. Sound needs the machine's GPIO card as well as the sound card, because a
timer on it keeps the music in time.

## Specials

Each faction has one. Swap to it while you plan; the panel shows when it's ready.

| Faction | Special | What it does | Recharge |
| --- | --- | --- | --- |
| Vanguard | Flak shell | In place of your shot. Lands on a hex up to 5 away as ships stop, 45 to every other ship within a hex | 1 turn |
| Raider | Mine | Goes with your shot. Drops where you start, seen only by you, arms halfway through the turn, and blasts the first enemy within a hex for 25. 3 at most | 3 turns |
| Swarm | Cloak | In place of your shot. Nobody sees you until the next turn plays, and they plan knowing only where you were last seen. Hits still land, and show where you are | 1 turn |
| Wraith | Jump | In place of your move and shot. Gone until halfway through the turn, then lands up to 6 hexes away: 20 to a ship next to you, or 40 to one you land on and 20 to yourself | 5 turns |

## High scores

Beat the CPU and your score goes on the table if it's in the best five: enter three
initials with up and down, and it's saved to the Flash Cart, so it's still there when
you switch off.

A win scores 100, plus your hull left as a percentage, plus 5 for every turn under 20,
plus 100 for each enemy ship past the first. If no CPU in the battle was on Easy, that's
multiplied by 5, so the best possible score is 2475. Only battles with one person score.

In the emulator the table, and the number the modem calls, are kept in `HexFleet.sav`
beside the cartridge. A rebuilt cartridge won't load a save from an older build.

## Playing over a cable

Join two ACEs' serial ports with a female-to-female DB-9 null-modem cable (each machine's
transmit to the other's receive, and ground to ground): the ACE's port is a male DB-9 wired
like a PC's, so a straight cable won't do. Each player sets the top line to Link, picks a ship
and presses fire; the battle starts when both have. Each player plans on their own
screen and sees only their own mines and cloak. The machines send each other the plans,
so they stay in step. Damaged bytes are sent again, and if the machines ever disagree
they stop and say so. While waiting, B or X goes back to the menu.

Both machines need the same build of the cartridge. Linked battles don't score.

## Playing over the internet

Set the top line to Dial and the cart calls the HexFleet line through a modem on the
serial port, the way a computer called a BBS. Any Hayes modem that dials a host and port
with `ATDT host:port` will do: a WiFi modem, or [tcpser](https://github.com/FozzTexx/tcpser)
on a computer. The cart wakes it with `ATE0V1` and dials `ATDT` and the number.

The number is on the line under your ship. Move down to NUMBER and press right, then
type it on the keyboard: Backspace rubs out, Enter keeps it and Escape puts it back. It's
saved on the Flash Cart with the high scores. Left empty it's the HexFleet line,
`HEXFLEET.INFINITETOKEN.COM:6502`.

Fire dials. The line pairs callers two at a time, in the order they call: the first
waits (CONNECTED, WAITING FOR OTHER CART) until someone else calls, then the battle
starts as it does over a cable. While a game is on, the next caller hears LINE BUSY:
wait your turn and call again. While waiting, B or X hangs up and goes back to the
menu, and so does fire once the battle's over.

If the call doesn't go through, the cart says why: NO MODEM (nothing answered), NO ANSWER,
LINE BUSY, NO DIALTONE or DIAL ERROR (the modem didn't take the number). NO CARRIER means
the call dropped. A modem still online from an earlier call is brought back with the
escape (`+++`) and hung up before dialling. Hanging up drops DTR, then sends `+++` and
`ATH` for a modem that doesn't watch DTR. The modem can be in Telnet mode or plain TCP:
the line works out which.

### In the emulator

The emulator has no modem of its own yet, but its desktop app can join the machine's
serial port to one on your computer. `tools/modem.mjs` is a Hayes modem in software that
dials out over the internet. Join the two with a virtual null-modem cable from
[socat](http://www.dest-unreach.org/socat/) (`brew install socat`), then start the modem
and the emulator, each in its own terminal:

```sh
socat -d -d pty,raw,echo=0,link=/tmp/ace pty,raw,echo=0,link=/tmp/modem
```

```sh
node tools/modem.mjs /tmp/modem
```

```sh
6502 run --vdp picovdp --cart HexFleet.crt --serial /tmp/ace
```

The modem takes `--plain` for plain TCP instead of Telnet, and `--book NUMBER=host:port`
for a phone book, so a cart can dial a number instead of an address.

## The HexFleet line

`server/server.mjs` is the Telnet server the carts call. It needs only Node (18 or newer):

```sh
node server/server.mjs
```

| Setting | Default | |
| --- | --- | --- |
| `PORT` | 6502 | The port it answers on |
| `HOST` | every interface | |
| `LINES` | 1 | Games at once. Past that, a cart hears BUSY and is hung up on |
| `UNKNOWN` | 8 | Callers at once not yet known to be carts. Past that, the next hears BUSY |
| `QUIET` | | 1 for no log |

A caller joins the queue once it shows it's a HexFleet cart by sending the link's
first message. Anyone who calls with a Telnet client is told what the line is for and
hung up on after 30 seconds. Only carts take a line's places, so a caller like that, or
something on the internet trying every port, can't hold up a game. A cart with nobody to
play for 15 minutes is hung up on, and so is a game with nothing sent either way for 10.
The log never has a caller's address in it.

It needs a host that takes plain TCP connections on its port: a web host like Vercel
can't run it. The one the carts call to begin with, `HEXFLEET.INFINITETOKEN.COM:6502`,
runs beside the Tastic games' server, on the machine behind `play.infinitetoken.com`.
That server carries a copy of `server/`, and its tests check the copy against this one,
so a change here is copied there and goes live with the server's next release.

## The label

`label/` is the cartridge's label on the AC6502 label template, 3 x 1½ in: the HexFleet app's own ships over a nebula, the
title screen's wordmark, and the symbols for what the cart needs (VDP, a joystick or a keyboard, and a SID and the serial port
if they're fitted). `label/label.png` is the file to print. `make label` builds it again from the app's art; `label/README.md`
has the rest.

## What's here so far

Up to four ships, people and Normal or Easy CPUs, all against all or in teams, or two
people on linked machines, with the four factions' hulls,
torpedoes and specials, moves, lasers, hits by contact, the end of the battle, a saved
high score table, two-machine play over the serial port, and calling the HexFleet line
through a modem.

Each CPU plans from the board as the turn began and never sees an enemy's plan, mines or
cloaked ship (only where it was last seen). They think a slice at a time while you
plan (`src/ai.asm`, `src/special.asm`), so there's no wait.

## Building

Needs [cc65](https://cc65.github.io/) and [6502-Lib](https://github.com/jayrdeaton/6502-Lib)
beside this folder.

```sh
make          # builds HexFleet.crt
make assets   # redraws src/assets.inc (needs ../HexFleet and a built ../Pixelated)
              # and src/sounddata.inc
```

The generated files are committed, so `make` alone needs only cc65 and 6502-Lib. The
ship sprites are the HexFleet app's own artwork and hull textures, turned into 16x16
PICOVDP sprites by Pixelated, one for each of the 12 headings and lit from the top left
as in the app.

Everything that touches the hardware is in `src/vdp.asm`, `src/input.asm`,
`src/sound.asm` (with the interrupt handler), the flash routines in `src/scores.asm` and the serial routines in
`src/link.asm` and `src/modem.asm`, so another machine can replace those.

## Testing

```sh
make test     # builds, then plays the cart headless in the emulator
```

`test/spec.mjs` plays the rules, the CPUs and the high score table through the real
cart, and cuts the power partway through a save at a dozen points; `test/link.mjs`
joins two emulators by a script that carries the serial bytes between them, dropping
and damaging some on the way. `test/server.mjs` calls the HexFleet line with plain
sockets, and `test/dial.mjs` gives each emulator a software modem (`tools/modem.mjs`)
and has the carts call a line running in the test: a call and a turn, the busy line,
hanging up either way, a modem left online, no modem, no answer, typing the number, and
a whole battle through a plain TCP modem. The emulator tests need the [AC6502 emulator](https://github.com/acwright/6502-EMULATOR)
3.0 or newer: set `EMULATOR` to its command line, or build a checkout at
`~/Developer/.tooling/6502-EMULATOR` with `npm run build:cli`. Single tests run by
name, e.g. `node test/spec.mjs torpedo cloak`. Screenshots land in `test/out`.

### On real ACEs

Link play has only run in the emulator so far (December 2026). To try it on hardware:

1. Flash the same `HexFleet.crt` to a 128 KB Flash Cart for each machine.
2. Check each board's serial jumpers: `CTS EN` (J2) and `DCD EN` (J4) on pins 1 and 2,
   ground, as the boards are built. Taken from the cable instead, a cable that doesn't
   drive those lines stops the port sending or receiving. A Rev 1.0 board needs the video
   card's `/INT` diode fitted, or serial input is dead: if the keyboard works on the title
   screen, it's there.
3. Join the two with a female-to-female DB-9 null-modem cable. Only transmit, receive and
   ground are used.
4. On both, set the top line to Link, pick a ship and press fire. Each says WAITING FOR
   OTHER CART until the other has too.
5. Then check that:
   - a few turns play out the same on both screens
   - a cloak and a mine are seen only by the player who used them
   - pulling the cable out mid-turn holds the turn, and it plays once the cable is back
   - B or X while waiting goes back to the menu
   - OUT OF SYNC and OTHER BUILD never show

With only one board, the emulator can be the other machine, through a USB serial adapter
(use its own name under `/dev`) and the same null-modem cable:

```sh
6502 run --vdp picovdp --cart HexFleet.crt --serial /dev/tty.usbserial-1420 --baud 19200
```

For Dial, a modem made for a PC's serial port plugs straight into the ACE, with no
null-modem cable. Run the line on a computer on the same network
(`node server/server.mjs`) and type that computer's address and `:6502` as the number.
The other cart can be a second board with its own modem, or the emulator with
`tools/modem.mjs` ([In the emulator](#in-the-emulator)).

## License

The code is released under the MIT License, see [LICENSE](LICENSE).

The game's name, logo, and icons, and the original artwork and audio in this repository, are not covered by that license and remain all rights reserved. If you fork it, please give your version its own name and look.
