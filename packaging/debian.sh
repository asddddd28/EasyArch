#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
test "$(dpkg --print-architecture)" = amd64
version=$(sed -n 's/^version = "\([^"]*\)".*$/\1/p' src-tauri/Cargo.toml)
cargo build --release --locked --manifest-path src-tauri/Cargo.toml
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
install -Dm755 src-tauri/target/release/easyarch "$stage/usr/bin/easyarch"
strip "$stage/usr/bin/easyarch"
install -Dm644 src-tauri/icons/icon.png "$stage/usr/share/pixmaps/easyarch.png"
mkdir -p "$stage/usr/share/applications" "$stage/DEBIAN" dist
cat > "$stage/usr/share/applications/easyarch.desktop" <<'EOF'
[Desktop Entry]
Type=Application
Name=EasyArch
Comment=Electronic circuit architecture editor
Exec=easyarch
Icon=easyarch
Terminal=false
Categories=Development;Electronics;
EOF
mkdir -p "$stage/debian"
cat > "$stage/debian/control" <<'EOF'
Source: easyarch
Section: electronics
Priority: optional
Maintainer: EasyArch <42760057+asddddd28@users.noreply.github.com>

Package: easyarch
Architecture: amd64
Description: Electronic circuit architecture editor
EOF
deps=$(cd "$stage" && dpkg-shlibdeps -O usr/bin/easyarch)
rm -r "$stage/debian"
cat > "$stage/DEBIAN/control" <<EOF
Package: easyarch
Version: $version
Architecture: amd64
Section: electronics
Priority: optional
Maintainer: EasyArch <42760057+asddddd28@users.noreply.github.com>
Depends: ${deps#shlibs:Depends=}, zenity, xdg-utils, curl, pkexec | policykit-1
Homepage: https://github.com/asddddd28/EasyArch
Description: Electronic circuit architecture editor
 Draw hierarchical schematics, edit module symbols and Verilog constraints,
 and export structural netlists.
EOF
dpkg-deb --build --root-owner-group "$stage" "dist/easyarch_${version}_amd64.deb"
