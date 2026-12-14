#!/bin/zsh
# Builds build/Deskbox.app from the Swift file in app/, the page in web/ and
# the info scripts in scripts/.
# Needs only Apple's Command Line Tools (swiftc). No admin password.
set -e
cd "$(dirname "$0")"
APP=build/Deskbox.app
rm -rf "$APP.new"
mkdir -p "$APP.new/Contents/MacOS" "$APP.new/Contents/Resources"
swiftc -O app/main.swift app/settings.swift -o "$APP.new/Contents/MacOS/Deskbox" -framework AppKit -framework WebKit
cp app/Info.plist "$APP.new/Contents/Info.plist"
cp -R web "$APP.new/Contents/Resources/web"
cp -R scripts "$APP.new/Contents/Resources/scripts"
codesign --force --sign - "$APP.new" >/dev/null 2>&1 || true
rm -rf "$APP.old"
[ -d "$APP" ] && mv "$APP" "$APP.old"
mv "$APP.new" "$APP"
rm -rf "$APP.old"
echo "built $APP"
