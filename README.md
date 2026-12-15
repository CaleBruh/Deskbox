# Deskbox

A small Mac app that draws text widgets and text games on the desktop.

It shows three columns of plain text panels (CPU, memory, weather, clocks
and so on), and a fourth column of info panels (today, downloads, processes, calendar,
switches, benchmarks). Each panel hides a menu of small games made of text.
Under the panels are a big clock and a little house of stick figures who
live their own lives, and whom you can pick up, give rides to and tip over.

There are 55 games in five menus, plus six short tests. [GUIDE.md](GUIDE.md)
walks through every feature: each panel, each game and its keys, the
crew, the Settings window, safety, and where things are kept.

The widgets were first made for GeekTool and Übersicht. Deskbox was written
so that they need neither.

## Build and run

You need Apple's Command Line Tools (for `swiftc`). No admin password is
needed and nothing is installed outside this folder.

```
./build.sh
open build/Deskbox.app
```

The app has no Dock icon. It puts a small grid icon in the menu bar, with
Reload and Quit.

To try it without showing anything on the desktop:

```
./build/Deskbox.app/Contents/MacOS/Deskbox --selftest
```

It loads the page unseen, tries the main things, writes
`~/Library/Application Support/Deskbox/selftest-report.json`, and quits.

## Where the widgets go

Click the Deskbox icon in the menu bar and choose **Settings...**. The
window shows six small pictures of the screen; click one to use it:

- **Classic**: the usual arrangement
- **Mirrored**: the same, left for right
- **Column on the left**: the games column at the left edge
- **Column between**: the games column between the panels
- **Spread out**: everything spread over the whole width
- **My own**: your own arrangement

**Rearrange Widgets...** puts a dashed box over every widget on the
desktop: drag them wherever you like (the arrow keys nudge the last one you
touched; hold Shift for bigger steps), then press Esc. What you make is
kept as My own. If a ready-made setup was in use, My own starts as a copy
of it; the ready-made setups themselves never change.

## Settings of your own

- Weather: put the name of your place, one line such as `Paris` or
  `Lyon,France`, in `~/Library/Application Support/Deskbox/weather-place.txt`.
  With no such file the weather service picks a place from your internet
  address.
- Clocks and markets: edit the lists at the top of `scripts/clocks.sh` and
  `scripts/stocks.sh`.

## How it works

- `app/main.swift` is the whole app. It opens one see-through window over
  the desktop, just below ordinary windows, and shows the page in `web/`.
- The page cannot touch the Mac by itself. The app gives it one thing it
  may ask for: to run a shell command and be told what it printed
  (`web/host.js`). The page only ever loads its own files from inside the
  app, never anything from the internet.
- To keep that door safe: only the app's own page may use it, the window
  refuses to show any other page, files and links dropped on it are
  ignored, and the page's own rules (in `web/index.html`) forbid web
  requests and code from anywhere else.
- `web/layout.js` knows the ready-made setups and moves the widgets;
  `app/settings.swift` is the Settings window.
- Clicks only reach the page where it has drawn something. Everywhere else
  they go through to the desktop underneath.
- Saves are kept in `~/Library/Application Support/Deskbox/saves`.
- `web/column.js` says what the games column should look like, without
  touching the page; `web/draw.js` makes the page match. That split is what
  lets the column be checked without a browser.
- `web/textpanels.js` lists the plain text panels. Each runs a script from
  `scripts/` every so often and shows what it printed.

## Checks

```
zsh tests/run.sh
```

This needs `node`. It loads the code in `web/` into a stand-in for the
browser and tries the games, the decorations, the column and the
layouts: a few thousand checks. Each newer game has its own file of
checks in `tests/games/`; `MAKING_A_GAME.md` says how to add one. It needs no browser and does not start the app.

## Licence

MIT. See `LICENSE`.
