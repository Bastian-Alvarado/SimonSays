#!/usr/bin/env bash
# Node for the Android app (android/), compiled from nodejs.org's source with the Android NDK, since
# nodejs.org has no Android build. Run by hand when the Node version changes, on Linux or in WSL
# (Ubuntu 24.04) on Windows, as root (it installs its build tools with apt):
#
#   sudo bash scripts/android-node-build.sh
#   wsl -d Ubuntu-24.04 -u root -- bash "/mnt/d/<this folder>/scripts/android-node-build.sh"
#
# Around an hour and a half with 16 threads; a second run only rebuilds what changed (ccache).
# Leaves libnode.so (+ libc++_shared.so when it needs it), its licence and SHA256SUMS in
# android/node-<version>/ (OUT=... for another folder). Then: keep them as the pre-release
# node-android-v<version> of this repo's origin, where scripts/android.mjs downloads them from,
# and put the version and the sums in scripts/android-node.json.
set -euo pipefail
VERSION=${VERSION:-24.22.1}
API=${API:-26}
JOBS=${JOBS:-$(nproc)}
NDK_ZIP=${NDK_ZIP:-android-ndk-r28c-linux.zip}
WORK=${WORK:-/root/nodebuild}
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT=${OUT:-$REPO/android/node-$VERSION}
say() { echo "[$(date -u +%H:%M:%S)] $*"; }

say "tools"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q > /dev/null
apt-get install -y -q build-essential python3 ccache curl xz-utils unzip > /dev/null
mkdir -p "$WORK" && cd "$WORK"

if [ ! -d ndk ]; then
  say "NDK ($NDK_ZIP)"
  curl -fsSLo ndk.zip "https://dl.google.com/android/repository/$NDK_ZIP"
  unzip -q ndk.zip && rm ndk.zip && mv android-ndk-* ndk
fi
NDK="$WORK/ndk"
grep Pkg.Revision "$NDK/source.properties"

say "source, checked against nodejs.org's own sums"
rm -rf "node-v$VERSION"
curl -fsSLO "https://nodejs.org/dist/v$VERSION/node-v$VERSION.tar.xz"
curl -fsSLO "https://nodejs.org/dist/v$VERSION/SHASUMS256.txt"
grep " node-v$VERSION.tar.xz\$" SHASUMS256.txt | sha256sum -c -
tar -xJf "node-v$VERSION.tar.xz"
cd "node-v$VERSION"

say "patches"
./android-configure patch || true
# V8's WebAssembly trap handler: Node's own patch no longer fits this header and is skipped without a
# word ("Tried to patch"), so the tools built for this machine do not link. Switched off here, and checked.
sed -i '/^#if V8_HOST_ARCH_X64 && V8_TARGET_ARCH_X64/,/^#endif/c\#define V8_TRAP_HANDLER_SUPPORTED false' deps/v8/src/trap-handler/trap-handler.h
[ "$(grep -c '#define V8_TRAP_HANDLER_SUPPORTED' deps/v8/src/trap-handler/trap-handler.h)" = 1 ] || { echo "the trap handler was not switched off"; exit 1; }
! grep -q '^#define V8_TRAP_HANDLER_VIA_SIMULATOR' deps/v8/src/trap-handler/trap-handler.h || { echo "the trap handler simulator is still on"; exit 1; }
# zlib (and V8's copy of it) asks the NDK's cpufeatures library, which nothing links in: getauxval, the Linux way.
for f in deps/zlib/cpu_features.c deps/v8/third_party/zlib/cpu_features.c; do
  sed -i '0,/#include <stdint.h>/s//#include <stdint.h>\n#if defined(ARMV8_OS_ANDROID)\n#undef ARMV8_OS_ANDROID\n#define ARMV8_OS_LINUX 1\n#endif/' "$f"
  grep -q '#define ARMV8_OS_LINUX 1' "$f" || { echo "$f was not patched"; exit 1; }
done
# The Android compiler through ccache, so a second try only builds what changed.
sed -i "s#os.environ\['CC'\] = toolchain_path#os.environ['CC'] = 'ccache ' + toolchain_path#; s#os.environ\['CXX'\] = toolchain_path#os.environ['CXX'] = 'ccache ' + toolchain_path#" android_configure.py
grep -c "'ccache ' + toolchain_path" android_configure.py | grep -qx 2 || { echo "android_configure.py was not patched for ccache"; exit 1; }

say "configure"
# The tools the build runs here (torque, mksnapshot) with this machine's own compiler: left unnamed,
# gyp takes the Android one for them too, and they do not build.
export CC_host="ccache gcc" CXX_host="ccache g++" AR_host=ar LINK_host=g++
export CCACHE_DIR=${CCACHE_DIR:-/root/.ccache} CCACHE_MAXSIZE=10G
./android-configure "$NDK" "$API" arm64

say "build (-j$JOBS)"
make -j"$JOBS"

say "package"
TC="$NDK/toolchains/llvm/prebuilt/linux-x86_64"
rm -rf "$OUT" && mkdir -p "$OUT"
cp out/Release/node "$OUT/libnode.so"
"$TC/bin/llvm-strip" "$OUT/libnode.so"
"$TC/bin/llvm-readelf" -d "$OUT/libnode.so" | grep NEEDED | tee "$OUT/needed.txt"
# The C++ library, when the binary asks for it: Android has none of its own to lend.
if grep -q 'libc++_shared.so' "$OUT/needed.txt"; then cp "$TC/sysroot/usr/lib/aarch64-linux-android/libc++_shared.so" "$OUT/"; fi
cp LICENSE "$OUT/NODE-LICENSE"
{ grep Pkg.Revision "$NDK/source.properties"; echo "api=$API"; } > "$OUT/ndk.txt"
cd "$OUT" && sha256sum libnode.so $(ls libc++_shared.so 2>/dev/null) | tee SHA256SUMS
ls -la "$OUT"
say "DONE: keep these as the pre-release node-android-v$VERSION (never the latest release), and their sums in scripts/android-node.json"
