#!/bin/bash
# Build the Morrow WebView APK — a thin remote-web shell that points at the
# hosted Morrow website (https://morrow-messenger-g3vx.zai-ai.site/).
#
# Requirements (any machine):
#   - a Java runtime (java) for ecj/d8/apksigner, and javac OR an ecj.jar
#   - Android build-tools 34 (aapt2, zipalign) unpacked to $SDK/android-14
#   - Android platform 34 android.jar at $SDK/android-34/android.jar
#   The official zips:
#     https://dl.google.com/android/repository/build-tools_r34-linux.zip
#     https://dl.google.com/android/repository/platform-34-ext7_r03.zip
#
# Usage: MORROW_ANDROID_SDK=/path/to/sdk ./build.sh [output.apk]
set -euo pipefail
cd "$(dirname "$0")"

SDK="${MORROW_ANDROID_SDK:-/tmp/android-sdk}"
BT="$SDK/android-14"
PLATFORM="$SDK/android-34/android.jar"
OUT="${1:-build/morrow-webview.apk}"
BUILD="$PWD/build"
KEYSTORE="${MORROW_KEYSTORE:-$BUILD/debug.keystore}"
KS_ALIAS=androiddebugkey

command -v java >/dev/null || { echo "java not found"; exit 1; }
test -x "$BT/aapt2" || { echo "aapt2 missing in $BT"; exit 1; }
test -f "$PLATFORM" || { echo "android.jar missing at $PLATFORM"; exit 1; }
rm -rf "$BUILD"; mkdir -p "$BUILD/gen" "$BUILD/classes" "$BUILD/dex"

echo "[0/6] gather launcher icons from the Capacitor shell"
ICON_SRC="${MORROW_ICON_RES:-../android/app/src/main/res}"
for dir in "$ICON_SRC"/mipmap-*; do
  rm -rf "res/$(basename "$dir")"
  cp -r "$dir" res/
done
cp "$ICON_SRC/values/ic_launcher_background.xml" res/values/ 2>/dev/null || true

echo "[1/6] compile resources"
"$BT/aapt2" compile --dir res -o "$BUILD/res.zip"

echo "[2/6] link resources"
"$BT/aapt2" link -o "$BUILD/base.apk" -I "$PLATFORM" \
  --manifest AndroidManifest.xml --java "$BUILD/gen" \
  -R "$BUILD/res.zip" --auto-add-overlay

echo "[3/6] compile java"
find "$BUILD/gen" java -name "*.java" > "$BUILD/sources.txt"
if command -v javac >/dev/null; then
  javac -source 1.8 -target 1.8 -bootclasspath "$PLATFORM" -classpath "$PLATFORM" \
    -d "$BUILD/classes" @"$BUILD/sources.txt" 2>/dev/null || \
  javac -source 1.8 -target 1.8 -classpath "$PLATFORM" -d "$BUILD/classes" @"$BUILD/sources.txt"
else
  ECJ="${MORROW_ECJ:-$SDK/ecj.jar}"
  test -f "$ECJ" || { echo "ecj.jar missing at $ECJ (set MORROW_ECJ)"; exit 1; }
  java -jar "$ECJ" -source 8 -target 8 -bootclasspath "$PLATFORM" -classpath "$PLATFORM" \
    -nowarn -d "$BUILD/classes" @"$BUILD/sources.txt"
fi

echo "[4/6] dex"
(cd "$BUILD/classes" && find . -name "*.class") | sed "s|^|$BUILD/classes/|" > "$BUILD/classlist.txt"
java -cp "$BT/lib/d8.jar" com.android.tools.r8.D8 --release --lib "$PLATFORM" \
  --min-api 23 --output "$BUILD/dex" @"$BUILD/classlist.txt"

echo "[5/6] package and align"
(cd "$BUILD/dex" && zip -q -j "$BUILD/base.apk" classes.dex)
"$BT/zipalign" -f 4 "$BUILD/base.apk" "$BUILD/aligned.apk"

echo "[6/6] sign"
if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -keystore "$KEYSTORE" -storepass android -keypass android \
    -alias "$KS_ALIAS" -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=Morrow Debug,O=Little Homemade Studio,C=US"
fi
"$BT/apksigner" sign --ks "$KEYSTORE" --ks-key-alias "$KS_ALIAS" \
  --ks-pass pass:android --key-pass pass:android \
  --out "$OUT" "$BUILD/aligned.apk"
"$BT/apksigner" verify "$OUT"

echo "APK written to: $OUT"
