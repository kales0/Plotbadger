// Which drawing stands in for a character without a picture, and in which colour. No React, so Node can run it.
// The choice only decides what is drawn. Nothing is written to the entry.

import type { Entity, Hue } from '../../shared/types.ts';
import { asString } from '../lib/util.ts';
import { SILHOUETTE_BY_KEY } from './silhouetteShapes.ts';
import type { SilhouetteKey } from './silhouetteShapes.ts';

/** A number from an id, the same every time, so two stand-ins of one kind do not look identical. */
export function seed(id: string): number {
  let n = 0;
  for (let i = 0; i < id.length; i++) n = (n * 31 + id.charCodeAt(i)) % 3600;
  return n;
}

// ───────────── Words ─────────────

const words = (list: string): string[] => list.split(' ');

/** What a character is when it is not a person. The first list that holds a word wins. */
const BEINGS: [SilhouetteKey, string[]][] = [
  ['wolf', words('wolf wolves werewolf werewolves coyote')],
  ['dog', words('dog dogs hound hounds puppy')],
  ['cat', words('cat cats kitten tomcat lion lioness tiger tigress panther leopard lynx')],
  ['fox', words('fox foxes vixen')],
  ['bear', words('bear bears')],
  ['rabbit', words('rabbit rabbits hare hares bunny')],
  ['mouse', words('mouse mice rat rats')],
  ['horse', words('horse horses pony stallion mare unicorn')],
  ['deer', words('deer stag reindeer elk moose fawn antelope')],
  ['pig', words('pig pigs piglet boar hog')],
  ['owl', words('owl owls')],
  ['crow', words('crow crows raven ravens bird birds magpie hawk eagle falcon sparrow parrot')],
  ['snake', words('snake snakes serpent serpents viper cobra python')],
  ['fish', words('fish shark eel salmon carp')],
  ['frog', words('frog frogs toad toads')],
  ['dragon', words('dragon dragons wyvern')],
  ['alien', words('alien aliens extraterrestrial')],
  ['elf', words('elf elves elven elvish')],
  ['dwarf', words('dwarf dwarves dwarfs')],
  ['orc', words('orc orcs goblin goblins')],
  ['horned', words('demon demons devil imp satyr faun minotaur')],
  ['ghost', words('ghost ghosts phantom spectre specter wraith apparition')],
  ['skeleton', words('skeleton skeletons lich')],
  ['fairy', words('fairy fairies faerie fae pixie sprite')],
  ['giant', words('giant giants troll trolls ogre ogres cyclops')],
  ['cyborg', words('cyborg cyborgs')],
  ['android', words('android androids')],
  ['drone', words('drone drones')],
  ['robot', words('robot robots automaton droid')],
  ['ai', words('ai')],
  ['creature', words('creature monster beast')],
];
const BEING = new Map(BEINGS.flatMap(([key, list]) => list.map((w): [string, SilhouetteKey] => [w, key])));
const MACHINES = new Set<SilhouetteKey>(['cyborg', 'android', 'drone', 'robot', 'ai']);

/** What a person is dressed as, where that says more than man or woman. */
const ROLES = new Map<string, SilhouetteKey>([
  ...words('wizard wizards witch witches sorcerer sorceress mage warlock enchantress magician').map((w): [string, SilhouetteKey] => [w, 'wizard']),
  ...words('knight knights paladin').map((w): [string, SilhouetteKey] => [w, 'knight']),
]);

const FEMALE = new Set(words('woman women female lady girl mother mum mom mama grandmother grandma granny aunt sister daughter wife widow queen princess duchess countess baroness empress maid maiden nun priestess actress waitress heroine mistress madam madame matron bride girlfriend stepmother godmother crone mrs miss ms'));
const MALE = new Set(words('man men male gentleman boy father dad papa grandfather grandpa granddad uncle brother son husband widower king prince duke baron emperor lord monk priest waiter groom boyfriend stepfather godfather mr sir lad fellow guy'));
const YOUNG = new Set(words('child kid baby infant toddler boy girl schoolboy schoolgirl'));
const OLD = new Set(words('old elderly aged ancient elder grandmother grandma granny grandfather grandpa granddad crone'));
/** Of those, the ones that describe: "an old elf" is an elf. */
const AGES = new Set(words('old elderly aged ancient elder'));
/** "An old friend" has been one for long. It does not say how old. */
const LONG_KNOWN = new Set(words('friend friends acquaintance flame rival enemy colleague comrade ally partner classmate schoolmate'));
/** Words that end in "man" and say nothing about who it is. */
const NOT_A_MAN = new Set(words('human shaman german roman norman ottoman talisman superhuman nonhuman'));

const isFemale = (w: string): boolean => FEMALE.has(w) || (w.length > 5 && w.endsWith('woman'));
const isMale = (w: string): boolean => MALE.has(w) || (w.length > 3 && w.endsWith('man') && !w.endsWith('woman') && !NOT_A_MAN.has(w));
const isPerson = (w: string): boolean => isFemale(w) || isMale(w) || YOUNG.has(w) || (OLD.has(w) && !AGES.has(w));

/** Drawings of one kind. A character gets one of them by its id, so two men side by side are not twins. */
const VARIANTS: Record<'man' | 'woman', SilhouetteKey[]> = {
  man: ['man', 'man-suit', 'man-curly'],
  woman: ['woman-long', 'woman-bun', 'woman-bob', 'woman-ponytail'],
};

// ───────────── Reading the text ─────────────

const tokens = (text: string): string[] => text.toLowerCase().replace(/\bartificial intelligences?\b|\ba\.i\./g, 'ai').match(/[a-z][a-z'’-]*/g)?.map((w) => w.replace(/['’]s$/, '')) ?? [];

/** Words that end the opening of a sentence: what follows them is about something else. */
const ENDS = new Set(words('with and or of who whose whom that which in on at by for from to into his her their its a an the is was are were but not no as than'));
const ARTICLES = new Set(['a', 'an', 'the']);
const BECOMES = new Set(words('is was are really secretly actually truly becomes became'));

/**
 * What a text says its subject is: the first words of each sentence ("A patient old wolf who…" gives patient, old, wolf)
 * and what follows "is a". A wolf further on in the sentence ("A girl chased by a wolf") is not the subject.
 */
function subjects(text: string): string[][] {
  const found: string[][] = [];
  const phrase = (list: string[], from: number): void => {
    const got: string[] = [];
    for (let i = from; i < list.length && got.length < 4 && !ENDS.has(list[i]); i++) got.push(list[i]);
    if (got.length) found.push(got);
  };
  for (const sentence of text.split(/[.!?;:\n]+/)) {
    const list = tokens(sentence);
    if (!list.length) continue;
    if (ARTICLES.has(list[0])) phrase(list, 1);
    // "Keeps a cat" and "Hunting wolves" open with what the character does, not with what it is.
    else if (!/(s|ing)$/.test(list[0]) || BEING.has(list[0]) || isPerson(list[0])) phrase(list, 0);
    list.forEach((w, i) => { if (i > 0 && BECOMES.has(w) && ARTICLES.has(list[i + 1])) phrase(list, i + 2); });
  }
  return found;
}

/** "A giant spider" is not a giant: the word counts only where it closes its phrase. */
const beingIn = (phrase: string[]): SilhouetteKey | undefined => {
  for (const [i, w] of phrase.entries()) {
    const key = BEING.get(w);
    if (key && (key !== 'giant' || w !== 'giant' || i === phrase.length - 1)) return key;
  }
  return undefined;
};
const roleIn = (phrase: string[]): SilhouetteKey | undefined => phrase.map((w) => ROLES.get(w)).find(Boolean);

const HOOD = /\b(hood|hooded|cloak|cloaked|cowl)\b/;
const HAT = /\b(hat|fedora|bowler|bonnet|trilby|stetson)\b/;
const BEARD = /\b(beard|bearded)\b/;

const FIELDS_ABOUT_LOOKS = ['summary', 'appearance', 'presentation'];
const NATURES = new Set(['human', 'ai', 'cyborg', 'hybrid', 'creature', 'unknown']);

/** The drawing for a character. Its own choice first, then what its text says it is, then the plain person. */
export function silhouetteFor(e: Entity): SilhouetteKey {
  const chosen = asString(e.standIn);
  if (chosen && SILHOUETTE_BY_KEY[chosen]) return chosen as SilhouetteKey;

  const name = tokens(asString(e.name));
  const nature = asString(e.nature).toLowerCase();
  // A nature the author typed in ("elf", "house robot") says what the character is. The listed ones are handled below.
  const typed = NATURES.has(nature) ? [] : tokens(nature);
  const looks = FIELDS_ABOUT_LOOKS.map((key) => asString(e[key]));
  const about = [...looks, asString(e.body)].map(subjects);
  // The name and a nature the author typed in are short: every word in them counts. Running text is read by its subjects.
  const read = <T>(pick: (phrase: string[]) => T | undefined): T | undefined =>
    pick(name) ?? pick(typed) ?? about.flat().map(pick).find((x) => x !== undefined);

  // What the author set under Nature is not second-guessed: an AI called Raven stays an AI.
  if (nature === 'cyborg') return 'cyborg';
  if (nature === 'ai') {
    const machine = read((p) => p.map((w) => BEING.get(w)).find((k) => k && MACHINES.has(k) && k !== 'ai'));
    return machine ?? 'ai';
  }
  if (nature !== 'human') {
    const named = beingIn(name) ?? beingIn(typed);
    if (named) return named;
    if (nature === 'creature') return about.flat().map(beingIn).find(Boolean) ?? 'creature';
    // The first subject that says what the character is decides: "A girl chased by a wolf" is a girl.
    const first = about.flat().find((p) => p.some((w) => BEING.has(w) || ROLES.has(w) || isPerson(w)));
    const being = first && beingIn(first);
    if (being && first.findIndex((w) => ROLES.has(w) || isPerson(w)) < 0) return being;
  }

  const role = read(roleIn);
  if (role) return role;

  // A person. Clothes that hide the figure say most, then age, then a beard, then man or woman.
  const worn = [asString(e.name), ...looks].join(' \n ').toLowerCase();
  if (HOOD.test(worn)) return 'hooded';
  if (HAT.test(worn)) return 'hat';
  const said = [name, ...about.flat()];
  const any = (is: (w: string) => boolean): boolean => said.some((p) => p.some(is));
  let female = any(isFemale);
  let male = any(isMale);
  if (female === male) {
    // No word for it, or both: the pronouns of the text decide, when one kind outnumbers the other.
    const all = tokens([...looks, asString(e.body)].join(' '));
    const hers = all.filter((w) => w === 'she' || w === 'her' || w === 'hers' || w === 'herself').length;
    const his = all.filter((w) => w === 'he' || w === 'him' || w === 'his' || w === 'himself').length;
    female = hers > his;
    male = his > hers;
  }
  if (said.some((p) => p.some((w, i) => OLD.has(w) && !LONG_KNOWN.has(p[i + 1] ?? '')))) return female ? 'elder-woman' : 'elder';
  if (any((w) => YOUNG.has(w))) return female ? 'girl' : 'child';
  if (!female && BEARD.test(worn)) return 'bearded';
  const kind = female ? VARIANTS.woman : male ? VARIANTS.man : undefined;
  return kind ? kind[seed(e.id) % kind.length] : 'person';
}

const known = new WeakMap<Entity, SilhouetteKey>();

/** `silhouetteFor`, read once per version of an entry: the store makes a new object whenever an entry changes. */
export function standInOf(e: Entity): SilhouetteKey {
  let key = known.get(e);
  if (!key) { key = silhouetteFor(e); known.set(e, key); }
  return key;
}

// ───────────── Colour ─────────────

/** Where on the colour wheel the yellow of items and the green of places lie, in degrees: no figure takes a colour from there. */
const KEPT_FREE: [number, number][] = [[80, 110], [150, 180]];
const FREE = 360 - KEPT_FREE.reduce((n, [from, to]) => n + to - from, 0);
/** The golden ratio's share of the wheel: each step lands as far as it can from the colours already taken. */
const STEP = FREE * 0.381966;

/**
 * Colour number `n` as an angle on the colour wheel, in whole degrees. There is no last colour: every number gets
 * its own, and numbers next to each other are far apart.
 */
export function standInAngle(n: number): number {
  let at = (n * STEP + 250) % FREE;
  for (const [from, to] of KEPT_FREE) if (at >= from) at += to - from;
  return Math.round(at) % 360;
}

/**
 * The order the characters of a project take their colours in: oldest first, so a new character takes the next free
 * colour and nobody else changes theirs.
 */
export function standInOrder(characters: readonly Entity[]): string[] {
  return [...characters]
    .sort((a, b) => asString(a.createdAt).localeCompare(asString(b.createdAt)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((e) => e.id);
}

/** A character's own colour, as an angle on the colour wheel: by its place among the project's characters, or by its id where that is not known. */
export function standInHue(id: string, order?: readonly string[]): number {
  const at = order ? order.indexOf(id) : -1;
  return standInAngle(at >= 0 ? at : seed(id));
}
