// Random numbers for the games.
//
// A computer's "random" numbers come from a starting number called a seed.
// The same seed always gives the same list of numbers. That is how a daily
// puzzle can be the same all day: its seed is made from today's date.
//
//   const rng = daily("lights-out");   // same numbers all day
//   const rng = fresh();               // different every time
//   rng.next()        a number from 0 up to (not including) 1
//   rng.int(6)        a whole number from 0 to 5
//   rng.pick(list)    one item from a list
//   rng.shuffle(list) a new list in a random order

// Turn any text into a starting number.
function hash(text) {
  let h = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

// A small, well-known generator called mulberry32.
export function seeded(seedText) {
  let a = hash(String(seedText));
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n) => Math.floor(next() * n);
  return {
    next,
    int,
    pick: (list) => list[int(list.length)],
    shuffle: (list) => {
      const out = list.slice();
      for (let i = out.length - 1; i > 0; i--) {
        const j = int(i + 1);
        const tmp = out[i]; out[i] = out[j]; out[j] = tmp;
      }
      return out;
    },
  };
}

// Today's date as text, such as 2026-12-12, in this Mac's own time zone.
export function dayStamp(date = new Date()) {
  const two = (n) => String(n).padStart(2, "0");
  return date.getFullYear() + "-" + two(date.getMonth() + 1) + "-" + two(date.getDate());
}

// The same numbers all day for a given game; different tomorrow, and
// different from the other games.
export function daily(gameId, date = new Date()) {
  return seeded(gameId + ":" + dayStamp(date));
}

// Different every time.
export function fresh() {
  return seeded(String(Date.now()) + ":" + String(Math.random()));
}
