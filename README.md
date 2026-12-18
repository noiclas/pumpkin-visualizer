# Pumpkin Visualizer

A live-audio music visualizer that runs locally as a native macOS app (`Pumpkin Visualizer.app` or via Electron) and can also be served on the web at `/visualizer`. It listens to a live audio input—such as **BlackHole 2ch** carrying your Mac's system audio, rekordbox, or Serato—tracks beats, tempo, relative song energy, breakdowns, drops, drones, and vocals in real time, and drives 11 visualizers (`0`–`9` and `[`).

Everything runs 100% offline in the desktop app (`three.js` and `butterchurn` are bundled in `renderer/vendor/`).

## Install to Applications & Dock (macOS)

Needs [Node.js](https://nodejs.org) 18+.

```bash
npm install
npm run install:app
```

(Or double-click **`Install Pumpkin Visualizer.command`** in Finder.)

This packages and ad-hoc signs **`Pumpkin Visualizer.app`** with a custom Pumpkin icon, installs it directly into **`/Applications`**, migrates any local Email Party config/photos into `~/Library/Application Support/pumpkin-visualizer/`, and pins **`Pumpkin Visualizer`** to your **macOS Dock** so you never need to open Terminal to launch it.

To run directly from source during development instead:

```bash
npm start
```

Allow microphone / audio-input access on first launch so the app can read your audio input device.

## Getting your music into it

1. Install BlackHole 2ch (`brew install blackhole-2ch`).
2. In **Audio MIDI Setup**, create a **Multi-Output Device** with your speakers or DJ controller (primary) and BlackHole 2ch (drift correction on).
3. Set that Multi-Output Device as your Mac's sound output.
4. In **Pumpkin Visualizer**, click **Scan devices**, pick **BlackHole 2ch**, then click **Start** (or click **Demo beat** to test with a built-in synth/vocal/drop loop).

## Visualizers (`0`–`9` & `[`)

| Key | Visualizer | Description |
|---|---|---|
| `0` | **Hypnotoad + Kraken storm (3D)** | Glowing Hypnotoad Moon in the storm sky with tightly masked MilkDrop 2 presets inside his pupils (`N`/`P` cycles presets), beat-synced forked lightning, off-screen Pirate galleons crewed exclusively by eyepatch-wearing cyclops pumpkin pirates vs. Government Pirate-Hunter frigates with generic naval crews trading cannonballs and sinking each other, a prowling ship-chasing tentacle, and a *Pirates of the Caribbean*-inspired Kraken with two distinct spline-tentacle kill animations (hoisting ships overhead into its 3-ringed fanged maw, or wrapping arms around hulls to drag them underwater without surfacing its head). |
| `1` | **Beat calibration** | Beat flash dot, live BPM & lock/hold status, onset-vs-threshold scrolling trace, and 6-band live spectrum meters. |
| `2` | **Spectrum analyzer** | Oscilloscope waveform, 96-bar log-frequency spectrum with peak holds, and band level meters. |
| `3` | **Pumpkin painter** | Persistent canvas where a spinning/bouncing pumpkin stamps and splatters paint on beats and drops (`C` clears). |
| `4` | **Pumpkin head-banger (3D)** | Bright vaporwave + chrome laser stage with the UCSB pumpkin guy (song-relative energy & fist-raising), kick-driven dog, vocal-driven fly (swapping sides with screen shake on drops), high-band crystals, and chrome UFO. |
| `5` | **MilkDrop presets** | Butterchurn WebGL MilkDrop 2 presets with beat-synced transitions and hard cuts on drops. |
| `6` | **MilkDrop + floating guy** | MilkDrop presets in the background with the 3D pumpkin head-banger tumbling and glowing in front. |
| `7` | **PS2 Crowd (Find the Mii)** | Pixelated PS2-style Mii Plaza with a color-changing checkered tile floor, 22 blocky trees, a Chomper monster that storms in to chase Miis, 360° camera orbit + Mii face follow-cam, and custom faces loaded from `renderer/assets/faces/`. |
| `8` | **Email Party (subject `.`)** | Polls your email inbox for messages with exact subject **`.`** (body text/signatures allowed) and permanently archives every photo into **Saved Photos** (`G`). Past emails never replay in a backlog queue when opening the mode—only new live emails enter the queue (which you can pause with `P` or clear anytime with `Q`), and you can click or spawn any saved photo on demand via the 3D airmail envelope or instant plaza drop. |
| `9` | **Boeing 777 + Titan (3D)** | 3rd-person Boeing 777 flying over procedurally generated low-poly hills textured live by the 16th MilkDrop preset (`cope + martin - mother-of-pearl`), stalked by a flayed skull-faced Titan that creeps in during build-ups and unleashes a full-frame 3-hit berserk assault on drops. |
| `[` | **Currents Interactive ASCII (WebGL2)** | Real-time moving WebGL2 ASCII art tribute to Tame Impala's *Currents* cover art: diagonal op-art streamlines parting around a 3D metallic chrome sphere into a psychedelic von Kármán vortex wake, 3 ASCII glyph modes (`M`: Hybrid Flow directional glyphs, Classic Density Ramp, Dense 70-Char Typography), 5 color palettes (`C`), adjustable character size (`-` / `=`), bass chromatic RGB split, cursor stream swirling, click shockwave ripples, and a draggable/flickable chrome sphere (double-click to reset). |

## Custom Faces & Email Party Setup

- **Mode 7 custom faces:** Drop `.png`, `.jpg`, `.jpeg`, `.webp`, or `.gif` face images into `renderer/assets/faces/` (or `~/Library/Application Support/pumpkin-visualizer/faces/`). Any `pumpkin` image automatically gets a round ribbed pumpkin head; other faces map onto blocky PS2 heads with pixelated ears and hair.
- **Mode 8 Email Party (subject `.`):**
  1. Press **`B`** to open the Control Board → **Email Party — subject "." (mode 8)** (or store credentials locally in gitignored `.party-imap.json`).
  2. Enter your **IMAP Host** (e.g. `imap.gmail.com`), **Email**, and **App Password** (for Gmail, a 16-character Google App Password), then click **Save & Poll Email**.
  3. Every emailed photo (with **`.`** as the subject) is permanently saved into your **Saved Photos** gallery. Press **`G`** inside Mode `8` to open the **Queue & Saved Photos** drawer, click any saved photo to spawn them via the flying 3D envelope (or **⚡ Drop** / `Shift+Click` for an instant drop), press **`R`** to spawn a random saved photo, **`P`** to pause/resume auto-spawning incoming emails, or **`Q`** to clear the incoming queue without losing saved photos.

## Keyboard Shortcuts

| Key | Action |
|---|---|
| `0`–`9`, `[` | Switch visualizer (`0`–`9`, `[` Currents ASCII) |
| `B` / `T` | Open/close live Control Board |
| `N` / `P` | Next / previous MilkDrop preset (modes `0`, `5`, `6`) |
| `L` / `I` | Pin/hide MilkDrop preset title (`#<packIndex>/<total>  <name>`) |
| `M` / `C` / `-` `=` | Cycle ASCII glyph mode (`M`), color palette (`C`), or character size (`-` / `=`) in mode `[` |
| `G` | Open/close **Queue & Saved Photos** drawer (mode `8`) |
| `Q` / `P` / `Enter` | Clear incoming email queue (`Q`), pause/auto-spawn queue (`P`), or spawn next queued guest (`Enter`) in mode `8` |
| `R` / `,` `.` / `S` | Spawn random saved photo (`R`), or select (`,` / `.`) and spawn (`S`, `Shift+S` instant) a saved photo in mode `8` |
| `⌫` / `Delete` | Remove most recently spawned Mii from the plaza (mode `8` — keeps saved photo) |
| `X` | Clear all Miis from the Email Party plaza (mode `8` — keeps all saved photos) |
| `Space` | Toggle Captain's POV (mode `0`), follow Mii (modes `7` & `8`), or trigger ASCII shockwave (mode `[`) |
| `O` / `←` `→` | Return to / nudge 360° camera orbit (modes `0`, `7`, `8`) |
| `↑` / `↓` | Adjust global beat/audio sensitivity |
| `F` | Toggle fullscreen |
| `H` | Show/hide level & FPS HUD |
| `C` | Clear Pumpkin Painter canvas (mode `3`) or cycle palette (mode `[`) |
| `Esc` | Close Mode `8` drawer, exit fullscreen, or return to Audio Setup dialog |

## Control Board & Saved Settings

Press **`B`** to tune the beat engine, the 6 spectrum bands (cutoffs, gain, attack/release, floor, curve, relative vs. absolute mode), the band-to-movement mapping matrix, per-mode settings, and the Mode 8 IMAP email credentials while watching the visualizer live.

Settings and saved Email Party photos persist in `~/Library/Application Support/pumpkin-visualizer/` on macOS (`settings.json`, `party-imap.json`, `party-state.json`, and `party-inbox/`).

## Licenses

`three.js` and `butterchurn` (MIT) are bundled in `renderer/vendor/` with their license files.
