// The plants, drawn in text.
//
// There are 9 stages. The first three (seed, sprout, seedling) look the same
// for every plant type. From stage 4 on, each type has its own drawings and
// its own stage names. String.raw keeps the backslashes exactly as typed.

const art = (text) => text.split("\n").filter((line, i, all) => !((i === 0 || i === all.length - 1) && line.trim() === ""));

const EARLY = [
  art(String.raw`
  ()
~~~~~~
`),
  art(String.raw`
  ,
  |/
~~~~~~
`),
  art(String.raw`
 \|/
  |/
 \|
~~~~~~
`),
];
const EARLY_NAMES = ["Seed", "Sprout", "Seedling"];

export const TYPES = [
  {
    id: "tree",
    names: ["Potted Plant", "Flowering", "Young Tree", "Mighty Tree", "Legendary Palm", "Sakura Spirit"],
    art: [
      art(String.raw`
  \ | /
   \|/
  __|__
  \   /
   \_/
`),
      art(String.raw`
   @ @
  @\|/@
   \|/
  __|__
  \   /
   \_/
`),
      art(String.raw`
    ###
   #####
  #######
   #####
     |
     |
 ~~~~|~~~~
`),
      art(String.raw`
      #####
    #########
   ###########
  #############
   ###########
     #######
       |||
       |||
 ~~~~~~|||~~~~~~
`),
      art(String.raw`
   \\\  |  ///
 ---\\\\|////---
  ---\\\|///---
 //   \\|//   \\
//     )|(     \\
       |||
       )|(
       |||
       )|(
       |||
 ~~~~~~|||~~~~~~
`),
      art(String.raw`
      * @ * @ *
    @ * @ * @ * @
   * @ * @ * @ * @
  @ * @ * @ * @ * @
   * @ * @ * @ * @
    @ * @ * @ * @
      * \ | / *
         \|/
          |
          |
          |
 ~~~~~~~~~|~~~~~~~~~
`),
    ],
  },
  {
    id: "cactus",
    names: ["Little Cactus", "Budding Cactus", "Tall Cactus", "Great Saguaro", "Desert Giant", "Blooming Giant"],
    art: [
      art(String.raw`
   _
  ( )
  ( )
 _( )_
 \___/
`),
      art(String.raw`
   *
   _
  ( )
  ( )
 _( )_
 \___/
`),
      art(String.raw`
    _
   | |  _
 _ | | | |
| || |_| |
|_|   ___|
  |  |
~~|  |~~~~
`),
      art(String.raw`
     __
    |  |   _
 _  |  |  | |
| | |  |  | |
| |_|  |__| |
|___    ____|
    |  |
    |  |
~~~~|  |~~~~~
`),
      art(String.raw`
       __
      |  |
  _   |  |    _
 | |  |  |   | |
 | |  |  |   | |
 | |__|  |___| |
 |____    _____|
      |  |
      |  |
      |  |
~~~~~~|  |~~~~~~~
`),
      art(String.raw`
       **
  *    __     *
  _   |  |    _
 | |  |  |   | |
 | |  |  |   | |
 | |__|  |___| |
 |____    _____|
      |  |
      |  |
      |  |
      |  |
~~~~~~|  |~~~~~~~
`),
    ],
  },
  {
    id: "fern",
    names: ["Young Fern", "Leafy Fern", "Bushy Fern", "Great Fern", "Ancient Fern", "Emerald Crown"],
    art: [
      art(String.raw`
 \  |  /
  \ | /
 __\|/__
 \     /
  \___/
`),
      art(String.raw`
 \\ | //
 \\\|///
  \\|//
 __\|/__
 \     /
  \___/
`),
      art(String.raw`
  \\  |  //
 \\\\ | ////
  \\\\|////
   \\\|///
  ___\|/___
  \       /
   \_____/
`),
      art(String.raw`
   \\\   |   ///
  \\\\\  |  /////
 \\\\\\\ | ///////
  \\\\\\\|///////
   \\\\\\|//////
    \\\\\|/////
   _____\|/_____
   \           /
    \_________/
`),
      art(String.raw`
    \\\    |    ///
   \\\\\   |   /////
  \\\\\\\  |  ///////
 \\\\\\\\\ | /////////
  \\\\\\\\\|/////////
   \\\\\\\\|////////
    \\\\\\\|///////
     \\\\\\|//////
   _______\|/_______
   \               /
    \_____________/
`),
      art(String.raw`
 '    \\\    |    ///    '
     \\\\\   |   /////
 '  \\\\\\\  |  ///////  '
   \\\\\\\\\ | /////////
    \\\\\\\\\|/////////
 '   \\\\\\\\|////////   '
      \\\\\\\|///////
       \\\\\\|//////
     _______\|/_______
     \               /
      \_____________/
          ~~~~~
`),
    ],
  },
  {
    id: "sunflower",
    names: ["Sunflower Shoot", "Budding Sunflower", "Sunflower", "Tall Sunflower", "Giant Sunflower", "Sun Crown"],
    art: [
      art(String.raw`
   o
   |
 \_|_/
   |
~~~|~~~
`),
      art(String.raw`
  (o)
   |
 \_|
   |_/
   |
~~~|~~~
`),
      art(String.raw`
  \|/
 -(O)-
  /|\
   |_/
 \_|
   |
~~~|~~~
`),
      art(String.raw`
  \ | /
 --(O)--
  / | \
    |
    |__/
 \__|
    |__/
    |
~~~~|~~~~
`),
      art(String.raw`
  \  |  /
   \ | /
 ---(@)---
   / | \
  /  |  \
     |___/
 \___|
     |___/
 \___|
     |
~~~~~|~~~~~
`),
      art(String.raw`
 \   \ | /   /
  \   \|/   /
 ---- (@@) ----
  /   /|\   \
 /   / | \   \
       |
       |____/
 \_____|
       |____/
 \_____|
       |
~~~~~~~|~~~~~~~
`),
    ],
  },
];

export const TYPE_IDS = TYPES.map((t) => t.id);

function typeOf(id) {
  return TYPES.find((t) => t.id === id) || TYPES[0];
}

// The drawing for a plant type at a stage (0 to 8), as a list of lines.
export function plantArt(typeId, stage) {
  return stage < 3 ? EARLY[stage] : typeOf(typeId).art[stage - 3];
}

// The name of that stage, such as "Mighty Tree".
export function stageName(typeId, stage) {
  return stage < 3 ? EARLY_NAMES[stage] : typeOf(typeId).names[stage - 3];
}
