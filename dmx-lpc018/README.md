# BETOPPER LPC018 ×4 — Standalone DMX512 Calibration & Visualizer Studio

A standalone macOS Electron DMX512 calibration wizard and live-audio lighting controller built specifically for **4× BETOPPER LPC018 (`54×1W RGB 3-in-1` Slim LED PAR)** stage lights and a **USB-to-DMX adapter**.

Kept 100% separate from the main `Pumpkin Visualizer` app inside `dmx-lpc018/` while sharing the exact same `BeatAnalyzer` AudioWorklet and `{ F, X }` beat/breakdown/riser/drop/vocal feature schema so merging later is seamless.

## Launch

Double-click **`Launch BETOPPER DMX Studio.command`** in Finder, or run from Terminal:

```bash
cd /Users/nic/pumpkin-visualizer/dmx-lpc018
npm start
```

Works immediately in **Pre-Flight Simulator Mode** even with zero hardware plugged in, and auto-detects `/dev/cu.usbserial*` / `/dev/cu.wchusbserial*` / `/dev/cu.SLAB_USBtoUART*` the instant you plug in your USB-to-DMX adapter.

## BETOPPER LPC018 Official DMX Map & Daisy-Chain Patch

Set all 4 units to **`7CH`** mode (default on rear 4-button LED display: `MENU` → `7CH` → `ENTER`) and wire a single 3-pin DMX XLR chain:

`Mac USB` ➔ `USB-to-DMX Adapter` ➔ `[DMX IN] Light #1 [DMX OUT]` ➔ `[DMX IN] Light #2 [DMX OUT]` ➔ `[DMX IN] Light #3 [DMX OUT]` ➔ `[DMX IN] Light #4`

| Fixture | Stage Slot | Rear Display Code | DMX Channels (`7CH`) |
|---|---|---|---|
| **Light #1** | Far Left | `7CH` + `A001` | `CH 1–7` |
| **Light #2** | Center Left | `7CH` + `A008` | `CH 8–14` |
| **Light #3** | Center Right | `7CH` + `A015` | `CH 15–21` |
| **Light #4** | Far Right | `7CH` + `A022` | `CH 22–28` |

### Official `7CH` Channel Map (`BETOPPER LPC018` Manual)
- **`CH1`**: Master Dimmer (`000–255` dark → full bright)
- **`CH2`**: Red (`000–255`)
- **`CH3`**: Green (`000–255`)
- **`CH4`**: Blue (`000–255`)
- **`CH5`**: Strobe — `000` = No Strobe, **`001–009` = Close LED (Hardware Blackout!)**, `010–255` = Strobe Slow → Fast *(automatically guarded by `encodeLpc018StrobeByte` so `001–009` is never emitted accidentally)*
- **`CH6`**: Hardware Macro (`000–050` = No Function / pure DMX software control)
- **`CH7`**: Macro Speed (`000–255`)

## Native macOS USB-to-DMX Hardware Support

`native/dmx_usb_sender.c` compiles automatically via `/usr/bin/clang` to `bin/dmx_usb_sender` with zero npm native addons required:
- **Open DMX / FTDI / CH340 / CP2102 USB-to-XLR cables**: `250,000` baud `8N2` via macOS `IOSSIOSPEED` + `135 µs` `TIOCSBRK` Break + `20 µs` `TIOCCBRK` Mark-After-Break at `40 Hz`.
- **ENTTEC DMX USB Pro / DMXKing ultraDMX**: Framed `0x7E` Label-6 DMX output packets.
- **Art-Net UDP (`:6454`)**: Built-in network DMX output.
