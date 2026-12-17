HexFleet's cartridge label
==========================

![The label as it looks cut](label-preview.png)

The label for HexFleet's cartridge shell, on the AC6502 label template: AC6502-VCS's `Cart Label Template`
(`CAD/Parts/Cart Shell`), described on the docs site's
[Cartridge Symbols](https://docs.ac6502.org/reference/cartridge-symbols) page.

| File | |
| --- | --- |
| `label.png` | To print: 936 x 486 at 300 dpi. That's the 3 x 1½ in label (900 x 450) with 18 px of bleed all round: cut 18 px in, with 3 mm corners |
| `label-preview.png` | The label as it looks cut, on transparency |
| `work/label-1200.png` | `label.png` at 1200 dpi, for a printer that takes more. Made by `make label`, not kept in git |
| `symbols/` | The four symbols, as AC6502-VCS has them (CERN-OHL-P) |

`make label` builds it all again (`tools/build-label.mjs`). It needs the HexFleet app beside this repo (`../HexFleet`, with
its `node_modules`), Google Chrome and ffmpeg.

## The art

The HexFleet app's battle from its App Store header, laid out again for the label: the app's own ships drawn at full size by
the app's store art script (`../HexFleet/store/creative/build.mjs`), a duel in the middle, a ship lower down on each flank,
over the Large Magellanic Cloud (NASA/JPL, PIA07136). The title is the cart's own HEXFLEET wordmark from the title screen
(`itch/banner.png`), drawn square for square so it's sharp at any size, with a dark edge and a little glow.

## The symbols

| Symbol | Why |
| --- | --- |
| VDP (solid) | It needs the PICOVDP, with BIOS 2.x. It doesn't run on a TMS9918A |
| JOY or KEY (solid) | A joystick or a keyboard. Typing a number for Dial needs the keyboard |
| SID (outline) | Sound if there's a SID. Silent without one |
| SER (outline) | Link and Dial play over the serial port. Everything else works without it |

No speed symbol: it's made for 1 MHz (at 2 MHz the music runs fast and an octave high). No BIOS symbol: any BIOS 2.x will
do. The test suite passes in the emulator on BIOS 2.0, the first release for the video card, as it does on 2.1.0
(2026-12-17).
