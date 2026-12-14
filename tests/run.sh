#!/bin/zsh
# Checks the games, the decorations and the column without needing to see
# the screen, a browser, or the app.
#   1. test_arcade.js: everything built up to Bat and Bricks. It is fed what
#      the info script prints.
#   2. game.js: one small file of checks for each later game (tests/games/),
#      and every-game.js: the same plain checks on each of those games.
#   3. test_layout.js: moving the widgets and the five layouts.
HERE=${0:A:h}
TMP=$(mktemp -d)
/bin/zsh $HERE/../scripts/panels.sh > $TMP/panels.out
node --experimental-vm-modules --no-warnings $HERE/test_arcade.js $TMP/panels.out
first=$?
games=($HERE/games/*.js(N))
if (( $#games )); then
  QUIET=1 node --experimental-vm-modules --no-warnings $HERE/game.js
  second=$?
  QUIET=1 node --experimental-vm-modules --no-warnings $HERE/every-game.js || second=1
else
  second=0
fi
node --experimental-vm-modules --no-warnings $HERE/test_layout.js
third=$?
(( first == 0 && second == 0 && third == 0 ))
