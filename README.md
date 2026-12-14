# Deskbox

A small Mac app that draws text widgets and text games on the desktop.

It shows three columns of plain text panels (CPU, memory, weather, clocks
and so on), and a fourth column of info panels (today, downloads, processes, calendar,
switches, benchmarks). Each panel hides a menu of small games made of text.
Under the panels are a big clock and a little house of stick figures who
live their own lives, and whom you can pick up, give rides to and tip over.

This is an early version. See "What is not done yet" below.

## Build and run

You need Apple's Command Line Tools (for `swiftc`). No admin password is
needed and nothing is installed outside this folder.

```
python3 sync_web.py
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
browser and tries the games, the decorations and the column: about two
thousand checks. It needs no browser and does not start the app.

## What is not done yet

- The games and decorations are still edited in another folder and copied
  in, with their checks, by `sync_web.py`.

## Licence

MIT. See `LICENSE`.
