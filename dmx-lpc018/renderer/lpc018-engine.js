/*
 * lpc018-engine.js — Pure, merge-ready BETOPPER LPC018 (54x1W RGB PAR) x4 DMX512 Engine
 *
 * Official BETOPPER LPC018 DMX Specification:
 *   7-Channel Mode (Default "7CH" on rear display):
 *     CH1: Total Dimming (000-255 linear dark -> light)
 *     CH2: Red Dimming   (000-255)
 *     CH3: Green Dimming (000-255)
 *     CH4: Blue Dimming  (000-255)
 *     CH5: Strobe        (000 = No Strobe, 001-009 = CLOSE LED / BLACKOUT TRAP!, 010-255 = Slow -> Fast)
 *     CH6: Macro         (000-050 = No Function / DMX RGB active,
 *                         051-100 = Colors Jump, 101-150 = Colors Fade,
 *                         151-200 = Colors Pulse, 201-255 = Onboard Sound)
 *     CH7: Macro Speed   (000-255 Slow -> Fast)
 *
 *   3-Channel Mode ("3CH" on rear display):
 *     CH1: Red (000-255), CH2: Green (000-255), CH3: Blue (000-255)
 *
 * Consumes the exact { F, X } live audio feature schema produced by Pumpkin Visualizer
 * so merging into Pumpkin Visualizer later requires zero signal-processing rewrite.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LPC018Engine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const clamp01 = v => Math.max(0, Math.min(1, v));

  function hslToRgb01(hDeg, s, l) {
    const h = (((hDeg % 360) + 360) % 360) / 60;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs((h % 2) - 1));
    let r = 0, g = 0, b = 0;
    if (h < 1) { r = c; g = x; }
    else if (h < 2) { r = x; g = c; }
    else if (h < 3) { g = c; b = x; }
    else if (h < 4) { g = x; b = c; }
    else if (h < 5) { r = x; b = c; }
    else { r = c; b = x; }
    const m = l - c * 0.5;
    return [clamp01(r + m), clamp01(g + m), clamp01(b + m)];
  }

  const PATCH_PRESETS = {
    '7ch-contiguous': {
      label: '7CH Contiguous (A001 · A008 · A015 · A022) — Recommended',
      chMode: 7,
      addresses: [1, 8, 15, 22],
    },
    '3ch-contiguous': {
      label: '3CH Compact RGB (d001 · d004 · d007 · d010)',
      chMode: 3,
      addresses: [1, 4, 7, 10],
    },
    'overlap-d1-4-3ch': {
      label: 'As-Is Diagnostic 3CH (d001 · d002 · d003 · d004 — Overlapping)',
      chMode: 3,
      addresses: [1, 2, 3, 4],
    },
    'overlap-d1-4-7ch': {
      label: 'As-Is Diagnostic 7CH (d001 · d002 · d003 · d004 — Overlapping)',
      chMode: 7,
      addresses: [1, 2, 3, 4],
    },
    '7ch-8spaced': {
      label: '7CH 8-Boundary (A001 · A009 · A017 · A025)',
      chMode: 7,
      addresses: [1, 9, 17, 25],
    },
    '7ch-unison': {
      label: '7CH Unison Mirror (All 4 set to 001)',
      chMode: 7,
      addresses: [1, 1, 1, 1],
    },
  };

  const SHOW_MODES = [
    {
      id: 'stage-split',
      name: '1 · Stage Split (Outer Kick / Inner Vocal)',
      desc: 'Cans 1 & 4 slam with kick/bass & beat envelope; Cans 2 & 3 ride vocals, mids & treble shimmer; full 4-can white+strobe impact on Drops.',
    },
    {
      id: 'beat-chase',
      name: '2 · Beat Ping-Pong Runner',
      desc: ' Crisp 1 → 2 → 3 → 4 → 3 → 2 chase advancing strictly on detected beats, widening & shifting color on phrase hits and high song energy.',
    },
    {
      id: 'vapor-laser',
      name: '3 · Vaporwave & Chrome Stage',
      desc: 'Matches Pumpkin Head-Banger (Mode 4): electric magenta, cyan & ultraviolet waves radiating from center cans (2 & 3) out to wings (1 & 4).',
    },
    {
      id: 'pearl-fire',
      name: '4 · Mother-of-Pearl → Liquid Fire',
      desc: 'Inspired by MilkDrop #16 & #17: iridescent opal/cyan shimmer in grooves & breakdowns that erupts into crimson/amber fire on heavy bass & drops.',
    },
    {
      id: 'eq-bars',
      name: '5 · 4-Fixture Live Spectrum Wall',
      desc: 'Maps your 4 physical lights left-to-right as live EQ bands: #1 Sub/Kick (Red) · #2 Low-Mid (Amber) · #3 Vocal/Mid (Emerald) · #4 Highs (Cyan/Blue).',
    },
    {
      id: 'drop-architect',
      name: '6 · Breakdown → Riser → Drop Architect',
      desc: 'Automatically breathes deep indigo in breakdowns, accelerates a rising white tension sweep during builds, and triggers synchronized CH5 strobe on Drops.',
    },
    {
      id: 'strobe-blinder',
      name: '7 · Festival Blinder & Strobe Deck',
      desc: 'High-contrast dark club floor punctuated by sharp beat blinders and live Space / S / 1-4 performance triggers.',
    },
    {
      id: 'manual-desk',
      name: '8 · Manual 7CH DMX Console',
      desc: 'Direct per-channel raw fader control (CH1 Master, CH2-4 RGB, CH5 Strobe, CH6 Macro, CH7 Speed) for bench & engineering tests.',
    },
  ];

  function makeDefaultRig() {
    return {
      chMode: 7,                // 7 or 3
      patchPreset: '7ch-contiguous',
      masterCeiling: 0.85,      // 0.05..1.00 global room brightness cap
      gamma: 1.8,               // 1.0 | 1.8 | 2.2
      allowHwStrobe: true,      // allow CH5 hardware strobe on drops / S key
      dropStrobeSpeed: 0.78,    // 0..1 -> maps safely to CH5 010..255
      fixtures: [
        { id: 1, name: 'Light 1 · Far Left',     address: 1,  stageSlot: 0, rGain: 1.0, gGain: 1.0, bGain: 1.0, dimTrim: 1.0, enabled: true },
        { id: 2, name: 'Light 2 · Center Left',  address: 8,  stageSlot: 1, rGain: 1.0, gGain: 1.0, bGain: 1.0, dimTrim: 1.0, enabled: true },
        { id: 3, name: 'Light 3 · Center Right', address: 15, stageSlot: 2, rGain: 1.0, gGain: 1.0, bGain: 1.0, dimTrim: 1.0, enabled: true },
        { id: 4, name: 'Light 4 · Far Right',    address: 22, stageSlot: 3, rGain: 1.0, gGain: 1.0, bGain: 1.0, dimTrim: 1.0, enabled: true },
      ],
    };
  }

  /**
   * Encodes safe CH5 strobe value for BETOPPER LPC018 in 7CH mode.
   * CRITICAL MANUAL RULE:
   *   000     = No Strobe (LEDs normal)
   *   001-009 = Close LED (BLACKOUT!) -> MUST NEVER BE EMITTED ACCIDENTALLY
   *   010-255 = Strobe slow -> fast
   */
  function encodeLpc018StrobeByte(strobeRate01, forceCloseLed = false) {
    if (forceCloseLed) return 5; // Explicit test of 001-009 Close LED in Calibration Step 5 only
    if (!strobeRate01 || strobeRate01 <= 0.005) return 0;
    return clamp(Math.round(10 + clamp01(strobeRate01) * 245), 10, 255);
  }

  function formatMenuAddr(addr) {
    return 'A' + String(clamp(Math.round(addr || 1), 1, 512)).padStart(3, '0');
  }

  function createLpc018Engine(savedRig) {
    const rig = makeDefaultRig();
    if (savedRig && typeof savedRig === 'object') {
      Object.assign(rig, savedRig);
      if (Array.isArray(savedRig.fixtures) && savedRig.fixtures.length === 4) {
        rig.fixtures = savedRig.fixtures.map((f, i) => ({ ...makeDefaultRig().fixtures[i], ...f, id: i + 1 }));
      }
    }

    const universe = new Uint8Array(512);

    // Logical per-fixture state before & after DMX encoding (for live 54-LED stage preview)
    const fixtureOut = Array.from({ length: 4 }, (_, i) => ({
      id: i + 1,
      dim: 0, r: 0, g: 0, b: 0,          // 0..1 logical values
      strobe: 0,                          // 0..1 strobe rate
      macroByte: 0,                       // raw CH6 override (0..255)
      macroSpeedByte: 0,                  // raw CH7 override (0..255)
      forceCloseLed: false,
      dmxBytes: [0, 0, 0, 0, 0, 0, 0],    // actual CH1..CH7 (or CH1..CH3) bytes written
      previewRgb: [0, 0, 0],              // 0..255 simulated LED output (includes strobe flicker)
    }));

    const runtime = {
      activeTab: 'show',        // 'show' | 'cal'
      showId: 'stage-split',
      blackout: false,
      blinderHeld: false,
      strobeHeld: false,
      soloFlash: [false, false, false, false],
      hueBase: 195,
      beatFlash: 0,
      dropFlash: 0,
      runnerIdx: 0,
      runnerDir: 1,
      lastBeatCount: -1,
      manual: {
        targetFixture: 0,       // 0 = All 4 fixtures, 1..4 = individual fixture
        ch: [
          [255, 255, 60, 180, 0, 0, 0],
          [255, 40, 220, 255, 0, 0, 0],
          [255, 40, 220, 255, 0, 0, 0],
          [255, 255, 60, 180, 0, 0, 0],
        ],
      },
      cal: {
        step: 1,                // 1..6
        autoCycle: true,
        rollIdx: 0,             // 0..3 active fixture in Step 3
        rollTimer: 0,
        rgbPhase: 0,            // 0=R, 1=G, 2=B, 3=White in Step 4
        rgbTimer: 0,
        strobeTestMode: 'off',  // 'off' | 'close-guard' | 'slow' | 'med' | 'fast' | 'sw-beat'
        probePulse: 0,
      },
    };

    function applyPatchPreset(presetKey) {
      const p = PATCH_PRESETS[presetKey];
      if (!p) return;
      rig.patchPreset = presetKey;
      rig.chMode = p.chMode;
      for (let i = 0; i < 4; i++) rig.fixtures[i].address = p.addresses[i];
    }

    function detectAddressConflicts() {
      const width = rig.chMode === 3 ? 3 : 7;
      const warnings = [];
      for (let i = 0; i < 4; i++) {
        const a = rig.fixtures[i];
        if (a.address < 1 || a.address + width - 1 > 512) {
          warnings.push(`Light #${a.id} (${formatMenuAddr(a.address)}) overflows channel 512 in ${width}CH mode.`);
        }
        for (let j = i + 1; j < 4; j++) {
          const b = rig.fixtures[j];
          if (a.address === b.address) {
            if (rig.patchPreset !== '7ch-unison') {
              warnings.push(`Lights #${a.id} and #${b.id} share ${formatMenuAddr(a.address)} — they will mirror identically.`);
            }
          } else {
            const aEnd = a.address + width - 1;
            const bEnd = b.address + width - 1;
            if (a.address <= bEnd && b.address <= aEnd) {
              warnings.push(
                `CHANNEL COLLISION: Light #${a.id} (${a.address}–${aEnd}) overlaps Light #${b.id} (${b.address}–${bEnd})! ` +
                `Set Light #${b.id} to ${formatMenuAddr(aEnd + 1)} or higher.`
              );
            }
          }
        }
      }
      return warnings;
    }

    function evalCalibration(dt, now) {
      const c = runtime.cal;
      for (let i = 0; i < 4; i++) {
        const o = fixtureOut[i];
        o.dim = 0; o.r = 0; o.g = 0; o.b = 0;
        o.strobe = 0; o.macroByte = 0; o.macroSpeedByte = 0; o.forceCloseLed = false;
      }

      if (c.step === 1) {
        // Gentle idle breathing signature colors so you can preview chain layout
        const breath = 0.35 + 0.25 * Math.sin(now * 2.2);
        const sigs = [[0, 0.85, 1.0], [1.0, 0.2, 0.8], [1.0, 0.78, 0.15], [0.2, 1.0, 0.55]];
        for (let i = 0; i < 4; i++) {
          fixtureOut[i].dim = breath;
          [fixtureOut[i].r, fixtureOut[i].g, fixtureOut[i].b] = sigs[i];
        }
      } else if (c.step === 2) {
        // USB-DMX Handshake pulse: crisp emerald-cyan heartbeat across all 4 lights
        const pulse = 0.30 + 0.70 * Math.pow(0.5 + 0.5 * Math.sin(now * 5.0), 2.0);
        for (let i = 0; i < 4; i++) {
          fixtureOut[i].dim = pulse;
          fixtureOut[i].r = 0.05; fixtureOut[i].g = 1.0; fixtureOut[i].b = 0.55;
        }
      } else if (c.step === 3) {
        // Daisy-Chain Sequential Roll-Call (1 -> 2 -> 3 -> 4 ONLY)
        if (c.autoCycle) {
          c.rollTimer += dt;
          if (c.rollTimer >= 1.65) {
            c.rollTimer = 0;
            c.rollIdx = (c.rollIdx + 1) % 4;
          }
        }
        const sigs = [
          [0.10, 0.90, 1.00], // #1 Electric Cyan
          [1.00, 0.18, 0.78], // #2 Neon Magenta
          [1.00, 0.78, 0.10], // #3 Amber Gold
          [0.15, 1.00, 0.48], // #4 Emerald Green
        ];
        const active = clamp(c.rollIdx, 0, 3);
        fixtureOut[active].dim = 1.0;
        [fixtureOut[active].r, fixtureOut[active].g, fixtureOut[active].b] = sigs[active];
      } else if (c.step === 4) {
        // RGB Polarity & White-Balance Trim
        if (c.autoCycle) {
          c.rgbTimer += dt;
          if (c.rgbTimer >= 1.8) {
            c.rgbTimer = 0;
            c.rgbPhase = (c.rgbPhase + 1) % 4;
          }
        }
        const cols = [
          [1, 0, 0], // Pure CH2 Red
          [0, 1, 0], // Pure CH3 Green
          [0, 0, 1], // Pure CH4 Blue
          [1, 1, 1], // Balanced White
        ];
        const rgb = cols[clamp(c.rgbPhase, 0, 3)];
        for (let i = 0; i < 4; i++) {
          fixtureOut[i].dim = 1.0;
          [fixtureOut[i].r, fixtureOut[i].g, fixtureOut[i].b] = rgb;
        }
      } else if (c.step === 5) {
        // LPC018 CH5 Strobe Dead-Zone & Hardware Strobe Test
        const swGate = (Math.floor(now * 14) % 2) === 0 ? 1.0 : 0.0;
        for (let i = 0; i < 4; i++) {
          fixtureOut[i].dim = c.strobeTestMode === 'sw-beat' ? swGate : 1.0;
          fixtureOut[i].r = 0.85; fixtureOut[i].g = 0.95; fixtureOut[i].b = 1.0;
          if (c.strobeTestMode === 'slow') fixtureOut[i].strobe = 0.14;       // CH5 ~ 044
          else if (c.strobeTestMode === 'med') fixtureOut[i].strobe = 0.52;   // CH5 ~ 137
          else if (c.strobeTestMode === 'fast') fixtureOut[i].strobe = 0.92;  // CH5 ~ 235
          else if (c.strobeTestMode === 'close-guard') fixtureOut[i].forceCloseLed = true; // Intentional CH5=005 blackout check
        }
      } else if (c.step === 6) {
        // 40 Hz Full-Chain 28-Channel Wave & Drop Soak Test
        for (let i = 0; i < 4; i++) {
          const slot = rig.fixtures[i].stageSlot ?? i;
          const wave = 0.5 + 0.5 * Math.sin(now * 4.8 - slot * 0.95);
          const hue = (now * 75 + slot * 58) % 360;
          const [r, g, b] = hslToRgb01(hue, 0.95, 0.52);
          fixtureOut[i].dim = 0.25 + 0.75 * Math.pow(wave, 1.4);
          fixtureOut[i].r = r; fixtureOut[i].g = g; fixtureOut[i].b = b;
        }
      }
    }

    function evalShow(audio, dt, now) {
      const F = audio?.F || { bass: 0, mid: 0, high: 0, level: 0, beat: false, beatStr: 0, beatCount: 0, phase: 0 };
      const X = audio?.X || { relLevel: 0.45, breakdown: false, build: 0, drop: false, vocal: 0, voiceEnv: 0, drone: 0 };

      if (F.beat && F.beatCount !== runtime.lastBeatCount) {
        runtime.lastBeatCount = F.beatCount;
        runtime.beatFlash = Math.max(runtime.beatFlash, 0.75 + 0.25 * (F.beatStr || 0.8));
        runtime.hueBase = (runtime.hueBase + 18 + 24 * (F.beatStr || 0.5)) % 360;

        // Ping-pong step: 0 -> 1 -> 2 -> 3 -> 2 -> 1
        let next = runtime.runnerIdx + runtime.runnerDir;
        if (next > 3) { next = 2; runtime.runnerDir = -1; }
        else if (next < 0) { next = 1; runtime.runnerDir = 1; }
        runtime.runnerIdx = next;
      }
      runtime.beatFlash *= Math.exp(-dt * 8.5);

      if (X.drop) runtime.dropFlash = 1.0;
      runtime.dropFlash *= Math.exp(-dt * 1.85);

      // Order fixtures left-to-right by stageSlot (0..3)
      const bySlot = [0, 1, 2, 3];
      for (let i = 0; i < 4; i++) {
        const s = clamp(rig.fixtures[i].stageSlot ?? i, 0, 3);
        bySlot[s] = i;
      }

      for (let i = 0; i < 4; i++) {
        fixtureOut[i].macroByte = 0;
        fixtureOut[i].macroSpeedByte = 0;
        fixtureOut[i].forceCloseLed = false;
        fixtureOut[i].strobe = 0;
      }

      const id = runtime.showId;

      if (id === 'manual-desk') {
        for (let i = 0; i < 4; i++) {
          const ch = runtime.manual.ch[i];
          const o = fixtureOut[i];
          o.dim = ch[0] / 255;
          o.r = ch[1] / 255;
          o.g = ch[2] / 255;
          o.b = ch[3] / 255;
          o.strobe = ch[4] >= 10 ? (ch[4] - 10) / 245 : 0;
          o.forceCloseLed = (ch[4] >= 1 && ch[4] <= 9);
          o.macroByte = ch[5];
          o.macroSpeedByte = ch[6];
        }
        return;
      }

      if (id === 'stage-split') {
        const outerCol = hslToRgb01(runtime.hueBase, 0.96, 0.52);
        const innerCol = hslToRgb01((runtime.hueBase + 145) % 360, 0.92, 0.55);
        const outerDim = clamp01(0.10 + F.bass * 0.82 + runtime.beatFlash * 0.55);
        const innerDim = clamp01(0.12 + F.mid * 0.62 + (X.voiceEnv || 0) * 0.45 + F.high * 0.35);

        for (const slot of [0, 3]) {
          const fi = bySlot[slot];
          fixtureOut[fi].dim = outerDim;
          [fixtureOut[fi].r, fixtureOut[fi].g, fixtureOut[fi].b] = outerCol;
        }
        for (const slot of [1, 2]) {
          const fi = bySlot[slot];
          fixtureOut[fi].dim = innerDim;
          const shimmer = clamp01(F.high * 0.55);
          fixtureOut[fi].r = clamp01(innerCol[0] + shimmer * 0.45);
          fixtureOut[fi].g = clamp01(innerCol[1] + shimmer * 0.45);
          fixtureOut[fi].b = clamp01(innerCol[2] + shimmer * 0.55);
        }
      } else if (id === 'beat-chase') {
        const baseCol = hslToRgb01(runtime.hueBase, 0.95, 0.53);
        const tailCol = hslToRgb01((runtime.hueBase + 55) % 360, 0.90, 0.46);
        for (let slot = 0; slot < 4; slot++) {
          const fi = bySlot[slot];
          const dist = Math.abs(slot - runtime.runnerIdx);
          const wide = clamp01((X.relLevel || 0.45) - 0.55) * 1.4;
          const hit = dist === 0 ? 1.0 : (dist === 1 ? clamp01(0.24 + wide) : 0.08);
          fixtureOut[fi].dim = clamp01(hit * (0.38 + 0.62 * Math.max(F.level, runtime.beatFlash, 0.35)));
          const col = dist === 0 ? baseCol : tailCol;
          [fixtureOut[fi].r, fixtureOut[fi].g, fixtureOut[fi].b] = col;
        }
      } else if (id === 'vapor-laser') {
        // Vaporwave magenta (#ff1ea8), electric cyan (#00f0ff), chrome violet (#8c3bff)
        const ph = (F.phase || 0) * Math.PI * 2 + now * 1.6;
        for (let slot = 0; slot < 4; slot++) {
          const fi = bySlot[slot];
          const centerDist = Math.abs(slot - 1.5); // 0.5 inner, 1.5 outer
          const wave = 0.5 + 0.5 * Math.sin(ph - centerDist * 1.45);
          const mixT = clamp01(wave * 0.75 + F.high * 0.35);
          fixtureOut[fi].r = clamp01(1.0 * (1 - mixT) + 0.04 * mixT + runtime.beatFlash * 0.25);
          fixtureOut[fi].g = clamp01(0.10 * (1 - mixT) + 0.94 * mixT + runtime.beatFlash * 0.18);
          fixtureOut[fi].b = clamp01(0.72 * (1 - mixT) + 1.00 * mixT);
          fixtureOut[fi].dim = clamp01(0.20 + 0.55 * F.level + 0.42 * runtime.beatFlash + 0.22 * wave);
        }
      } else if (id === 'pearl-fire') {
        // MilkDrop #16 (Mother-of-Pearl) <-> #17 (Explosion of Red Liquid Fire)
        const fire = clamp01((F.bass - 0.36) * 1.55 + runtime.dropFlash * 0.95 + runtime.beatFlash * 0.35);
        for (let slot = 0; slot < 4; slot++) {
          const fi = bySlot[slot];
          const pearlHue = (182 + 48 * Math.sin(now * 1.3 + slot * 1.1) + 35 * (X.voiceEnv || 0)) % 360;
          const pearl = hslToRgb01(pearlHue, 0.72, 0.62);
          const fireCol = slot === 1 || slot === 2 ? [1.0, 0.36, 0.03] : [1.0, 0.07, 0.02];
          fixtureOut[fi].r = pearl[0] * (1 - fire) + fireCol[0] * fire;
          fixtureOut[fi].g = pearl[1] * (1 - fire) + fireCol[1] * fire;
          fixtureOut[fi].b = pearl[2] * (1 - fire) + fireCol[2] * fire;
          fixtureOut[fi].dim = clamp01(0.22 + 0.52 * F.level + 0.48 * fire);
        }
      } else if (id === 'eq-bars') {
        const bands = [
          { v: clamp01(F.bass * 1.12), col: [1.00, 0.14, 0.12] },
          { v: clamp01(F.bass * 0.45 + F.mid * 0.75), col: [1.00, 0.68, 0.08] },
          { v: clamp01(F.mid * 0.75 + (X.voiceEnv || 0) * 0.55), col: [0.12, 0.98, 0.52] },
          { v: clamp01(F.high * 1.20), col: [0.18, 0.72, 1.00] },
        ];
        for (let slot = 0; slot < 4; slot++) {
          const fi = bySlot[slot];
          fixtureOut[fi].dim = clamp01(0.06 + bands[slot].v * 0.94);
          [fixtureOut[fi].r, fixtureOut[fi].g, fixtureOut[fi].b] = bands[slot].col;
        }
      } else if (id === 'drop-architect') {
        if (X.breakdown) {
          const bld = clamp01(X.build || 0);
          const pulseHz = 1.6 + bld * 11.0;
          const throb = 0.5 + 0.5 * Math.sin(now * pulseHz * Math.PI * 2);
          for (let slot = 0; slot < 4; slot++) {
            const fi = bySlot[slot];
            const lit = bld > 0.15 ? throb : (0.35 + 0.25 * Math.sin(now * 1.4 + slot));
            fixtureOut[fi].r = clamp01(0.08 + bld * 0.92);
            fixtureOut[fi].g = clamp01(0.16 + bld * 0.78);
            fixtureOut[fi].b = 1.0;
            fixtureOut[fi].dim = clamp01((0.16 + bld * 0.78) * lit);
            if (bld > 0.78 && rig.allowHwStrobe) fixtureOut[fi].strobe = (bld - 0.78) * 3.5;
          }
        } else {
          const col = hslToRgb01(runtime.hueBase, 0.95, 0.52);
          for (let slot = 0; slot < 4; slot++) {
            const fi = bySlot[slot];
            const isWing = (slot === 0 || slot === 3);
            fixtureOut[fi].dim = clamp01(0.14 + (isWing ? F.bass : F.mid) * 0.72 + runtime.beatFlash * 0.45);
            [fixtureOut[fi].r, fixtureOut[fi].g, fixtureOut[fi].b] = isWing ? col : hslToRgb01((runtime.hueBase + 120) % 360, 0.92, 0.54);
          }
        }
      } else if (id === 'strobe-blinder') {
        const hit = runtime.beatFlash > 0.48 ? runtime.beatFlash : 0.05;
        const col = hslToRgb01(runtime.hueBase, 0.88, 0.58);
        for (let slot = 0; slot < 4; slot++) {
          const fi = bySlot[slot];
          fixtureOut[fi].dim = clamp01(hit * (slot % 2 === (F.beatCount % 2) ? 1.0 : 0.35));
          [fixtureOut[fi].r, fixtureOut[fi].g, fixtureOut[fi].b] = col;
        }
      }

      // Drop burst across all audio-reactive shows
      if (runtime.dropFlash > 0.35) {
        const w = clamp01((runtime.dropFlash - 0.35) / 0.65);
        for (let i = 0; i < 4; i++) {
          fixtureOut[i].dim = clamp01(fixtureOut[i].dim + w * 0.85);
          fixtureOut[i].r = clamp01(fixtureOut[i].r + w * 0.75);
          fixtureOut[i].g = clamp01(fixtureOut[i].g + w * 0.75);
          fixtureOut[i].b = clamp01(fixtureOut[i].b + w * 0.75);
          if (rig.allowHwStrobe && runtime.dropFlash > 0.62) {
            fixtureOut[i].strobe = Math.max(fixtureOut[i].strobe, rig.dropStrobeSpeed);
          }
        }
      }
    }

    function packUniverse(now) {
      universe.fill(0);
      const gamma = rig.gamma || 1.8;
      const ceiling = clamp(rig.masterCeiling ?? 0.85, 0.05, 1.0);
      const is3Ch = rig.chMode === 3;

      for (let i = 0; i < 4; i++) {
        const fCfg = rig.fixtures[i];
        const out = fixtureOut[i];

        let dim = out.dim;
        let r = out.r;
        let g = out.g;
        let b = out.b;
        let strobe = out.strobe;

        // Live performance overrides (Space Blinder, S Strobe, 1-4 Solo Flash, B Blackout)
        if (runtime.soloFlash[i]) {
          dim = 1.0; r = 1.0; g = 1.0; b = 1.0;
        }
        if (runtime.blinderHeld) {
          dim = 1.0; r = 1.0; g = 0.97; b = 0.92;
        }
        if (runtime.strobeHeld) {
          dim = Math.max(dim, 1.0);
          if (r + g + b < 0.15) { r = 1; g = 1; b = 1; }
          strobe = Math.max(strobe, rig.dropStrobeSpeed || 0.82);
        }
        if (runtime.blackout || !fCfg.enabled) {
          dim = 0; r = 0; g = 0; b = 0; strobe = 0;
        }

        const effDim = clamp01(dim * ceiling * clamp(fCfg.dimTrim ?? 1.0, 0, 1.2));
        const rCal = Math.pow(clamp01(r * clamp(fCfg.rGain ?? 1.0, 0.2, 1.2)), gamma);
        const gCal = Math.pow(clamp01(g * clamp(fCfg.gGain ?? 1.0, 0.2, 1.2)), gamma);
        const bCal = Math.pow(clamp01(b * clamp(fCfg.bGain ?? 1.0, 0.2, 1.2)), gamma);

        const baseIdx = clamp(Math.round(fCfg.address || 1), 1, 512) - 1;

        if (is3Ch) {
          // 3CH Mode has no hardware dimmer or strobe channel: fold dimmer & software strobe into RGB
          let swStrobeGate = 1.0;
          if (strobe > 0.01) {
            const hz = 3 + strobe * 19;
            swStrobeGate = (Math.sin(now * hz * Math.PI * 2) > 0) ? 1.0 : 0.0;
          }
          const rb = clamp(Math.round(rCal * effDim * swStrobeGate * 255), 0, 255);
          const gb = clamp(Math.round(gCal * effDim * swStrobeGate * 255), 0, 255);
          const bb = clamp(Math.round(bCal * effDim * swStrobeGate * 255), 0, 255);
          if (baseIdx < 512) universe[baseIdx] = rb;
          if (baseIdx + 1 < 512) universe[baseIdx + 1] = gb;
          if (baseIdx + 2 < 512) universe[baseIdx + 2] = bb;
          out.dmxBytes = [rb, gb, bb, 0, 0, 0, 0];
          out.previewRgb = [
            Math.round(clamp01(r * (fCfg.rGain ?? 1)) * effDim * swStrobeGate * 255),
            Math.round(clamp01(g * (fCfg.gGain ?? 1)) * effDim * swStrobeGate * 255),
            Math.round(clamp01(b * (fCfg.bGain ?? 1)) * effDim * swStrobeGate * 255),
          ];
        } else {
          // 7CH Mode: CH1 Master Dimmer, CH2-4 RGB, CH5 Safe Strobe (skip 001-009!), CH6 Macro, CH7 Speed
          const ch1 = clamp(Math.round(effDim * 255), 0, 255);
          const ch2 = clamp(Math.round(rCal * 255), 0, 255);
          const ch3 = clamp(Math.round(gCal * 255), 0, 255);
          const ch4 = clamp(Math.round(bCal * 255), 0, 255);
          const ch5 = encodeLpc018StrobeByte(
            (rig.allowHwStrobe || runtime.activeTab === 'cal' || runtime.strobeHeld || runtime.showId === 'manual-desk') ? strobe : 0,
            out.forceCloseLed
          );
          const ch6 = clamp(Math.round(out.macroByte || 0), 0, 255);
          const ch7 = clamp(Math.round(out.macroSpeedByte || 0), 0, 255);

          const bytes = [ch1, ch2, ch3, ch4, ch5, ch6, ch7];
          for (let c = 0; c < 7; c++) {
            if (baseIdx + c < 512) universe[baseIdx + c] = bytes[c];
          }
          out.dmxBytes = bytes;

          // Accurate visual simulation of the physical LPC018 LED lens output
          let simGate = 1.0;
          if (ch5 >= 1 && ch5 <= 9) {
            simGate = 0.0; // Hardware "Close LED" zone!
          } else if (ch5 >= 10) {
            const hz = 2.5 + ((ch5 - 10) / 245) * 18.0;
            simGate = (Math.sin(now * hz * Math.PI * 2) > 0.1) ? 1.0 : 0.06;
          }
          out.previewRgb = [
            Math.round(clamp01(r * (fCfg.rGain ?? 1)) * effDim * simGate * 255),
            Math.round(clamp01(g * (fCfg.gGain ?? 1)) * effDim * simGate * 255),
            Math.round(clamp01(b * (fCfg.bGain ?? 1)) * effDim * simGate * 255),
          ];
        }
      }
      return universe;
    }

    function step(audio, dt, now) {
      if (runtime.activeTab === 'cal') evalCalibration(dt, now);
      else evalShow(audio, dt, now);
      return packUniverse(now);
    }

    return {
      PATCH_PRESETS,
      SHOW_MODES,
      rig,
      runtime,
      universe,
      fixtureOut,
      formatMenuAddr,
      encodeLpc018StrobeByte,
      applyPatchPreset,
      detectAddressConflicts,
      step,
    };
  }

  return {
    PATCH_PRESETS,
    SHOW_MODES,
    createLpc018Engine,
    encodeLpc018StrobeByte,
    formatMenuAddr,
  };
});
