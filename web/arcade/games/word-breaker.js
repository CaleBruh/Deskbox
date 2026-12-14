// Word Breaker: find a hidden word of five letters in eight tries.
//
// Type a word and press Enter. Each letter of the guess is then marked:
//   a bar under it     the letter is in the hidden word, in this place
//   a dot under it     the letter is in the hidden word, somewhere else
//   nothing under it   the letter is not in the hidden word (it goes faint)
// A letter is marked no more times than it is in the hidden word, and
// letters in the right place are marked first. So if the word has one E
// and the guess has two, only one E gets a mark.
//
// There is one daily word, the same all day, and practice words, as many
// as you like. The daily words solved, the days in a row and the number of
// tries each took are kept, and shown as a small bar chart.
//
// The word lists are our own, written for this game from everyday words.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh, seeded, dayStamp } from "../random.js";

const SAVE = "wordBreakerState_v1";   // today's guesses, the practice word, and the counts

// ------------------------------------------------------------------ rules
const LENGTH = 5;          // letters in a word
const TRIES = 8;           // guesses allowed
const MOST = 99999;        // counts stop here, so they always fit
const PLACE = 2, ELSEWHERE = 1, ABSENT = 0;   // the three marks a letter can get
const ABC = "abcdefghijklmnopqrstuvwxyz";

// The words that can be hidden: common everyday words, none of them a
// plural made with s, a name, or anything rude or rare.
const ANSWER_TEXT = `
about above actor adult after again agent agree alarm album alert alive alone apple apron
arena arrow audio awake award
bacon badge baker beach beard begin bench berry black blade blank blaze blend bloom board
bonus brain brave bread brick bride brief bring broom brown brush build bunch
cabin cable camel candy canoe carry catch chain chair chalk charm chart chase cheap check
cheer chess chest child choir chunk class clean cliff climb clock close cloth cloud coast
cocoa comet coral couch cough count craft crane crash cream creek crowd crown crumb curve
daily dairy daisy dance delay diary digit dirty ditch dizzy dough draft drama dream dress
drift drill drink drive
eager eagle early earth easel eight elbow empty enjoy enter equal error event every exact
extra
fable faint fairy faith fancy feast fence ferry fever field fifty first flame flash float
flock flood floor flour flute foggy forty frame fresh front frost fruit funny
giant glass globe glove goose grace grain grand grape grass gravy great green guard guess
guest guide
habit happy heart heavy hedge hello honey horse hotel house human hurry
ideal image index ivory
jelly jewel judge juice
kayak kneel knife knock
label large laser later laugh layer learn lemon level light linen local lodge loyal lucky
lunar lunch
magic major maple march match mayor medal melon metal might model money month motor mouse
mouth movie music
nerve noble noise north novel nurse
ocean offer olive onion opera orbit order other otter owner
paint paper party pasta patch peach pearl penny phone photo piano piece pilot pizza place
plain plane plant plate point polar porch power price print prize proud pupil puppy
queen quick quiet quilt
radio rainy raise ranch range rapid reach ready relax reply ridge right river roast robin
robot rocky rough round royal ruler
salad sauce scarf score scout seven shape share shark sharp sheep shelf shiny shirt short
shout skill sleep slice small smart smell smile smoke snack snake solar solid sound south
space spark speak speed spice spoon sport stage stair stand start steam stone stool storm
story stove study sugar sunny sweet swing
table taste teach thank thick thing think three throw thumb tiger toast today torch towel
tower track trail train treat trick truck truth tulip twist
uncle under union upper
value video visit vivid voice
wagon watch water whale wheat wheel white whole woman world worry write
yacht young youth
zebra
`;

// Further everyday words that may be guessed but are never hidden.
const EXTRA_TEXT = `
abbey abide abode acorn acres acted acute adapt added admit adopt adore adorn agile aging
ahead aided aimed aired aisle alien align alike alley allow alloy aloft along aloud altar
alter amaze amber amend among ample amply amuse angel anger angle angry ankle annex anvil
apart apply aptly areas argue arise armed aroma arose array ashen ashes aside asked aspen
asset atlas atoms attic audit aunts avail avert avoid aware awful awoke axles azure
backs badly bagel baggy baked bakes bands banjo banks barge barks barns baron based bases
basic basil basin batch baths baton beads beams beans bears beast beats beefy beeps beets
began begun beige bells belly below belts bends beret bikes bills binds birds birth bison
bites blame blast bless blind blink bliss bloat block blond blown blues bluff blunt blurb
blurt blush boast boats bolts bones books boost booth boots bored bossy botch bound bowed
bowls boxed boxer boxes brace braid brake brand brass bravo break bribe brine brink brisk
broad broke brook brows buddy budge buggy bugle built bulbs bulge bulky bully bumps bumpy
bunny burns burnt burst bushy buyer bylaw
cacti cadet cafes cages cakes calls calms camps canal cards cared cares cargo carol carts
carve cased cases cater cause caves cease cedar cells cents chaff champ chant chaos cheat
chefs chewy chick chief chili chill chime chimp china chips chirp choke chord chore chose
cider cinch civic civil claim clamp clams clang clank claps clash claws clear cleat cleft
clerk click cling clips cloak clone clove clubs clued clues clump clung coach coats cobra
codes coils coins colds colon comfy comic comma cones cooks cools coped copes cords cores
corks corny costs could court cover crabs crack cramp crank crate crave crawl craze crazy
creak creep crepe crept crest crews cribs cried cries crisp crook croon crops cross crude
cruel crush crust cubes cubic cuffs cumin cured cures curls curly curry curvy cycle
dandy dared dated dates deals dealt decay decks decoy delta denim dense depot depth desks
dials diets dimes dined diner dived diver dives docks dodge dolls domes donor doors doses
doubt doves dozed dozen drain drank drape drawn draws dread dried drier drone drool droop
drops drove drown drums dryer ducks duets dummy dunes dusty duvet dwarf dwell dwelt
eaten eater ebony edges eerie elder elect elite elude email ember enact ended enemy ensue
entry envoy epoch equip erase erect erode erupt essay ethic evade evoke exams excel exert
exile exist expel
faces facet facts faded fakes falls false farms fatal fault fauna ferns fetch fewer fiery
fifth fight filed files fills films final finch finds fined finer fires fishy fixed fizzy
fjord flags flair flake flaky flank flare flask fleet flick flier flies fling flint flora
floss flown fluff fluid fluke flung flush foamy focus folds fonts foods forge forks forms
forth forts forum found foxes foyer frail frank fraud freed fried frogs frond froze fudge
fuels fully fumes fungi funky furry fussy fuzzy
gains games gasps gates gauge gauze gavel gazed gears gecko geese genie genre ghost giddy
gifts girls given gives glade gland glare glaze gleam glide glint gloom glory gloss glued
gnome goals goats going goods gooey goofy gorge gouge gourd gowns grade grant graph grasp
graze greed greet grief grill grime grimy grind grins gripe grips groan group grove growl
grown grows gruel gruff grunt guava guild guilt gulls gully gumbo gummy gusto gusty
hairs hairy halls halve hands handy hardy harps harsh haste hasty hatch haunt haven havoc
hawks hazel heads heady heaps heave heels hefty heist helix helps hence herbs heron hiked
hikes hills hilly hinge hints hippo hired hitch hoard hobby hoist holds holes holly homes
hoods hooks hoops hoped horns hoses hound hours hover howdy humid hunch husky hutch hyena
icing icons ideas idiom igloo imply inbox inept infer ingot inlet inner input irate irons
irony issue itchy items
jazzy jeans jerky jetty jiffy joint joked joker jokes jolly joust juicy jumbo jumps jumpy
karma kebab keeps khaki kicks kings kiosk kites kitty knead knees knelt knoll knots known
knows koala
laces ladle lakes lambs lamps lance lands lanes lanky lapel lapse larva latch latte lawns
leads leafy leaky leapt lease leash least ledge legal lemur lends lever lifts liked likes
lilac limbo limes limit lined liner lines lingo links lions lists lithe lived lives llama
loads lobby locks lofty logic loner looks loops loopy loose lorry loses lotus lousy loved
lower lumpy lunge lungs lurch lying lyric
macaw maize maker makes malls mango mania manor marry marsh masks mason mates mauve maxim
maybe mazes meals means meant meaty medic meets melts menus mercy merge merit merry messy
meter midge midst miles milky mills mimic mince minds mined mines minor mints minty minus
mirth miser mists misty mixed mixer mocha modem moist molar moldy moles moody moons moose
moral mossy motel moths motif motto mound mount mourn moved mover moves mower muddy muggy
mulch mummy munch mural murky mushy
nacho nails naive named names nanny nasal nasty naval navel necks needs needy neigh nests
never newer newly niche niece nifty ninja ninth nippy nodes noisy nomad notch noted notes
nouns nudge nutty nylon
oasis occur oddly often oiled onset opens optic ought ounce outdo outer ovens overt owing
owned ozone
packs paddy pages pairs palms panda panel panic parka parks parts paste patio patty pause
paved peace peaks pears pecan pedal peels pence perch peril perky pesky petal petty phase
phony picks picky piers piggy piled piles pills pinch pines pinky pints piper pipes pitch
pithy pivot pixel pixie plaid plank plans plays plaza pleat pluck plumb plume plump plums
plush poach poems poked poker poles polka ponds pools poppy ports posed poser posse posts
pouch pound prank prawn preen press pride pried prime prior prism probe prone prong proof
prose prove prowl prune pudgy puffy pulls pulse pumps punch purge pushy putty
quail qualm quart quell query quest queue quill quirk quite quota quote
rabid raced racer races radar rafts rails rally ramps ranks raspy rated rates ratio raven
rayon razor react reads realm recap recur reeds reefs refer regal reign relic renew repay
repel reset resin rests retro retry reuse revel rhino rhyme rider rides rigid rings rinse
riper risen riser rises risks risky rival rivet roads robes rocks rodeo rogue roles rolls
roofs rooms roomy roost roots ropes roses rotor rouge route rowdy rowed rower ruddy rugby
ruled rules rural rusty
sacks sadly safer sails saint sales salon salsa salty salve sandy sassy satin saucy sauna
saved savvy scald scale scalp scaly scant scare scary scene scent scoff scold scone scoop
scope scorn scowl scrap scrub scuba scuff seals seats sedan seeds seems seize sends sense
sepia serum serve setup sever sewed shack shade shady shaft shake shaky shale shall shame
shawl sheen sheer sheet shell shied shift shine ships shock shoes shone shook shoot shops
shore shown shows shrub shrug sides siege sieve sight signs silky since singe sings sinks
siren sites sixth sixty sized sizes skate skied skier skies skimp skins skips skirt skull
skunk slabs slack slang slant slash slate sleek sleet slept slick slide slime slimy sling
slips slope slosh sloth slots slump slung slurp slush smack smash smear smirk smock smoky
snail snaps snare sneak sneer sniff snoop snore snort snout snowy snuck soapy sober socks
sofas soggy solve songs sonic sorry soups soupy spade spare spawn spear speck spell spend
spent spicy spied spies spike spiky spill spilt spine spins spire spite splat spoil spoke
spoof spook spool spore spots spout spray sprig spurt squat squid stack staff stain stake
stale stalk stall stamp stare stark stars stash state stays steak steal steel steep stems
steps stern stick stiff still sting stink stock stoic stole stomp stony stood stoop stops
store stork stout strap straw stray strip strum strut stuck stuff stump stung stunk stunt
style suave suite suits sulky super surge surly sushi swamp swans swarm swear sweat sweep
swell swept swift swims swirl swoop sword swore sworn swung syrup
tabby taboo tacky taffy tails taken takes talks talon tamer tango tangy tanks taper tapes
tapir tardy tasks tasty taunt tawny taxed teams teary teddy teeth tells tempo tends tenor
tense tenth tents tepid terms terse tests texts theme there thief thigh thorn those threw
thyme tiara tidal tides tight tiles timed timer timid tired title toads token toned toner
tonic tools tooth topaz topic torso total totem touch tough tours towed towns toxic trace
trade trait trams trawl trays tread trees trend trial tribe tried trips trite troll troop
trout truce truly trunk trust tubby tubes tuned tunes tunic turbo turns tutor tweak tweed
tweet twice twigs twine twirl typed
udder ultra uncut undid undue unfit unify unite units unity unlit untie until unzip upend
upset urban usher using usual utter
vague valet valid valve vases vault vegan venom venue verbs verge verse vests views vigil
villa vines vinyl viola viper viral visor vista vital vocal vogue voted voter votes vouch
vowel
wacky wafer wager waist waits waive wakes walks walls waltz wands wants warms waste waved
waves waxed wears weary weave wedge weedy weeks weigh weird where which whiff while whine
whiny whirl whisk whose widen wider widow width wield wince winch windy wings wiped wiper
wired wires wiser wispy witch witty woken woody words wordy works worse worst worth would
wound woven wraps wrath wreck wring wrist wrong wrote
yards yearn years yeast yield yolks yummy
zesty zippy zoned zones
`;

const listOf = (text) => text.trim().split(/\s+/);
const ANSWERS = listOf(ANSWER_TEXT);
const EXTRAS = listOf(EXTRA_TEXT);
const ALLOWED = new Set(ANSWERS.concat(EXTRAS));
const isWord = (w) => typeof w === "string" && ALLOWED.has(w);

// Mark a guess against the hidden word. Gives five marks: PLACE, ELSEWHERE
// or ABSENT. First every letter in its right place is marked. Then, left
// to right, a letter is marked ELSEWHERE only while the hidden word still
// has one of that letter not yet used by another mark.
function marksFor(answer, guess) {
  const marks = new Array(LENGTH).fill(ABSENT), left = {};
  for (let i = 0; i < LENGTH; i++) {
    if (guess[i] === answer[i]) marks[i] = PLACE;
    else left[answer[i]] = (left[answer[i]] || 0) + 1;
  }
  for (let i = 0; i < LENGTH; i++) {
    if (marks[i] !== PLACE && left[guess[i]] > 0) {
      marks[i] = ELSEWHERE;
      left[guess[i]]--;
    }
  }
  return marks;
}

// One word being worked out: the hidden word, the guesses made so far
// (each with its marks) and the letters typed for the next guess.
const newRound = (answer) => ({ answer, guesses: [], entry: "" });
const isWon = (round) => round.guesses.length > 0 && round.guesses[round.guesses.length - 1].word === round.answer;
const isOver = (round) => isWon(round) || round.guesses.length >= TRIES;

// Type one letter. Gives true if it was added.
function typeLetter(round, letter) {
  if (isOver(round) || round.entry.length >= LENGTH || typeof letter !== "string" || !/^[a-z]$/.test(letter)) return false;
  round.entry += letter;
  return true;
}

// Rub out the last letter typed. Gives true if there was one.
function rubOut(round) {
  if (isOver(round) || !round.entry.length) return false;
  round.entry = round.entry.slice(0, -1);
  return true;
}

// Send the letters typed as a guess. Gives "ok", or why it was not taken:
// "over" (no tries left or already solved), "short" (fewer than five
// letters), "unknown" (not in the word list) or "again" (tried already).
function submit(round) {
  if (isOver(round)) return "over";
  if (round.entry.length < LENGTH) return "short";
  if (!isWord(round.entry)) return "unknown";
  if (round.guesses.some((g) => g.word === round.entry)) return "again";
  round.guesses.push({ word: round.entry, marks: marksFor(round.answer, round.entry) });
  round.entry = "";
  return "ok";
}

// What the guesses so far say about each letter of the alphabet:
// 2 its place is known, 1 it is in the word, -1 it is not, 0 not known yet.
// A letter is only "not in it" if no guess ever gave it a mark.
function knowledge(round) {
  const known = {};
  for (const ch of ABC) known[ch] = 0;
  const seen = {};
  for (const g of round.guesses) {
    for (let i = 0; i < LENGTH; i++) {
      const ch = g.word[i], value = g.marks[i] === PLACE ? 2 : g.marks[i] === ELSEWHERE ? 1 : -1;
      seen[ch] = seen[ch] === undefined ? value : Math.max(seen[ch], value);
    }
  }
  Object.keys(seen).forEach((ch) => { known[ch] = seen[ch]; });
  return known;
}

// Could "word" be the hidden word, given these guesses and their marks?
function consistent(word, guesses) {
  return guesses.every((g) => marksFor(word, g.word).join("") === g.marks.join(""));
}

// ---- days

const isDay = (text) => typeof text === "string" && /^\d{4}-\d\d-\d\d$/.test(text);
function dateOf(day) {
  const p = day.split("-").map(Number);
  return new Date(p[0], p[1] - 1, p[2]);
}
function dayBefore(day) {
  const d = dateOf(day);
  return dayStamp(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1));
}
// Days counted from 1 January 1970. Worked out from the date alone, so
// clock changes in spring and autumn cannot upset it.
function dayNumber(day) {
  const p = day.split("-").map(Number);
  return Math.round(Date.UTC(p[0], p[1] - 1, p[2]) / 86400000);
}

// The daily words come from the answer list in a fixed mixed-up order, one
// a day, so no word comes back until every other one has had its day.
const DAILY_ORDER = seeded("word-breaker daily order").shuffle(ANSWERS);
function dailyWord(day) {
  const n = DAILY_ORDER.length;
  return DAILY_ORDER[((dayNumber(day) % n) + n) % n];
}

// A practice word: any answer, but not today's daily word (so practice
// never gives it away) and not the word just played.
function pickPractice(rng, avoid) {
  let word = ANSWERS[0];
  for (let n = 0; n < 50; n++) {
    word = ANSWERS[rng.int(ANSWERS.length)];
    if (avoid.indexOf(word) < 0) break;
  }
  return word;
}

// ---- the counts

// tries[k] is how many daily words were solved in k + 1 tries; missed is
// how many were not solved. "streak" is the days in a row solved, ending
// on lastSolved.
function newStats() {
  return { tries: new Array(TRIES).fill(0), missed: 0, streak: 0, longest: 0, lastSolved: "", lastPlayed: "", practiceSolved: 0, practicePlayed: 0 };
}
const solvedCount = (stats) => stats.tries.reduce((a, b) => a + b, 0);
const playedCount = (stats) => solvedCount(stats) + stats.missed;

// Today's word is finished: count it, once. Gives true if it was counted.
function recordDaily(stats, day, round) {
  if (!isOver(round) || stats.lastPlayed === day) return false;
  stats.lastPlayed = day;
  if (isWon(round)) {
    const k = round.guesses.length - 1;
    stats.tries[k] = Math.min(MOST, stats.tries[k] + 1);
    stats.streak = Math.min(MOST, (stats.lastSolved === dayBefore(day) ? stats.streak : 0) + 1);
    stats.lastSolved = day;
    stats.longest = Math.max(stats.longest, stats.streak);
  } else {
    stats.missed = Math.min(MOST, stats.missed + 1);
    stats.streak = 0;
  }
  return true;
}

function recordPractice(stats, round) {
  stats.practicePlayed = Math.min(MOST, stats.practicePlayed + 1);
  if (isWon(round)) stats.practiceSolved = Math.min(stats.practicePlayed, stats.practiceSolved + 1);
}

// The days in a row as it stands on a day: a day missed ends the run.
function streakOn(stats, today) {
  return stats.lastSolved === today || stats.lastSolved === dayBefore(today) ? stats.streak : 0;
}

// How long a bar of the chart is: in proportion to the largest count, and
// at least one character for any count above nothing.
function barWidth(value, most, width) {
  if (!(value > 0) || !(most > 0)) return 0;
  return Math.max(1, Math.min(width, Math.round((value / most) * width)));
}

// ---- saving

// Play a list of saved guesses again on a hidden word. Gives the round, or
// null if any guess could not really have been made.
function replay(answer, words) {
  if (!Array.isArray(words) || words.length > TRIES) return null;
  const round = newRound(answer);
  for (const w of words) {
    round.entry = typeof w === "string" ? w : "";
    if (submit(round) !== "ok") return null;
  }
  round.entry = "";
  return round;
}

const roundToSave = (round) => (round ? { answer: round.answer, guesses: round.guesses.map((g) => g.word), entry: round.entry } : null);

// The letters typed but not yet sent, checked.
function tidyEntry(entry, round) {
  return typeof entry === "string" && /^[a-z]{0,5}$/.test(entry) && !isOver(round) ? entry : "";
}

// Everything that was saved, with every field checked, for today. Old or
// damaged parts are dropped and replaced by fresh ones.
function tidyState(saved, today) {
  const state = { mode: "daily", day: today, daily: newRound(dailyWord(today)), practice: null, stats: newStats() };
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return state;
  const count = (v) => (Number.isInteger(v) && v > 0 ? Math.min(v, MOST) : 0);
  const s = saved.stats && typeof saved.stats === "object" ? saved.stats : {};
  const st = state.stats;
  if (Array.isArray(s.tries)) for (let k = 0; k < TRIES; k++) st.tries[k] = count(s.tries[k]);
  st.missed = count(s.missed);
  st.practicePlayed = count(s.practicePlayed);
  st.practiceSolved = Math.min(st.practicePlayed, count(s.practiceSolved));
  if (isDay(s.lastPlayed) && s.lastPlayed <= today && playedCount(st) > 0) st.lastPlayed = s.lastPlayed;
  if (isDay(s.lastSolved) && s.lastSolved <= today && solvedCount(st) > 0) {
    st.lastSolved = s.lastSolved;
    st.streak = Math.min(count(s.streak), solvedCount(st));
  }
  st.longest = Math.max(st.streak, Math.min(count(s.longest), solvedCount(st)));
  if (saved.mode === "practice") state.mode = "practice";

  // Today's guesses come back; another day's are no use today.
  const d = saved.daily && typeof saved.daily === "object" ? saved.daily : null;
  if (d && saved.day === today) {
    const round = replay(state.daily.answer, d.guesses);
    if (round) {
      round.entry = tidyEntry(d.entry, round);
      state.daily = round;
      recordDaily(st, today, round);   // a finished word not yet counted is counted now
    }
  }
  const p = saved.practice && typeof saved.practice === "object" ? saved.practice : null;
  if (p && typeof p.answer === "string" && ANSWERS.indexOf(p.answer) >= 0) {
    const round = replay(p.answer, p.guesses);
    if (round) {
      round.entry = tidyEntry(p.entry, round);
      state.practice = round;
    }
  }
  return state;
}

export const rules = {
  LENGTH, TRIES, MOST, PLACE, ELSEWHERE, ABSENT, ANSWERS, EXTRAS, isWord, marksFor, newRound, isWon, isOver,
  typeLetter, rubOut, submit, knowledge, consistent, isDay, dayBefore, dayNumber, dailyWord, pickPractice,
  newStats, solvedCount, playedCount, recordDaily, recordPractice, streakOn, barWidth, replay, roundToSave, tidyState,
};

// ---------------------------------------------------------------- drawing
const ROWS = 26;
const ROW_GUESS = 3;                 // guess k: letters on row 3 + 2k, marks on the row below
const letterCol = (i) => 4 + i * 4;
const PANEL = 27;                    // the counts are drawn from this column to the right edge
const BAR = 15;                      // the longest bar of the chart
const ROW_ABC = 20, ABC_LEFT = 7, ABC_ACROSS = 9;   // the alphabet: three rows of nine
const ROW_SAYS = 24, ROW_BUTTONS = 25;

// The marks and their looks. Every mark is a shape as well as a shade.
const BAR_MARK = "┃", DOT_MARK = "•";
const RIGHT = "#8cc8ff";                        // a pale blue, for "right place"
const NEAR = "rgba(255,255,255,.75)";           // a little less than white, for "elsewhere"
const UNKNOWN = "rgba(255,255,255,.6)";         // alphabet letters not tried yet

let screen = null, rng = null;
let state = null;      // { mode, day, daily, practice, stats }
let view = null;

const today = () => dayStamp(new Date(Date.now()));
const round = () => (state.mode === "practice" ? state.practice : state.daily);

function keep() {
  save(SAVE, { mode: state.mode, day: state.day, daily: roundToSave(state.daily), practice: roundToSave(state.practice), stats: state.stats });
}

// A new day while the game was put away: a new daily word.
function rollOver() {
  const now = today();
  if (state.day === now) return;
  state.day = now;
  state.daily = newRound(dailyWord(now));
}

function newPractice() {
  const avoid = [state.daily.answer];
  if (state.practice) avoid.push(state.practice.answer);
  state.practice = newRound(pickPractice(rng, avoid));
}

// Space or Enter once a word is finished: the next practice word.
function next() {
  state.mode = "practice";
  if (!state.practice || isOver(state.practice)) newPractice();
}

function guess() {
  const r = round();
  const answer = submit(r);
  if (answer === "short") view.says = "five letters first";
  else if (answer === "unknown") view.says = r.entry + " is not in the word list";
  else if (answer === "again") view.says = "you have tried " + r.entry + " already";
  else if (answer === "ok" && isOver(r)) {
    if (state.mode === "daily") recordDaily(state.stats, state.day, r);
    else recordPractice(state.stats, r);
  }
}

function act(name, asked) {
  if (!name || view.paused) return;
  const r = round();
  if (name.indexOf("abc:") === 0) {
    const k = Number(name.slice(4));
    if (k >= 0 && k < 26) {
      view.pick = k;
      if (isOver(r)) view.says = "space for the next word";
      else if (!typeLetter(r, ABC[k])) view.says = "enter guesses, left rubs out";
    }
  } else if (name === "rub") rubOut(r);
  else if (name === "guess") { if (isOver(r)) next(); else guess(); }
  else if (name === "daily") state.mode = "daily";
  else if (name === "practice") {
    if (state.mode !== "practice") next();
    else if (r.guesses.length && !isOver(r) && asked !== "practice") view.confirm = "practice";
    else newPractice();
  }
  keep();
}

function draw() {
  if (!screen) return;
  screen.clear();
  const r = round(), over = isOver(r), won = isWon(r), st = state.stats;
  screen.line(0, "WORD BREAKER", state.mode === "daily" ? "daily word " + state.day : "practice word");
  const where = over ? (won ? "solved in " + r.guesses.length : "not solved") : "try " + (r.guesses.length + 1) + " of " + TRIES;
  screen.line(1, where, "practice " + st.practiceSolved + " of " + st.practicePlayed + " solved", true);

  // The guesses: letters, and the marks under them.
  for (let k = 0; k < TRIES; k++) {
    const row = ROW_GUESS + k * 2, g = r.guesses[k], typing = k === r.guesses.length && !over;
    screen.put(0, row, String(k + 1), !typing);
    for (let i = 0; i < LENGTH; i++) {
      const col = letterCol(i);
      if (g) {
        const m = g.marks[i], letter = g.word[i].toUpperCase();
        screen.put(col, row, letter, m === PLACE ? false : m === ELSEWHERE ? NEAR : true);
        if (m === PLACE) screen.put(col, row + 1, BAR_MARK, RIGHT);
        else if (m === ELSEWHERE) screen.put(col, row + 1, DOT_MARK, NEAR);
      } else if (typing) {
        if (i < r.entry.length) screen.put(col, row, r.entry[i].toUpperCase());
        else screen.put(col, row, "_", true);
      } else screen.put(col, row, "·", true);
    }
  }

  // The counts of daily words, and the chart of tries.
  const right = (row, label, value, look) => { screen.put(PANEL, row, label, look); screen.put(50 - value.length, row, value, look); };
  const days = streakOn(st, state.day), dayWord = (n) => n + (n === 1 ? " day" : " days");
  screen.put(PANEL, 3, "daily words");
  right(4, "solved", solvedCount(st) + " of " + playedCount(st), true);
  right(5, "in a row", dayWord(days), true);
  right(6, "longest run", dayWord(st.longest), true);
  screen.put(PANEL, 8, "tries", true);
  const most = Math.max(st.missed, ...st.tries);
  const todayDone = st.lastPlayed === state.day && isOver(state.daily);
  const todayRow = !todayDone ? -1 : isWon(state.daily) ? state.daily.guesses.length - 1 : TRIES;
  for (let k = 0; k <= TRIES; k++) {
    const value = k < TRIES ? st.tries[k] : st.missed, row = 9 + k;
    const look = k === todayRow ? RIGHT : value ? false : true;
    screen.put(PANEL, row, k < TRIES ? String(k + 1) : "x", k === todayRow ? RIGHT : true);
    screen.put(PANEL + 2, row, "━".repeat(barWidth(value, most, BAR)), look);
    screen.put(50 - String(value).length, row, String(value), look);
  }

  // The alphabet. Letters not in the word are faint and small; letters in
  // it are bright capitals with the same mark as in the guesses.
  const known = knowledge(r);
  for (let k = 0; k < 26; k++) {
    const col = ABC_LEFT + (k % ABC_ACROSS) * 4, row = ROW_ABC + Math.floor(k / ABC_ACROSS), ch = ABC[k], n = known[ch];
    if (n === -1) screen.put(col + 1, row, ch, true);
    else screen.put(col + 1, row, ch.toUpperCase(), n > 0 ? false : UNKNOWN);
    if (n === 2) screen.put(col + 2, row, BAR_MARK, RIGHT);
    else if (n === 1) screen.put(col + 2, row, DOT_MARK, NEAR);
    if (view.showPick && k === view.pick) screen.put(col, row, ">");
    screen.area("abc:" + k, col, row, 4);
  }

  let says = "", dim = true;
  if (view.paused) says = "waiting for you to come back to the desktop";
  else if (view.confirm) { says = "press 2 again to give up this word"; dim = false; }
  else if (view.says) { says = view.says; dim = false; }
  else if (over && state.mode === "daily") says = won ? "solved! a new word tomorrow. space: practice" : "the word was " + r.answer + ". space: practice";
  else if (over) says = (won ? "solved! " : "the word was " + r.answer + ". ") + "space: next word";
  else if (!r.guesses.length && !r.entry.length) says = "type a word, left rubs out, enter guesses";
  if (over && !view.paused && !view.confirm && !view.says) dim = false;
  screen.put(0, ROW_SAYS, says, dim);

  const daily = state.mode === "daily";
  screen.button("daily", 0, ROW_BUTTONS, daily ? "[daily]" : " daily ", !daily);
  screen.button("practice", 8, ROW_BUTTONS, daily ? " practice " : "[practice]", daily);
  screen.button("rub", 31, ROW_BUTTONS, "[rub out]", over || !r.entry.length);
  screen.button("guess", 42, ROW_BUTTONS, over ? "[next] " : "[guess]", !over && r.entry.length < LENGTH);
  screen.flush();
}

export const wordBreaker = {
  id: "word-breaker",
  title: "Word Breaker",
  rows: ROWS,
  rules,

  start(root) {
    rng = fresh();
    state = tidyState(load(SAVE, null), today());
    if (state.mode === "practice" && !state.practice) newPractice();
    view = { says: "", confirm: "", paused: false, held: {}, pick: 0, showPick: false };
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => {
      if (!name || view.paused) return;
      const asked = view.confirm;
      view.confirm = "";
      view.says = "";
      act(name, asked);
      draw();
    });
    // The picker follows the mouse over the alphabet.
    screen.onMove((col, row) => {
      if (col === null || view.paused) return;
      const name = screen.areaAt(col, row);
      if (!name || name.indexOf("abc:") !== 0) return;
      const k = Number(name.slice(4));
      if (k === view.pick && view.showPick) return;
      view.pick = k;
      view.showPick = true;
      draw();
    });
    keep();
    draw();
  },

  stop() {
    if (state && view) keep();
    if (screen) { screen.destroy(); screen = null; }
  },

  // Nothing here runs on its own, so there is nothing to stop: the game is
  // saved and the screen says so.
  pause() {
    if (!screen || view.paused) return;
    view.paused = true;
    view.confirm = "";
    view.held = {};
    keep();
    draw();
  },

  resume() {
    if (!screen || !view.paused) return;
    view.paused = false;
    rollOver();
    keep();
    draw();
  },

  // Letters type. Left rubs out, Enter guesses. Without letter keys: up and
  // down pick a letter of the alphabet, and Space or right adds it. 1 is
  // the daily word and 2 practice (2 again: a new practice word). Once a
  // word is finished, Space or Enter goes on to a practice word.
  //
  // Every key but the arrows counts once until it is let go, so a held
  // letter is typed once.
  key(name) {
    if (!screen || view.paused) return;
    const arrow = name === "left" || name === "right" || name === "up" || name === "down";
    const used = arrow || name === "space" || name === "enter" || name === "1" || name === "2" || (typeof name === "string" && /^[a-z]$/.test(name));
    if (!used) return;                // any other key changes nothing, so nothing is drawn
    if (!arrow) {
      if (view.held[name]) return;
      view.held[name] = true;
    }
    const r = round(), over = isOver(r);
    const asked = view.confirm;
    view.confirm = "";
    view.says = "";
    if (/^[a-z]$/.test(name)) act("abc:" + ABC.indexOf(name), asked);
    else if (name === "left") act("rub", asked);
    else if (name === "enter") act("guess", asked);
    else if (name === "space" || name === "right") {
      if (over) act("guess", asked);
      else if (!view.showPick) { view.showPick = true; view.says = "up and down pick a letter, space adds it"; }
      else act("abc:" + view.pick, asked);
    } else if (name === "up" || name === "down") {
      view.pick = view.showPick ? (view.pick + (name === "up" ? 25 : 1)) % 26 : view.pick;
      view.showPick = true;
    } else if (name === "1") act("daily", asked);
    else if (name === "2") act("practice", asked);
    draw();
  },

  keyUp(name) {
    if (view) delete view.held[name];
  },

  // Nothing moves on its own, so a tick has nothing to do.
  peek: () => ({ state, view, screen, round: state ? round() : null, tick() {} }),
};
