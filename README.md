# Pumpkin Visualizer

A live-audio music visualizer that runs locally as a macOS Electron desktop app (and can also be served on the web at `/visualizer`). It listens to a live audio input—such as **BlackHole 2ch** carrying your Mac's system audio, rekordbox, or Serato—tracks beats, tempo, relative song energy, breakdowns, drops, drones, and vocals in real time, and drives 10 visualizers (`0`–`9`).

Everything runs offline in the desktop app (`three.js` and `butterchurn` are bundled in `renderer/vendor/`).

## Run it

Needs [Node.js](https://nodejs.org) 18+.

```bash
npm install
npm start
```

Allow microphone access on first launch so the app can read your audio input device.

## Getting your music into it

1. Install BlackHole 2ch (`brew install blackhole-2ch`).
2. In **Audio MIDI Setup**, create a **Multi-Output Device** with your speakers or DJ controller (primary) and BlackHole 2ch (drift correction on).
3. Set that Multi-Output Device as your Mac's sound output.
4. In the app, click **Scan devices**, pick **BlackHole 2ch**, then click **Start** (or click **Demo beat** to test with a built-in synth/vocal/drop loop).

## Visualizers (`0`–`9`)

| Key | Visualizer | Description |
|---|---|---|
| `0` | **Hypnotoad + Kraken storm (3D)** | Glowing Hypnotoad Moon in the storm sky with tightly masked MilkDrop 2 presets inside his pupils (`N`/`P` cycles presets), beat-synced forked lightning, off-screen Pirate galleons crewed by cyclops pumpkin-headed pirates (some wearing an eyepatch over their single eye) vs. Government Pirate-Hunter frigates trading cannonballs and sinking each other, a prowling ship-chasing tentacle, a colossal front-facing Kraken that hoists ships high overhead and drops them down into its gaping mouth, and an occasional Captain's ship's-wheel POV camera (`Space` cycles POV, `O` returns to wide view). |
| `1` | **Beat calibration** | Beat flash dot, live BPM & lock/hold status, onset-vs-threshold scrolling trace, and 6-band live spectrum meters. |
| `2` | **Spectrum analyzer** | Oscilloscope waveform, 96-bar log-frequency spectrum with peak holds, and band level meters. |
| `3` | **Pumpkin painter** | Persistent canvas where a spinning/bouncing pumpkin stamps and splatters paint on beats and drops (`C` clears). |
| `4` | **Pumpkin head-banger (3D)** | Bright vaporwave + chrome laser stage with the UCSB pumpkin guy (song-relative energy & fist-raising), kick-driven dog, vocal-driven fly (swapping sides with screen shake on drops), high-band crystals, and chrome UFO. |
| `5` | **MilkDrop presets** | Butterchurn WebGL MilkDrop 2 presets with beat-synced transitions and hard cuts on drops. |
| `6` | **MilkDrop + floating guy** | MilkDrop presets in the background with the 3D pumpkin head-banger tumbling and glowing in front. |
| `7` | **PS2 Crowd (Find the Mii)** | Pixelated PS2-style Mii Plaza with a color-changing checkered tile floor, 22 blocky trees, a Chomper monster that storms in to chase Miis, 360° camera orbit + Mii face follow-cam, and custom faces loaded from `renderer/assets/faces/`. |
| `8` | **Email Party (subject `.`)** | Starts empty and polls your email inbox for messages with exact subject **`.`** (body text/signatures allowed). Each attached or inline image triggers a corner inbox notification, a 3D envelope flying to the center podium with the camera following it, and a new Mii popping out of the envelope with confetti to join the party. Persists across mode switches. |
| `9` | **Boeing 777 + Titan (3D)** | 3rd-person Boeing 777 flying over procedurally generated low-poly hills textured live by the 16th MilkDrop preset (`cope + martin - mother-of-pearl`), stalked by a flayed skull-faced Titan that creeps in during build-ups and unleashes a full-frame 3-hit berserk assault on drops. |

## Custom Faces & Email Party Setup

- **Mode 7 custom faces:** Drop `.png`, `.jpg`, `.jpeg`, `.webp`, or `.gif` face images into `renderer/assets/faces/`. Any `pumpkin` image automatically gets a round ribbed pumpkin head; other faces map onto blocky PS2 heads with pixelated ears and hair.
- **Mode 8 Email Party (subject `.`):**
  1. Press **`B`** to open the Control Board → **Email Party — subject "." (mode 8)** (or store credentials locally in gitignored `.party-imap.json`).
  2. Enter your **IMAP Host** (e.g. `imap.gmail.com`), **Email**, and **App Password** (for Gmail, a 16-character Google App Password), then click **Save & Poll Email** (or set `IMAP_HOST`, `IMAP_USER`, `IMAP_PASS` environment variables).
  3. Have guests email a photo with **`.`** as the subject (body text/signatures are fine)—each image spawns one character out of an envelope at the center of the arena. You can also drop images directly into `renderer/assets/party-inbox/` to spawn guests locally.

## Keyboard Shortcuts

| Key | Action |
|---|---|
| `1`–`9` | Switch visualizer (`1`–`9`) |
| `B` / `T` | Open/close live Control Board |
| `N` / `P` | Next / previous MilkDrop preset (modes `5` & `6`) |
| `L` / `I` | Pin/hide MilkDrop preset title (`#<packIndex>/<total>  <name>`) |
| `Space` | Zoom into & follow a random Mii around the plaza (modes `7` & `8`) |
| `O` / `←` `→` | Return to / nudge 360° plaza camera orbit (modes `7` & `8`) |
| `⌫` / `Delete` | Delete most recently added Mii (mode `8`) |
| `X` | Wipe all Miis from the Email Party arena (mode `8`) |
| `↑` / `↓` | Adjust global beat/audio sensitivity |
| `F` | Toggle fullscreen |
| `H` | Show/hide level & FPS HUD |
| `C` | Clear Pumpkin Painter canvas (mode `3`) |
| `Esc` | Return to Audio Setup dialog |

## Control Board & Saved Settings

Press **`B`** to tune the beat engine, the 6 spectrum bands (cutoffs, gain, attack/release, floor, curve, relative vs. absolute mode), the band-to-movement mapping matrix, per-mode settings, and the Mode 8 IMAP email credentials while watching the visualizer live.

Settings save automatically to `~/Library/Application Support/pumpkin-visualizer/` on macOS (`settings.json`, `party-imap.json`, and `party-state.json`).

## Licenses

`three.js` and `butterchurn` (MIT) are bundled in `renderer/vendor/` with their license files.
