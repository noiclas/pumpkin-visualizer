# Pumpkin Visualizer

A live-audio music visualizer that runs locally as a native macOS app (`Pumpkin Visualizer.app` or via Electron) and can also be served on the web at `/visualizer`. It listens to a live audio input—such as **BlackHole 2ch** carrying your Mac's system audio, rekordbox, or Serato—tracks beats, tempo, relative song energy, breakdowns, drops, drones, and vocals in real time, and drives 13 visualizers (`0`–`9`, `;`, `[`, and `\`).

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

## Visualizers (`0`–`9`, `;`, `[` & `\`)

| Key | Visualizer | Description |
|---|---|---|
| `0` | **Hypnotoad + Kraken storm (3D)** | Glowing Hypnotoad Moon in the storm sky with tightly masked MilkDrop 2 presets inside his pupils (`N`/`P` cycles presets), beat-synced forked lightning, off-screen Pirate galleons crewed exclusively by eyepatch-wearing cyclops pumpkin pirates vs. Government Pirate-Hunter frigates with generic naval crews trading cannonballs and sinking each other, a prowling ship-chasing tentacle, and a *Pirates of the Caribbean*-inspired Kraken with two distinct spline-tentacle kill animations (hoisting ships overhead into its 3-ringed fanged maw, or wrapping arms around hulls to drag them underwater without surfacing its head). |
| `1` | **Beat calibration** | Beat flash dot, live BPM & lock/hold status, onset-vs-threshold scrolling trace, and 6-band live spectrum meters. |
| `2` | **Spectrum analyzer** | Oscilloscope waveform, 96-bar log-frequency spectrum with peak holds, and band level meters. |
| `3` | **Pumpkin painter** | Persistent canvas where a spinning/bouncing pumpkin stamps and splatters paint on beats and drops (`C` clears). |
| `4` | **Pumpkin head-banger (3D)** | Bright vaporwave + chrome laser stage with the UCSB pumpkin guy (song-relative energy & fist-raising), kick-driven dog, vocal-driven fly (swapping sides with screen shake on drops), high-band crystals, and chrome UFO. |
| `5` | **MilkDrop presets** | All 100 bundled Butterchurn WebGL2 MilkDrop 2 presets stepping sequentially (`#1/100` → `#100/100` via `N`/`P`), with beat-synced transitions and hard cuts on drops. |
| `6` | **MilkDrop + floating guy** | MilkDrop presets in the background with the 3D pumpkin head-banger tumbling and glowing in front. |
| `7` | **PS2 Crowd (Find the Mii)** | Pixelated PS2-style Mii Plaza with a color-changing checkered tile floor, 22 blocky trees, a Chomper monster that storms in to chase Miis, 360° camera orbit + Mii face follow-cam, and custom faces loaded from `renderer/assets/faces/`. |
| `8` | **Email Party (subject `.`)** | Polls your email inbox for messages with exact subject **`.`** (body text/signatures allowed) and permanently archives every photo into **Saved Photos** (`G`), spawning guests exclusively with square blocky PS2 Mii heads. Past emails never replay in a backlog queue when opening the mode—only new live emails enter the queue (`P` pause, `Q` clear, `Enter` spawn next queued/saved guest, `H` hide/show menu). |
| `9` | **Boeing 777 + Titan (3D)** | 3rd-person Boeing 777 flying over procedurally generated low-poly hills textured live by the 16th MilkDrop preset (`cope + martin - mother-of-pearl`), stalked by a flayed skull-faced Titan that creeps in during build-ups and unleashes a full-frame 3-hit berserk assault on drops. |
| `;` | **Marble Madness 3D (Non-ASCII HD + Visualizer 2 Walls)** | Direct full-resolution pixel-shaded 3D *Marble Madness* without ASCII quantization, projecting the complete **Visualizer `2`** layout (top `#66ccff` oscilloscope waveform box, `BASS`/`MID`/`HIGH` band zones, all 96 rainbow log-frequency bars + white peak-hold caps, and bottom horizontal level meters + red `BEAT` lamp) flush onto the vertical 3D cliff faces (`N`/`P` toggles Visualizer 2 projected walls vs. classic arcade cliffs, `V` flips instantaneously mid-roll between `;` Non-ASCII HD and `[` ASCII, `R` switches routes, `C` cycles palettes). |
| `[` | **Interactive ASCII Scenes (WebGL2)** | Three real-time moving WebGL2 ASCII scenes switched with `N` / `P`: **`#1/3 Currents Op-Art`** (Tame Impala *Currents* op-art streamlines parting around a draggable 3D chrome sphere into a psychedelic von Kármán wake, with clean emerald phosphor rendering on palette 4), **`#2/3 Marble Madness`** (locked at maximum sharpness over a bright full-screen `256×256` 7-zone downward-wrapping isometric world with 4 distinct branching physical routes switched per lap or via `R`, 3D vertical beat hops, beat/drop speed surges, glowing neon trail, and connected-surface ripples), and **`#3/3 Marble Madness: FFT Cliffs`** (projects the full Visualizer `2` waveform, 96-bar rainbow spectrum, and meters flush onto the vertical 3D cliff walls). Press `V` to compare directly against `;` Non-ASCII HD. |
| `\` | **Bloxorz (33-Stage Beat Emulation + MilkDrop)** | Autonomous, strictly non-playable beat-synced 3D emulation of all 33 stages of *Bloxorz* (`780464`–`614955`), complete with rigid-body 90° edge-pivot rolls on every detected beat, stone & fragile orange tiles, `○` soft / `✕` heavy / `( )` split-block switches, retractable mechanical bridges, and `■` goal-hole plunges. Press `N` / `P` to toggle between the original Bloxorz crimson-rust void background and live audio-reactive MilkDrop. |

## Custom Faces & Email Party Setup

- **Mode 7 custom faces:** Drop `.png`, `.jpg`, `.jpeg`, `.webp`, or `.gif` face images into `renderer/assets/faces/` (or `~/Library/Application Support/pumpkin-visualizer/faces/`). Any `pumpkin` image automatically gets a round ribbed pumpkin head; other faces map onto blocky PS2 heads with pixelated ears and hair.
- **Mode 8 Email Party (subject `.`):**
  1. Press **`B`** to open the Control Board → **Email Party — subject "." (mode 8)** (or store credentials locally in gitignored `.party-imap.json`).
  2. Enter your **IMAP Host** (e.g. `imap.gmail.com`), **Email**, and **App Password** (for Gmail, a 16-character Google App Password), then click **Save & Poll Email**.
  3. Every emailed photo (with **`.`** as the subject) is permanently saved into your **Saved Photos** gallery. Press **`G`** inside Mode `8` to open the **Queue & Saved Photos** drawer, **`H`** to toggle hiding the entire Mode `8` menu UI, **`Enter`** to spawn the next queued email or highlighted saved photo (`Shift+Enter` for instant drop), **`R`** for a random saved photo, **`P`** to pause/resume auto-spawning incoming emails, or **`Q`** to clear the incoming queue without losing saved photos.

## Keyboard Shortcuts

| Key | Action |
|---|---|
| `0`–`9`, `;`, `[`, `\` | Switch visualizer (`0`–`9`, `;` Non-ASCII 3D Marble Madness HD, `[` Interactive ASCII Scenes, `\` Bloxorz 33-Stage Beat Game) |
| `V` | Instantaneously toggle mid-roll between `;` Non-ASCII HD Marble Madness and `[` ASCII Marble Madness |
| `B` / `T` | Open/close live Control Board |
| `N` / `P` | Next / previous MilkDrop preset (`0`, `5`, `6`), toggle Visualizer 2 Projected Walls vs. Classic Arcade Walls (`;`), switch ASCII scene (`[`), or toggle Bloxorz Original vs. MilkDrop background (`\`) |
| `L` / `I` | Pin/hide active preset, Marble Madness 3D status, Bloxorz stage/passcode, or ASCII scene title |
| `R` / `M` / `C` | Switch Marble Madness route (`R` in `;` & `[`), cycle ASCII glyph mode (`M` in `[`), or cycle palette (`C` in `;` & `[`) |
| `G` | Open/close **Queue & Saved Photos** drawer (mode `8`) |
| `Q` / `P` / `Enter` | Clear incoming email queue (`Q`), pause/auto-spawn queue (`P`), or spawn next queued/saved guest (`Enter`, `Shift+Enter` instant) in mode `8` |
| `R` / `,` `.` / `S` | Spawn random saved photo (`R`), or select (`,` / `.`) and spawn (`S`, `Shift+S` instant) a saved photo in mode `8` |
| `⌫` / `Delete` | Remove most recently spawned Mii from the plaza (mode `8` — keeps saved photo) |
| `X` | Clear all Miis from the Email Party plaza (mode `8` — keeps all saved photos) |
| `Space` | Toggle Captain's POV (mode `0`), follow Mii (modes `7` & `8`), or trigger ASCII map ripple (mode `[`) |
| `O` / `←` `→` | Return to / nudge 360° camera orbit (modes `0`, `7`, `8`) |
| `↑` / `↓` | Adjust global beat/audio sensitivity |
| `F` | Toggle fullscreen |
| `H` | Toggle Mode `8` menu UI (in mode `8`, `Shift+H` toggles FPS HUD) or toggle level & FPS HUD (all other modes) |
| `C` | Clear Pumpkin Painter canvas (mode `3`) or cycle palette (mode `[`) |
| `Esc` | Close Mode `8` drawer, exit fullscreen, or return to Audio Setup dialog |

## Control Board & Saved Settings

Press **`B`** to tune the beat engine, the 6 spectrum bands (cutoffs, gain, attack/release, floor, curve, relative vs. absolute mode), the band-to-movement mapping matrix, per-mode settings, and the Mode 8 IMAP email credentials while watching the visualizer live.

Settings and saved Email Party photos persist in `~/Library/Application Support/pumpkin-visualizer/` on macOS (`settings.json`, `party-imap.json`, `party-state.json`, and `party-inbox/`).

## Licenses

`three.js` and `butterchurn` (MIT) are bundled in `renderer/vendor/` with their license files.
