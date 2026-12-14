#!/bin/zsh
# Checks the games, the decorations and the column without needing to see
# the screen, a browser, or the app. It runs the info script once, then
# feeds what it printed to test_arcade.js, which loads the code in ../web.
HERE=${0:A:h}
TMP=$(mktemp -d)
/bin/zsh $HERE/../scripts/panels.sh > $TMP/panels.out
node --experimental-vm-modules --no-warnings $HERE/test_arcade.js $TMP/panels.out
