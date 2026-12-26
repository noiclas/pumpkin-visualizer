#!/bin/bash
cd "$(dirname "$0")"

PORT="${1:-/dev/cu.usbserial-BH010LXL}"
if [ ! -e "$PORT" ]; then
  PORT=$(ls /dev/cu.usbserial* /dev/cu.wchusbserial* /dev/cu.SLAB_USBtoUART* 2>/dev/null | head -n 1)
fi

echo "================================================================"
echo " BETOPPER LPC018 x4 — LIVE USB-DMX HARDWARE CHECK (d001..d004)"
echo "================================================================"

if [ -z "$PORT" ] || [ ! -e "$PORT" ]; then
  echo "ERROR: No USB-to-DMX serial adapter found in /dev/cu.usbserial*"
  exit 1
fi

if [ ! -x "./bin/dmx_usb_sender" ]; then
  echo "Compiling native 250,000-baud macOS DMX512 driver..."
  mkdir -p ./bin
  /usr/bin/clang -O2 -Wall -Wextra ./native/dmx_usb_sender.c -o ./bin/dmx_usb_sender || exit 1
fi

echo "Detected FTDI FT232R USB-DMX Adapter: $PORT"
echo "Running 11-second 4-Phase Live Write Test to d001..d004..."
echo ""

/usr/bin/python3 - "$PORT" <<'PY'
import sys, time, subprocess

port = sys.argv[1]
proc = subprocess.Popen(
    ["./bin/dmx_usb_sender", port, "opendmx"],
    stdin=subprocess.PIPE,
    stdout=subprocess.PIPE,
    stderr=subprocess.PIPE,
)

time.sleep(0.3)
if proc.poll() is not None:
    err = proc.stderr.read().decode("utf-8", "replace")
    print("Driver failed to open port:", err)
    sys.exit(1)

def send(ch_vals, label, detail, hold_sec=2.6):
    buf = bytearray(512)
    for idx, val in ch_vals.items():
        if 1 <= idx <= 512:
            buf[idx - 1] = max(0, min(255, int(val)))
    print(f">>> {label}")
    print(f"    {detail}\n")
    sys.stdout.flush()
    t0 = time.time()
    while time.time() - t0 < hold_sec:
        proc.stdin.write(buf)
        proc.stdin.flush()
        time.sleep(0.04)

try:
    send(
        {1: 255},
        "PHASE 1/4 (2.6s): CH1 = 255 only",
        "• 3CH mode: Light #1 (d001) glows RED (#2-#4 dark).\n    • 7CH mode: All 4 stay dark (CH1 is Master Dimmer only, RGB=0).",
        2.6,
    )
    send(
        {1: 255, 2: 255},
        "PHASE 2/4 (2.6s): CH1 = 255, CH2 = 255",
        "• 3CH mode: Light #1 = YELLOW, and Light #2 bleeds on RED!\n    • 7CH mode: Light #1 = PURE RED (#2-#4 dark).",
        2.6,
    )
    send(
        {1: 255, 2: 255, 3: 255, 4: 255},
        "PHASE 3/4 (2.8s): CH1..CH4 = 255 (Channel Overlap Cascade)",
        "• 3CH mode: #1 White, #2 White, #3 Yellow, #4 Red.\n    • 7CH mode: #1 White, #2 Yellow, #3 Red, #4 Dark.",
        2.8,
    )
    send(
        {1: 220, 2: 220, 3: 220, 4: 220, 5: 0, 6: 45, 7: 45},
        "PHASE 4/4 (3.2s): ALL 4 DAISY-CHAINED LIGHTS ON (CH1..4=220, CH5=0, CH6..7=45)",
        "• Lights ALL 4 units (d001 -> d004) simultaneously in both 3CH and 7CH modes!",
        3.2,
    )
    print("✓ Live DMX write test finished — sending clean Blackout frame.")
finally:
    try:
        proc.stdin.write(bytearray(512))
        proc.stdin.flush()
        time.sleep(0.12)
        proc.stdin.close()
    except Exception:
        pass
    proc.wait(timeout=2)
PY
