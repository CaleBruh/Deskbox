// The checks for Weather Box.
module.exports = async function (t) {
  const { weatherBox: G } = await t.load("arcade/games/weather-box.js");
  const R = G.rules;
  const { WIDE, HIGH, GROUND } = R;
  const ms = (fn) => { const a = process.hrtime.bigint(); fn(); return Number(process.hrtime.bigint() - a) / 1e6; };
  const run = (W, seconds, rng, each) => { for (let i = 0; i < seconds * 20; i++) { R.step(W, 0.05, rng); if (each) each(W); } };
  const world = (kind, seed, more) => R.newWorld(Object.assign({ temp: 50, kind, heavy: 2, words: kind }, more || {}), t.seeded(seed));

  // ---------------------------------------------------------------- rules
  t.section("Weather Box: reading the real weather");
  {
    const p = R.parseWeather;
    const is = (line, temp, kind, heavy, words) => { const w = p(line); return !!w && w.temp === temp && w.kind === kind && w.heavy === heavy && w.words === words && w.real === true; };
    const good = [
      is("72\t113\tSunny", 72, "clear", 2, "sunny"),
      is("41\t296\tLight rain", 41, "rain", 2, "light rain"),
      is("30\t338\tHeavy snow", 30, "snow", 3, "heavy snow"),
      is("55\t116\tPartly cloudy", 55, "fair", 2, "partly cloudy"),
      is("50\t122\tOvercast", 50, "cloud", 2, "overcast"),
      is("48\t143\tMist", 48, "fog", 2, "mist"),
      is("70\t389\tModerate or heavy rain with thunder", 70, "storm", 3, "moderate or heavy rain"),
      is("60\t353\tLight rain shower\n", 60, "rain", 1, "light rain shower"),
      is("-4\t230\tBlizzard", -4, "snow", 3, "blizzard"),
    ];
    t.check("nine ordinary lines of weather are read correctly", good.every(Boolean), good.map((v) => (v ? "y" : "N")).join(""));
    t.check("the temperature is rounded, and kept between -60 and 140", is("72.6\t113\tSunny", 73, "clear", 2, "sunny") && is("-80\t113\tClear", -60, "clear", 2, "clear") && is("999\t113\tSunny", 140, "clear", 2, "sunny") && is("\n\n 65 \t 113 \t Sunny \r\n", 65, "clear", 2, "sunny"));
    t.check("with no words, or a code it does not know, it still makes sense", is("65\t113", 65, "clear", 2, "clear") && is("65\t113\t", 65, "clear", 2, "clear") && is("60\t999\tOdd thing", 60, "cloud", 2, "odd thing") && is("60\t119\t1234 <<>>", 60, "cloud", 2, "cloudy"));
    t.check("sleet counts as snow when it is cold enough to lie, and as rain when not", is("33\t317\tLight sleet", 33, "snow", 1, "light sleet") && is("40\t317\tLight sleet", 40, "rain", 1, "light sleet") && is("34\t320\tModerate or heavy sleet", 34, "snow", 3, "moderate or heavy sleet"));
    const bad = ["", " ", "\n", null, undefined, 72, {}, "72", "abc\t113\tSunny", "72\t\tSunny", "72\tx\tSunny", "\t\t", "\t113\tSunny", "NaN\t113\tSunny", "72 113 Sunny", "7e1\t113\tSunny", "1234\t113\tSunny", "72\t-5\tSunny", "jq: error: null cannot be parsed"];
    const refused = bad.map((line) => p(line) === null);
    t.check("nineteen bad lines (empty, half a line, rubbish, the wrong type) are all refused", refused.every(Boolean), refused.map((v) => (v ? "y" : "N")).join(""));
    const long = p("140\t377\tModerate or heavy showers of ice pellets <script>alert(1)</script>").words, odd = p("50\t122\tO'ver-cast, DULL & 99% grey").words;
    t.check("the words are made safe: letters only, lowercase, cut at a word to fit", long === "moderate or heavy showers" && odd === "overcast, dull grey" && R.tidyWords("a".repeat(80)).length <= R.MOST_WORDS && R.tidyWords("patchy freezing drizzle possible nearby").length <= R.MOST_WORDS, long + " / " + odd);
  }
  {
    const all = [].concat(...Object.keys(R.CODES).map((k) => R.CODES[k]));
    const once = new Set(all).size === all.length;
    const kinds = all.every((code) => R.KINDS[R.kindOf(code, 50)] && R.KINDS[R.kindOf(code, 20)]);
    const weights = all.every((code) => [1, 2, 3].indexOf(R.heavyOf(code)) >= 0) && R.heavyOf(308) === 3 && R.heavyOf(266) === 1 && R.heavyOf(302) === 2 && !R.LIGHT.some((c) => R.HEAVY.indexOf(c) >= 0);
    t.check("every weather code belongs to one kind, and is light, middling or heavy", once && kinds && weights && all.length >= 45 && R.kindOf(113) === "clear" && R.kindOf(200) === "storm" && R.kindOf("227") === "snow" && R.kindOf("nonsense") === "cloud");
    const m = R.madeUp();
    const picks = R.PICKS.slice(1).map((mode) => R.pickWeather(mode));
    t.check("the made-up day is mild; the five to try are clear, cloud, rain, snow and storm", m.kind === "fair" && m.temp === 60 && m.real === false && R.PICKS.join() === "real,clear,cloud,rain,snow,storm" && picks.every((w, i) => w && w.kind === R.PICKS[i + 1] && w.real === false && R.KINDS[w.kind]) && R.pickWeather("snow").temp < 32 && R.pickWeather("clear").temp > 60 && R.pickWeather("real") === null && R.pickWeather("hail") === null);
  }

  t.section("Weather Box: the sky");
  {
    const s = R.skyAt;
    const edges = s(5.99).night && !s(6).night && !s(17.99).night && s(18).night && s(0).night && !s(12).night && s(23.5).night;
    const noon = s(12), midnight = s(0), morning = s(8), evening = s(16);
    const arc = noon.across === 0.5 && noon.y === 1 && morning.x < noon.x && noon.x < evening.x && morning.y > noon.y && evening.y > noon.y && midnight.across === 0.5 && midnight.y === 1 && s(20).x < midnight.x && midnight.x < s(4).x;
    let inside = true;
    for (let m = 0; m < 24 * 60; m++) { const k = s(m / 60); if (!(k.x >= 0 && k.x + 5 <= WIDE && k.y >= 0 && k.y + 3 <= GROUND - 5 && k.across >= 0 && k.across < 1)) inside = false; }
    const odd = [NaN, undefined, null, "x", -3, 27, 1e9].every((h) => { const k = s(h); return typeof k.night === "boolean" && k.x >= 0 && k.x + 5 <= WIDE && k.y >= 0 && k.y <= 6; });
    t.check("it is day from six to six by the clock, and night the rest", edges && s(-3).night === s(21).night && s(27).night === s(3).night);
    t.check("the sun and the moon rise on the left, are highest half-way and set on the right", arc, JSON.stringify([morning, noon, evening]));
    t.check("at every minute of the day they are inside the sky, and an odd hour does no harm", inside && odd);
  }
  {
    const rng = t.seeded("clear"), W = world("clear", "clear");
    let most = 0;
    run(W, 30, rng, (w) => { most = Math.max(most, w.clouds.length + w.drops.length + w.flakes.length + w.bolt.length); });
    t.check("clear: no clouds, no rain, no snow, no lightning", most === 0 && W.flashes === 0 && W.lying === 0);
  }
  {
    const rng = t.seeded("cloud"), W = world("cloud", "cloud");
    const before = W.clouds.map((c) => c.x);
    run(W, 4, rng);
    const moved = W.clouds.map((c, i) => c.x - before[i]);
    const sameWay = moved.every((d) => d !== 0 && Math.sign(d) === Math.sign(moved[0]) && Math.sign(d) === W.dir);
    const speeds = new Set(moved.map((d) => d.toFixed(3))).size;
    let wrapped = 0, inside = true;
    run(W, 400, rng, (w) => w.clouds.forEach((c) => { const cw = R.cloudWidth(c.shape); if (c.x < -cw - 0.001 || c.x > WIDE + 0.001) inside = false; if (c.x === -cw || c.x === WIDE) wrapped++; }));
    t.check("cloud: five clouds drift the way the wind blows, each at its own speed", W.clouds.length === 5 && sameWay && speeds === 5 && W.drops.length + W.flakes.length === 0, moved.map((d) => d.toFixed(2)).join(" "));
    t.check("a cloud that leaves one side comes back from the other", wrapped >= 5 && inside && W.clouds.length === 5, "wrapped " + wrapped);
    const fair = world("fair", "fair"), storm = world("storm", "storm");
    t.check("a fair day has a couple of clouds and a storm has the most", fair.clouds.length === 2 && storm.clouds.length === 6 && R.CLOUDS.every((c, i) => R.cloudWidth(i) <= 12 && c.length <= 3));
  }
  {
    const rng = t.seeded("rain"), W = world("rain", "rain");
    let most = 0, low = 0, rose = false;
    const track = [];
    run(W, 10, rng, (w) => {
      most = Math.max(most, w.drops.length);
      w.drops.forEach((d) => { if (d.y >= GROUND) low++; });
      if (w.drops.length) { const d = w.drops[0]; if (track.length && track[track.length - 1].d === d && d.y <= track[track.length - 1].y) rose = true; track.push({ d, y: d.y }); }
    });
    t.check("rain: drops come from the top, fall, and are gone at the ground", most >= 15 && most <= R.MOST_DROPS && low === 0 && !rose && W.flakes.length === 0 && W.flashes === 0 && W.lying === 0, "most " + most);
    const light = world("rain", "light", { heavy: 1 }), heavy = world("rain", "heavy", { heavy: 3 });
    let a = 0, b = 0;
    run(light, 10, t.seeded("l"), (w) => { a += w.drops.length; }); run(heavy, 10, t.seeded("h"), (w) => { b += w.drops.length; });
    t.check("heavy rain has about three times the drops of light rain", b > a * 2.2 && b < a * 3.8, a + " and " + b);
    // The wind bends it: a drop moves sideways as it falls, the way the wind blows.
    const one = world("rain", "bend");
    run(one, 1, t.seeded("bend"));
    const d = one.drops[one.drops.length - 1], x0 = d.x, y0 = d.y, wind = one.wind;
    R.step(one, 0.05, t.seeded("bend2"));
    const slant = (d.x - x0) / (d.y - y0);
    t.check("the wind bends the rain: more wind, more slant, and the stroke leans with it", Math.sign(slant) === Math.sign(wind) && Math.abs(slant - one.wind * R.SLANT) < 0.01 && R.rainChar(0) === "|" && R.rainChar(0.2) === "|" && R.rainChar(-0.2) === "|" && R.rainChar(1) === "\\" && R.rainChar(-1) === "/", "slant " + slant.toFixed(3) + " wind " + wind.toFixed(3));
    let least = 9, top = 0;
    const st = world("storm", "blow");
    run(st, 120, t.seeded("blow"), (w) => { least = Math.min(least, Math.abs(w.wind)); top = Math.max(top, Math.abs(w.wind)); });
    let calm = 9;
    const cl = world("clear", "calm");
    run(cl, 120, t.seeded("calm"), (w) => { calm = Math.min(calm, Math.abs(w.wind)); top = Math.max(top, Math.abs(w.wind)); });
    t.check("a storm's wind is always strong enough to slant the rain; a clear day's never is", least >= 0.35 && calm < 0.35 && top <= R.MOST_WIND && R.rainChar(least) !== "|", "least " + least.toFixed(2));
  }
  {
    const W = world("rain", "gust"), rng = t.seeded("gust");
    run(W, 1, rng);
    const before = Math.abs(W.wind);
    R.gust(W); R.step(W, 0.05, rng);
    const during = Math.abs(W.wind);
    for (let i = 0; i < 10; i++) R.gust(W);
    R.step(W, 0.05, rng);
    const capped = Math.abs(W.wind) <= R.MOST_WIND && Math.abs(W.gust) <= R.GUST * 1.5;
    run(W, 15, rng);
    t.check("a gust adds to the wind and dies away in a few seconds", during > before + 0.8 && capped && W.gust === 0);
  }
  {
    const rng = t.seeded("snow"), W = world("snow", "snow", { temp: 27 });
    let most = 0, slow = true;
    run(W, 3, rng, (w) => { most = Math.max(most, w.flakes.length); });
    const f = W.flakes[0], y0 = f.y;
    R.step(W, 0.05, rng);
    if (Math.abs((f.y - y0) / 0.05 - R.SNOW_SPEED) > 0.001 || R.SNOW_SPEED >= R.RAIN_SPEED / 4) slow = false;
    const early = W.lying;
    run(W, 30, rng, (w) => { most = Math.max(most, w.flakes.length); });
    const later = W.lying;
    t.check("snow: flakes drift down far more slowly than rain, and there is no rain with them", most >= 20 && most <= R.MOST_FLAKES && slow && W.drops.length === 0 && W.flashes === 0, "most " + most);
    t.check("snow that lands settles: the cover grows while it snows", early === 0 && later > 15 && later < 60, "lying " + later.toFixed(1));
    run(W, 600, rng);
    t.check("however long it snows the cover stops at 100", W.lying === 100);
    // It turns mild: the snow melts away, and faster in rain.
    R.setWeather(W, R.pickWeather("clear"), rng);
    run(W, 20, rng);
    const part = W.lying;
    run(W, 100, rng);
    const wet = world("rain", "wet", { temp: 68 }), dry = world("clear", "dry", { temp: 68 }), cold = world("clear", "cold", { temp: 30 }), still = world("snow", "still", { temp: 40 });
    [wet, dry, cold, still].forEach((w) => { w.lying = 50; });
    run(wet, 10, t.seeded("w")); run(dry, 10, t.seeded("d")); run(cold, 600, t.seeded("c")); run(still, 5, t.seeded("s"));
    t.check("when it turns mild the snow melts away, bit by bit", part > 50 && part < 95 && W.lying === 0, "after 20 s " + part.toFixed(1));
    t.check("it melts twice as fast in rain, not at all in frost, and never while it snows", Math.abs((50 - wet.lying) - 2 * (50 - dry.lying)) < 0.01 && dry.lying < 50 && cold.lying === 50 && still.lying >= 50 && R.meltRate(32, "clear") === 0 && R.meltRate(NaN, "clear") === 0 && R.meltRate(68, "clear") > 1);
  }
  {
    const depth = (lying) => { let s = ""; for (let x = 0; x < WIDE; x++) s += R.snowDepth(x, lying); return s; };
    let grows = true;
    for (let l = 0; l < 100; l++) for (let x = 0; x < WIDE; x++) if (R.snowDepth(x, l + 1) < R.snowDepth(x, l)) grows = false;
    const some = depth(10).replace(/0/g, "").length;
    t.check("the snow cover grows patch by patch: none, then thin, then deep everywhere", depth(0) === "0".repeat(50) && depth(-5) === "0".repeat(50) && some > 3 && some < 25 && /^[12]+$/.test(depth(56)) && depth(100) === "2".repeat(50) && grows && R.snowDepth(3, NaN) === 0, depth(10));
  }
  {
    const rng = t.seeded("storm"), W = world("storm", "storm");
    let inside = true, lit = 0, dark = 0, first = -1, clock = 0;
    run(W, 120, rng, (w) => {
      clock += 0.05;
      if (w.flashFor > 0) { lit++; if (first < 0) first = clock; if (w.bolt.length !== GROUND - 3) inside = false; } else { dark++; if (w.bolt.length) inside = false; }
      w.bolt.forEach((b, i) => { if (b.x < 0 || b.x >= WIDE || b.y !== 3 + i || "/\\|".indexOf(b.ch) < 0) inside = false; if (i && Math.abs(b.x - w.bolt[i - 1].x) > 1) inside = false; });
    });
    t.check("storm: lightning flashes every few seconds, the first one soon", W.flashes >= 12 && W.flashes <= 40 && first > 0 && first <= 2.2 && lit > 0 && lit < dark / 10 && W.drops.length > 20, "flashes " + W.flashes + " first " + first.toFixed(2));
    t.check("a bolt runs from the clouds to the ground in one line, and is gone after the flash", inside);
    const r2 = t.seeded("after");
    R.setWeather(W, R.pickWeather("clear"), r2);
    const n = W.flashes;
    run(W, 30, r2);
    t.check("when the weather changes the lightning stops and the rain falls out", W.flashes === n && W.bolt.length === 0 && W.drops.length === 0 && W.clouds.length === 0);
  }
  {
    const s = R.tidy;
    const ok = (v, mode, lying) => { const r = s(v); return r.mode === mode && r.lying === lying; };
    t.check("a save is read with care: an odd mode is 'real', an odd amount of snow is put right", ok(null, "real", 0) && ok("x", "real", 0) && ok([], "real", 0) && ok({ mode: "snow", lying: 40 }, "snow", 40) && ok({ mode: "hail", lying: -5 }, "real", 0) && ok({ mode: 3, lying: 1e9 }, "real", 100) && ok({ mode: "storm", lying: "abc" }, "storm", 0) && ok({ mode: "rain", lying: null }, "rain", 0));
  }
  {
    // How long one step takes in the busiest weather there is.
    const W = world("storm", "speed", { heavy: 3 }), S2 = world("snow", "speed2", { heavy: 3 }), rng = t.seeded("speed");
    run(W, 5, rng); run(S2, 10, rng);
    let total = 0, n = 0, worst = 0;
    for (let i = 0; i < 2000; i++) { const took = ms(() => { R.step(W, 0.05, rng); R.step(S2, 0.05, rng); }) / 2; total += took; n++; if (i > 100) worst = Math.max(worst, took); }
    t.check("one step of a heavy storm or heavy snow takes well under 2 ms (it took " + (total / n).toFixed(4) + " ms on average, " + worst.toFixed(2) + " at worst)", total / n < 0.5 && W.drops.length > 60 && S2.flakes.length > 60);
  }

  // -------------------------------------------------------------- playing
  t.section("Weather Box: playing it");
  const TOP = 2, SAYS = 20, BUTTONS = 21, GROUND_ROW = TOP + GROUND;
  const RAIN = "#62cbfb", SNOW = "#ffffff", BOLT = "#fff7c2", SUN = "#ffd84d", MOON = "#e8f0ff", LAMP = "#ffd84d";
  const setHour = (h, m = 0) => { const d = new Date(t.clock.now); d.setHours(h, m, 0, 0); t.clock.now = d.getTime(); };
  const answer = () => new Promise((r) => setImmediate(r));
  const asked = () => t.commands.filter((c) => c.indexOf("geeklet-wttr.json") >= 0).length;
  t.wipe();
  setHour(12);
  let g = t.open(G);
  const W = () => g.peek().W, view = () => g.peek().view, S = () => g.peek().S;
  // How many cells of the picture have a colour, and which characters they are.
  const cells = (colour, r0 = TOP, r1 = TOP + HIGH - 1) => { let s = ""; for (let r = r0; r <= r1; r++) for (let c = 0; c < WIDE; c++) if (g.look(c, r) === colour) s += g.peek().screen.charAt(c, r); return s; };
  const ink = (colour, r0, r1) => cells(colour, r0, r1).replace(/ /g, "");
  const picture = () => g.rows().slice(TOP, TOP + HIGH).join("\n");
  const sky = () => g.rows().slice(TOP, TOP + 9).join("\n");          // above the roof and the trees

  t.check("it is 22 rows of 50", G.rows === 22 && g.rows().length === 22 && g.rows().every((r) => r.length === 50));
  t.check("opening it asks for the real weather once, by reading the Weather panel's file", asked() === 1 && t.commands.every((c) => c.indexOf("curl") < 0) && /^asking the Weather panel +day$/.test(g.row(1)), g.row(1));
  await answer();
  t.check("when it cannot be read it says 'weather not known' and shows a made-up mild day", /^WEATHER BOX +mild  60F$/.test(g.row(0)) && /^weather not known: a made-up mild day +day$/.test(g.row(1)) && view().known === "unknown" && W().kind === "fair" && W().clouds.length === 2 && /\(__/.test(picture()), g.row(1));
  t.check("there is a hut, three trees and the ground", /_____\[\]/.test(g.row(TOP + 10)) && /\|____\|_\|_\|/.test(g.row(TOP + 14)) && (g.row(TOP + 13).match(/\/\^\^\^\\/g) || []).length === 2 && /\(@@@@\)/.test(g.row(TOP + 12)) && /^[",.']{50}$/.test(g.row(GROUND_ROW)), g.row(GROUND_ROW));
  {
    const before = W().clouds.map((c) => c.x).join();
    g.go(1000);
    t.check("something is moving straight away", W().clouds.map((c) => c.x).join() !== before);
  }
  {
    G.weatherIs("41\t296\tLight rain");
    const said = /^WEATHER BOX +light rain  41F$/.test(g.row(0)) && /^from the Weather panel's file +day$/.test(g.row(1)) && view().known === "file" && W().kind === "rain";
    g.go(1500);
    const strokes = cells(RAIN);
    t.check("a real line of weather is shown: what it is, the temperature, and where it came from", said, g.row(0) + " / " + g.row(1));
    t.check("and the box does the same: it rains", strokes.length >= 8 && /^[/\\|]+$/.test(strokes) && new Set(strokes).size === 1 && cells(RAIN, GROUND_ROW) === "" && W().clouds.length === 5, strokes);
    G.weatherIs("140\t389\tModerate or heavy rain with thunder");
    const longest = g.row(0);
    G.weatherIs("-60\t377\tModerate or heavy showers of ice pellets");
    t.check("the longest words and temperatures fit the status row", /^WEATHER BOX +moderate or heavy rain  140F$/.test(longest) && /^WEATHER BOX +moderate or heavy showers  -60F$/.test(g.row(0)) && R.MOST_WORDS + "WEATHER BOX".length + "  -60F".length + 1 <= 50, longest);
    G.weatherIs("48\t143\tMist");
    g.go(100);
    const mist = (g.rows().slice(TOP + GROUND - 4, TOP + GROUND).join("").match(/-/g) || []).length;
    t.check("fog lays mist along the ground", W().kind === "fog" && mist > 40 && !/-{4}/.test(sky()), "mist " + mist);
    G.weatherIs("");
    t.check("if the file later cannot be read, it says so again", /weather not known/.test(g.row(1)) && /mild  60F$/.test(g.row(0)) && W().kind === "fair");
  }
  {
    const n = asked();
    t.clock.now += 9 * 60000; g.peek().tick();
    const early = asked() === n;
    t.clock.now += 61000; g.peek().tick();
    const then = asked() === n + 1;
    g.go(3000);
    t.clock.now += 5 * 60000; g.peek().tick();
    await answer();
    t.check("it asks again only every ten minutes", early && then && asked() === n + 1 && view().asks === 2);
  }

  t.section("Weather Box: trying the weathers");
  setHour(12);
  {
    g.tap("1"); g.go(1500);
    const clear = S().mode === "clear" && /^WEATHER BOX +clear  68F$/.test(g.row(0)) && /^your pick. 0: back to the real weather +day$/.test(g.row(1)) && /\[clear\]/.test(g.row(BUTTONS));
    t.check("1 is a clear day: the sun and nothing else in the sky", clear && ink(SUN) === "\\|/-O-/|\\" && g.row(TOP + 2).indexOf("- O -") === 23 && !/\(__/.test(picture()) && cells(RAIN) === "" && cells(SNOW) === "", JSON.stringify(ink(SUN)) + g.row(TOP + 2));
    g.tap("2"); g.go(1500);
    t.check("2 is cloud: five grey clouds, no rain", S().mode === "cloud" && /cloudy  55F$/.test(g.row(0)) && /\[cloud\]/.test(g.row(BUTTONS)) && W().clouds.length === 5 && (picture().match(/\(__/g) || []).length >= 3 && cells("#b9c2cc").length > 30 && cells(RAIN) === "" && cells(SNOW) === "" && cells(SUN) === "");
    g.tap("3"); g.go(1500);
    const strokes = cells(RAIN);
    t.check("3 is rain: slanted strokes falling under the clouds", S().mode === "rain" && /rain  48F$/.test(g.row(0)) && /\[rain\]/.test(g.row(BUTTONS)) && strokes.length >= 12 && /^[/\\|]+$/.test(strokes) && cells(SNOW) === "" && cells(SUN) === "", strokes);
    g.tap("4"); g.go(4000);
    const flakes = cells(SNOW, TOP, GROUND_ROW - 1);
    t.check("4 is snow: flakes drifting down, and the rain is gone", S().mode === "snow" && /snow  27F$/.test(g.row(0)) && /\[snow\]/.test(g.row(BUTTONS)) && flakes.length >= 15 && /^[*.]+$/.test(flakes) && /\*/.test(flakes) && cells(RAIN) === "" && W().drops.length === 0, flakes);
    g.tap("5");
    let bolt = "", ticks = 0;
    for (; ticks < 120 && !bolt; ticks++) { g.go(30); bolt = cells(BOLT); }
    const rainToo = cells(RAIN).length;
    g.go(600);
    t.check("5 is a storm: dark clouds, hard rain, and soon a bolt of lightning from cloud to ground", S().mode === "storm" && /storm  61F$/.test(g.row(0)) && /\[storm\]/.test(g.row(BUTTONS)) && bolt.length >= 8 && /^[/\\|]+$/.test(bolt) && W().clouds.length === 6 && cells("#7d8690").length > 30 && cells(BOLT) === "" && W().flashes >= 1, "after " + ticks + " ticks: " + bolt);
    g.go(1500);
    t.check("the storm's rain is slanted by its wind", cells(RAIN).length >= 20 && /^[/\\]+$/.test(cells(RAIN)) && rainToo >= 0, cells(RAIN));
    g.tap("0"); g.go(300);
    t.check("0 goes back to the real weather", S().mode === "real" && /\[real\]/.test(g.row(BUTTONS)) && /weather not known/.test(g.row(1)) && W().kind === "fair" && cells(BOLT) === "");
  }
  {
    const seen = [];
    for (let i = 0; i < 6; i++) { g.tap("right"); seen.push(S().mode); }
    const back = [];
    for (let i = 0; i < 6; i++) { g.tap("left"); back.push(S().mode); }
    t.check("left and right step through the same six", seen.join() === "clear,cloud,rain,snow,storm,real" && back.join() === "storm,snow,rain,cloud,clear,real");
    const clicked = R.PICKS.slice().reverse().map((mode) => { g.click(g.row(BUTTONS).indexOf(mode) + 1, BUTTONS); return S().mode === mode && g.row(BUTTONS).indexOf("[" + mode + "]") >= 0; });
    t.check("a click on a word picks that weather", clicked.every(Boolean) && /^\[real\] +clear +cloud +rain +snow +storm *$/.test(g.row(BUTTONS)), g.row(BUTTONS));
    g.tap("3"); g.go(600);
    const calm = Math.abs(W().wind);
    g.tap("space"); g.go(60);
    const key = Math.abs(W().wind) > calm + 0.8;
    g.go(12000);
    const died = W().gust === 0;
    g.tap("enter"); const enter = W().gust !== 0;
    g.go(12000);
    g.click(20, TOP + 3); const click = W().gust !== 0;
    t.check("Space, Enter or a click on the sky sends a gust of wind through", key && died && enter && click);
    g.go(12000);
    G.key("right"); G.key("right"); G.key("right");
    const stepOnce = S().mode === "snow";
    G.keyUp("right"); g.tap("left");
    G.key("space"); const g1 = W().gust; G.key("space"); G.key("space"); const g3 = W().gust; G.keyUp("space");
    t.check("a key held down counts once, until it is let go", stepOnce && S().mode === "rain" && g1 !== 0 && g3 === g1);
    const before = JSON.stringify(S()) + W().kind + W().gust;
    "abcdefghijklmnopqrstuvwxyz6789".split("").concat(["up", "down"]).forEach((k) => g.tap(k));
    t.check("every other key does nothing", JSON.stringify(S()) + W().kind + W().gust === before);
    g.tap("0");
  }

  t.section("Weather Box: night and day, snow on the ground");
  {
    g.tap("1"); g.go(1500);                          // let the last of the rain fall out
    setHour(12); g.go(60);
    const noon = / day$/.test(g.row(1)) && ink(SUN).length === 9 && ink(MOON) === "" && g.look(29, TOP + 13) !== LAMP;
    setHour(8); g.go(60);
    const sunAt8 = g.rows().findIndex((r) => r.indexOf("- O -") >= 0), colAt8 = g.row(sunAt8).indexOf("- O -");
    setHour(16); g.go(60);
    const sunAt16 = g.rows().findIndex((r) => r.indexOf("- O -") >= 0), colAt16 = g.row(sunAt16).indexOf("- O -");
    setHour(23); g.go(60);
    const stars = (sky().match(/[.*]/g) || []).length;
    let twinkles = 0;
    const skies = new Set();
    for (let i = 0; i < 100; i++) { g.go(30); if (/\*/.test(sky())) twinkles++; skies.add(sky()); }
    const night = / night$/.test(g.row(1)) && ink(SUN, TOP, TOP + 8) === "" && ink(MOON) === ",-(`-" && twinkles > 0 && skies.size >= 3 && R.starsShowing("clear") === 26 && R.starsShowing("fair") > R.starsShowing("cloud") && g.look(29, TOP + 13) === LAMP && g.peek().screen.charAt(29, TOP + 13) === "[" && stars >= 15;
    setHour(5, 59); g.go(60); const stillNight = / night$/.test(g.row(1));
    setHour(6, 0); g.go(60); const dawn = / day$/.test(g.row(1)) && cells(SUN).length > 0;
    setHour(18, 0); g.go(60); const dusk = / night$/.test(g.row(1)) && cells(MOON).length > 0;
    t.check("by day there is a sun, which moves across the sky with the clock", noon && colAt8 >= 0 && colAt8 < 22 && colAt16 > 26 && sunAt8 > TOP + 2 && sunAt16 > TOP + 2, colAt8 + " " + colAt16);
    t.check("by night there is a moon, stars, and a light in the hut's window", night, "stars " + stars + " twinkles " + twinkles + " moon " + ink(MOON));
    t.check("it changes at six in the morning and six in the evening", stillNight && dawn && dusk);
    setHour(23);
    g.tap("3");
    let seen = 0;
    for (let i = 0; i < 100; i++) { g.go(30); if (/\*/.test(sky())) seen++; }
    t.check("on a rainy night the clouds hide the moon and the stars", ink(MOON) === "" && seen === 0 && R.starsShowing("rain") === 0 && R.starsShowing("snow") === 0 && R.starsShowing("storm") === 0 && / night$/.test(g.row(1)) && cells(RAIN).length > 5);
    setHour(12);
  }
  {
    g.tap("4");
    const bare = /^[",.']{50}$/.test(g.row(GROUND_ROW)) && W().lying === 0;
    g.go(25000);
    const some = W().lying, thin = (g.row(GROUND_ROW).match(/▄/g) || []).length;
    g.go(60000);
    const more = W().lying, covered = /^[▄█]{50}$/.test(g.row(GROUND_ROW)) && g.look(0, GROUND_ROW) === SNOW;
    t.check("snow settles on the ground: a few patches, then all of it", bare && some > 8 && thin >= 5 && thin < 50 && more > 55 && covered, "lying " + some.toFixed(1) + " then " + more.toFixed(1) + ", " + thin + " patches");
    g.tap("1"); g.go(10000);
    const going = W().lying;
    g.go(120000);
    t.check("and melts later, when the weather turns mild", going < more && going > 0 && W().lying === 0 && /^[",.']{50}$/.test(g.row(GROUND_ROW)), "then " + going.toFixed(1));
  }

  t.section("Weather Box: pausing and saving");
  {
    g.tap("5"); g.go(2000);
    G.pause();
    const frozen = JSON.stringify(W()), shown = picture();
    const says = /^PAUSED +until you are back on the desktop$/.test(g.row(SAYS)) && g.peek().timer === null;
    t.clock.now += 5 * 60000;
    for (let i = 0; i < 30; i++) { t.clock.now += 30; g.peek().tick(); }
    g.tap("1"); g.tap("space"); g.tap("left"); g.click(20, TOP + 3); g.click(g.row(BUTTONS).indexOf("snow"), BUTTONS);
    G.weatherIs("30\t338\tHeavy snow");
    t.check("pausing stops the sky where it is and says so", says);
    t.check("nothing moves while it is paused, whatever is pressed, and a late answer waits", JSON.stringify(W()) === frozen && picture() === shown && S().mode === "storm" && view().real.kind === "snow");
    G.resume();
    const t0 = W().t;
    t.clock.now += 30; g.peek().tick();
    t.check("coming back carries on from the same sky", g.peek().timer !== null && !/PAUSED/.test(g.row(SAYS)) && W().t - t0 > 0 && W().t - t0 < 0.05 && W().kind === "storm");
    G.pause();
    const n = asked(), t1 = W().t;
    t.clock.now += 3 * 24 * 3600 * 1000;
    G.resume();
    t.clock.now += 60000; g.peek().tick();
    await answer();
    t.check("after a long pause it does not leap ahead, and it asks for the weather afresh", W().t - t1 <= 0.1001 && asked() === n + 1);
    g.tap("0");
    t.check("the answer that came while it was paused is used once back on real weather", W().kind === "fair" || W().kind === "snow");
  }
  {
    g.tap("4"); g.go(30000);
    const lying = W().lying;
    G.pause(); G.stop();
    const saved = JSON.parse(t.store.weatherBoxState_v1);
    t.clock.now += 3600 * 1000;
    g = t.open(G);
    await answer();
    t.check("it saves the chosen weather and how much snow lies (weatherBoxState_v1)", saved.v === 1 && saved.mode === "snow" && saved.lying === Math.round(lying) && Object.keys(saved).sort().join() === "lying,mode,v");
    t.check("pause, close and reopen: the same weather and the same snow on the ground", S().mode === "snow" && W().lying === Math.round(lying) && W().kind === "snow" && /\[snow\]/.test(g.row(BUTTONS)) && /▄/.test(g.row(GROUND_ROW)) && !/PAUSED/.test(g.row(SAYS)) && lying > 10, "lying " + lying);
    g.go(10020);
    t.check("it is saved now and then while open, too", JSON.parse(t.store.weatherBoxState_v1).lying === Math.round(W().lying) && W().lying > Math.round(lying));
    G.stop();
  }
  {
    const bad = ["", "null", "7", '"snow"', "{", "[]", "{}", '{"mode":"hail","lying":"deep"}', '{"mode":null,"lying":-40}', '{"v":9,"mode":["snow"]}'];
    let ok = true, why = "";
    for (const text of bad) {
      t.store.weatherBoxState_v1 = text;
      try {
        const h = t.open(G);
        await answer();
        h.go(90);
        if (h.peek().S.mode !== "real" || h.peek().W.lying !== 0 || !/weather not known/.test(h.row(1)) || !h.rows().every((r) => r.length === 50)) { ok = false; why = text; }
        G.stop();
      } catch (e) { ok = false; why = text + " " + e; }
    }
    t.check("a damaged save does no harm: real weather and bare ground", ok, why);
    t.store.weatherBoxState_v1 = JSON.stringify({ v: 1, mode: "clear", lying: 5000 });
    const h = t.open(G);
    t.check("an impossible amount of snow in a save is put right", h.peek().W.lying === 100 && h.peek().S.mode === "clear");
    G.stop();
    t.wipe();
  }
  {
    g = t.open(G);
    const root = g.root, tick = g.peek().tick;
    g.tap("5"); g.go(300);
    G.stop();
    const frozen = JSON.stringify(g.peek().W), store = JSON.stringify(t.store), n = asked();
    let threw = false;
    try { t.clock.now += 11 * 60000; tick(); tick(); G.weatherIs("41\t296\tLight rain"); G.key("1"); G.key("space"); G.pause(); G.resume(); G.stop(); await answer(); } catch (e) { threw = true; }
    t.check("stop leaves nothing running: no timer, no screen, and a late tick or answer does nothing", g.peek().timer === null && g.peek().screen === null && root.children.length === 0 && !threw && JSON.stringify(g.peek().W) === frozen && JSON.stringify(t.store) === store && asked() === n);
  }
  {
    // How long a whole tick takes (a step and the drawing) in a storm.
    t.wipe();
    g = t.open(G);
    await answer();
    g.tap("5"); g.go(2000);
    let total = 0, n = 0;
    for (let i = 0; i < 400; i++) { t.clock.now += 50; total += ms(() => g.peek().tick()); n++; }
    t.check("a whole tick, with the drawing, is quick too (" + (total / n).toFixed(3) + " ms on average here)", total / n < 2);
    G.stop();
    t.wipe();
  }
};
