// The crew that lives in the house: four stick figures made up for this
// desktop. Who they are is written down, in words, in STICK_CREW.md in the
// project folder, which the user and Claude worked out between 13 and 14 Dec
// 2026. (There were six at first, with other names. The user cut them to
// four, wrote what each is like, and chose features of build to tell them
// apart.)
//
// colour: what they are drawn in. size: 1 is full size.
// features: what sets each one's body apart (see featureSvg in figure.js).
// bounce: it is never quite still, even standing.
// text: what sets each one apart now that they are drawn in text (see
//   decor/textcrew.js): the character for its head, one for its body if it
//   is not a plain line, whether it is a row shorter, whether it has big feet.
// likes: the things they most like doing indoors (see ACTS in house.js).
// weapons: the ones they choose from when they go after the mouse.
export const CREW = [
  { id: "skye", name: "Skye", colour: "#62cbfb", size: 1, bounce: true,
    features: { thick: 0.86, legs: 1.2, head: 0.86 }, text: { head: "o" },
    about: "likes anything to do with flying, jumping, acrobatics and pranks",
    likes: ["flips", "hops", "juggle", "boo"], weapons: ["fists", "boomerang", "slingshot", "balloon"] },
  { id: "fern", name: "Fern", colour: "#6cc35a", size: 1,
    features: { thick: 0.86, legs: 1.2, head: 0.9, headShape: "egg" }, text: { head: "0" },
    about: "Skye's twin, and the calmer one: reads, and leads the plans",
    likes: ["read", "chalk", "flips"], weapons: ["bow", "lasso", "net"] },
  { id: "custard", name: "Custard", colour: "#ffd84d", size: 0.96,
    features: { thick: 1.4, legs: 0.8, head: 1.25, shoulders: true, hands: "mitts" }, text: { head: "O" },
    about: "funny, energetic and likes to eat cake",
    likes: ["cake", "jokes", "bedbounce"], weapons: ["hammer", "bomb", "bigcage"] },
  { id: "pepper", name: "Pepper", colour: "#ff5a52", size: 0.8,
    features: { thick: 0.92, legs: 1.12, feet: "big", lean: 3.5 }, text: { head: "o", small: true, poses: { sleep: ["   ", "   ", "   ", "o<<"] } },
    about: "the fast one: impatient, cheeky, never still",
    likes: ["laps", "cartwheel", "sneak"], weapons: ["blaster", "bazooka", "bomb"] },
];
export const byId = (id) => CREW.find((c) => c.id === id) || null;
