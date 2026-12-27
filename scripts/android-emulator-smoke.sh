#!/usr/bin/env bash
set -euo pipefail

mkdir -p screenshots
installed=false
for attempt in 1 2 3; do
  if install_output="$(adb install -r artifacts/app-debug.apk 2>&1)"; then
    printf '%s\n' "$install_output"
    installed=true
    break
  fi
  printf '%s\n' "$install_output"
  if ! printf '%s\n' "$install_output" | grep -Eqi 'Broken pipe|Failure calling service package'; then
    echo "APK installation failed for a non-transient reason; not retrying."
    exit 1
  fi
  if [ "$attempt" -lt 3 ]; then
    echo "Android package service was unavailable; retrying installation after 20 seconds (attempt $attempt/3)."
    sleep 20
  fi
done
if [ "$installed" != true ]; then
  echo "APK installation failed after three transient-service retries."
  exit 1
fi

adb shell wm density 160
adb shell wm size 360x800
adb shell am force-stop studio.littlehomemade.morrow
adb shell am start -n studio.littlehomemade.morrow/.MainActivity
sleep 18
adb shell pidof studio.littlehomemade.morrow
for dimension in 360x800 320x720 390x844; do
  adb shell wm size "$dimension"
  sleep 3
  adb exec-out screencap -p > "screenshots/${dimension}.png"
  adb shell pidof studio.littlehomemade.morrow
done
adb shell uiautomator dump /sdcard/morrow-window.xml
adb pull /sdcard/morrow-window.xml screenshots/window.xml

python3 - <<'PY'
from pathlib import Path
from PIL import Image
import xml.etree.ElementTree as ET

expected = {"360x800": (360, 800), "320x720": (320, 720), "390x844": (390, 844)}
for name, dimensions in expected.items():
    path = Path("screenshots") / f"{name}.png"
    image = Image.open(path).convert("RGB")
    assert image.size == dimensions, f"{name}: got {image.size}, expected {dimensions}"
    colors = len(image.getcolors(maxcolors=1_000_000) or [])
    assert colors > 100, f"{name}: screenshot appears blank ({colors} colors)"
    print(f"PASS {name}: {image.width}x{image.height}, {colors} distinct colors")
tree = ET.parse("screenshots/window.xml")
labels = " ".join(node.attrib.get("text", "") for node in tree.iter())
print("Visible Android accessibility labels:", labels[:700])
PY
