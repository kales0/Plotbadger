// The drawings that stand in for a character without a picture. Data only: no React, so Node can read it.
// Every drawing is on one 100 × 120 box. People and humanoids are busts whose shoulders run off the bottom edge.
// The keys are also the choices of the `standIn` field of a character in shared/schema.ts; silhouette.selftest.ts
// checks that the two lists agree.

export interface SilhouettePart {
  /** SVG path data. A filled part may hold several outlines: each starts with a capital M and is filled on its own. */
  d: string;
  /** A line of this width with round ends, in place of a filled outline. */
  width?: number;
  /** Drawn a second time mirrored on the vertical centre line. */
  pair?: boolean;
  /** `cut` is taken out of the drawing; `over` is filled on top of what was cut. */
  layer?: 'cut' | 'over';
}

export interface SilhouetteShape {
  key: string;
  label: string;
  parts: readonly SilhouettePart[];
}

export const SILHOUETTE_BOX = { width: 100, height: 120 } as const;

const fill = (d: string): SilhouettePart => ({ d });
const pair = (d: string): SilhouettePart => ({ d, pair: true });
const line = (width: number, d: string): SilhouettePart => ({ d, width });
const linePair = (width: number, d: string): SilhouettePart => ({ d, width, pair: true });
const hole = (d: string): SilhouettePart => ({ d, layer: 'cut' });
const holePair = (d: string): SilhouettePart => ({ d, layer: 'cut', pair: true });
const slit = (width: number, d: string): SilhouettePart => ({ d, width, layer: 'cut' });
const slitPair = (width: number, d: string): SilhouettePart => ({ d, width, layer: 'cut', pair: true });
const dot = (d: string): SilhouettePart => ({ d, layer: 'over' });
const dotPair = (d: string): SilhouettePart => ({ d, layer: 'over', pair: true });

/** An ellipse as path data. */
const oval = (cx: number, cy: number, rx: number, ry: number = rx): string =>
  `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0Z`;

// ── Shared pieces. Each is the left half of something symmetric and is drawn with `pair`. ──
const HEAD = 'M50.5 20C39.5 20 33 28.5 33 40C33 52 40.5 61 50.5 61Z';
const SHOULDERS = 'M50.5 50H43V67C43 72 37 75 29 77.5C17 81 8.5 88 7 120H50.5Z';
const MAN_HEAD = 'M50.5 18.5C40 18.5 32.5 25.5 32.5 37V44C32.5 54.5 41 62 50.5 62Z';
const MAN_SHOULDERS = 'M50.5 50H41.5V66C41.5 71.5 36 74 27 76.5C13 80.5 4.5 87.5 3 120H50.5Z';
const WOMAN_HEAD = 'M50.5 22C41 22 35.5 29.5 35.5 40C35.5 51 42 60 50.5 60Z';
const WOMAN_SHOULDERS = 'M50.5 50H44.5V68C44.5 73 41 75.5 35.5 78C24 83 16.5 91 15 120H50.5Z';
const EAR = oval(32, 43, 2.8, 5);

export const SILHOUETTES = [
  // ───────────── People ─────────────
  { key: 'person', label: 'Person', parts: [pair(HEAD), pair(SHOULDERS)] },
  { key: 'man', label: 'Man', parts: [
    pair(MAN_HEAD), pair(EAR), pair(MAN_SHOULDERS),
    fill('M33 34C31 21 41 14.5 52 15.5C62 16 69.5 22.5 68 34C64 27 58 24.5 50 25C43 25.5 37 28 33 34Z'),
  ] },
  { key: 'man-suit', label: 'Man in a suit', parts: [
    pair(MAN_HEAD), pair(EAR), pair(MAN_SHOULDERS),
    fill('M32.5 36C30.5 24 38 15 50 14.5C57 12 66 15.5 69 24C70 28 69 32 67.5 36C64 28 57 25 49 25.5C41 26 36 29 32.5 36Z'),
    hole('M42.5 70L50 91L57.5 70Z'),
    dot('M47.5 72.5H52.5L51.6 77L53.6 88L50 92L46.4 88L48.4 77Z'),
  ] },
  { key: 'man-curly', label: 'Man with curly hair', parts: [
    pair(MAN_HEAD), pair(MAN_SHOULDERS),
    fill(oval(50, 35, 17)),
    pair(oval(32.5, 42, 5.5)), pair(oval(32.5, 33.5, 6.5)), pair(oval(36, 25, 7)), pair(oval(43, 19.5, 7)), fill(oval(50, 18, 7)),
  ] },
  { key: 'bearded', label: 'Bearded man', parts: [
    pair(MAN_HEAD), pair(EAR), pair(MAN_SHOULDERS),
    fill('M33 34C31 21 41 14.5 52 15.5C62 16 69.5 22.5 68 34C64 27 58 24.5 50 25C43 25.5 37 28 33 34Z'),
    pair('M50.5 42H32C30 50 30.5 60 34 68C38 78 44 86 50.5 90Z'),
    slitPair(2, 'M35.5 71.5C39 79.5 44.5 86.5 50.3 90.5'),
  ] },
  { key: 'woman-long', label: 'Woman with long hair', parts: [
    pair(WOMAN_HEAD), pair(WOMAN_SHOULDERS),
    pair('M50.5 16.5C38 16.5 29.5 25.5 29.5 38.5C29.5 50 29.5 57 27.5 63.5C26 68 24 71 20.5 73.5C27 75.5 33.5 74 38.5 69.5C39.5 66 40 63 40.5 59.5L50.5 59.5Z'),
  ] },
  { key: 'woman-bun', label: 'Woman with a bun', parts: [
    pair(WOMAN_HEAD), pair(WOMAN_SHOULDERS),
    pair('M50.5 19.5C39.5 19.5 33.5 28 33.5 39.5C33.5 44 34 47 35 50L50.5 45Z'),
    fill(oval(50, 14, 8.5, 7.5)),
  ] },
  { key: 'woman-bob', label: 'Woman with short hair', parts: [
    pair(WOMAN_HEAD), pair(WOMAN_SHOULDERS),
    pair('M50.5 17C37 17 28.5 26.5 28.5 40C28.5 48 28.5 55 27 61.5C32 63.5 38 62.5 41.5 59L50.5 50Z'),
  ] },
  { key: 'woman-ponytail', label: 'Woman with a ponytail', parts: [
    pair(WOMAN_HEAD), pair(WOMAN_SHOULDERS),
    pair('M50.5 19.5C39.5 19.5 33.5 28 33.5 39.5C33.5 44 34 47 35 50L50.5 45Z'),
    fill('M60 21C69 15 80 20 81 32C82 43 76 50 77 62C70 57 67.5 49 68.5 40C69 34 66 29 60 27Z'),
  ] },
  { key: 'child', label: 'Child', parts: [
    fill(oval(50, 56, 18.5, 18)), pair(oval(31.5, 58, 2.6, 4.2)),
    pair('M50.5 68H46V79C46 83 43 85 38 87C30 90 25 96 24 120H50.5Z'),
    fill('M49 40C45.5 34 48.5 29 54.5 30C51.5 32.5 52 36 54 39Z'),
  ] },
  { key: 'girl', label: 'Girl', parts: [
    fill(oval(50, 56, 18.5, 18)),
    pair('M50.5 68H46V79C46 83 43 85 38 87C30 90 25 96 24 120H50.5Z'),
    pair('M33 50C27 44 20 46 18.5 53C17 60 20 67 25 70C27 64 30 58 33.5 55Z'),
  ] },
  { key: 'elder', label: 'Elder', parts: [
    fill('M6 120C6 97 11 79 24 69C30 64 37 60.5 44 60.5C51 60.5 57.5 63 63 67C68 70.5 74 71 79 68.5L83 73C79 78.5 74.5 81 71.5 85C69.5 95 70 108 70 120Z'),
    fill('M44 32C34.5 32 29 39.5 29 50C29 62 35.5 71 44 71C52.5 71 59 62 59 50C59 39.5 53.5 32 44 32Z'),
    fill(`${oval(29.8, 57, 4.8, 7)}${oval(58.2, 57, 4.8, 7)}`),
    fill(oval(85, 64.5, 6, 5.4)), line(4.6, 'M85 68V120'),
    slit(2, 'M33 64.5C35.5 69 39.5 71.8 44 71.8C48.5 71.8 52.5 69 55 64.5'),
  ] },
  { key: 'elder-woman', label: 'Elder woman', parts: [
    pair('M50.5 28C41 28 35.5 35.5 35.5 46C35.5 57 42 66 50.5 66Z'),
    pair(oval(34.5, 46, 5.5)), pair(oval(35.5, 37, 6.5)), pair(oval(40, 29.5, 7)), pair(oval(46.5, 25.5, 7)),
    fill(oval(50, 36, 14)),
    pair('M50.5 56H44V70C42 74 37 76 31 78.5C19 83 12 92 11 120H50.5Z'),
    slitPair(1.8, 'M40 76L50 96'),
  ] },
  { key: 'hooded', label: 'Hooded figure', parts: [
    pair('M50.5 12C40 14 31 24 28 38C26 48 27 58 24 66C21 73 13 78 9 88C6 96 5 108 5 120H50.5Z'),
    hole('M50 26C41 26 37 34 37 44C37 54 42 62 50 64C58 62 63 54 63 44C63 34 59 26 50 26Z'),
    slit(1.6, 'M50 72V120'),
  ] },
  { key: 'hat', label: 'Figure in a hat', parts: [
    pair(HEAD), pair(SHOULDERS),
    fill('M35 28C35 17 40 11 46 12.5C48.5 13.2 51.5 13.2 54 12.5C60 11 65 17 65 28Z'),
    fill(oval(50, 29, 27, 5.5)),
    slit(2.2, 'M35.5 23.5C44 26 56 26 64.5 23.5'),
    pair('M43 60L35.5 57L32 76L43 79Z'),
  ] },

  // ───────────── Fantasy ─────────────
  { key: 'elf', label: 'Elf', parts: [
    pair(WOMAN_HEAD), pair(WOMAN_SHOULDERS),
    pair('M50.5 19.5C39.5 19.5 33.5 28 33.5 39.5C33.5 44 34 47 35 50L50.5 45Z'),
    pair('M36 37L17 28C20.5 38.5 27.5 45.5 36.5 48.5Z'),
  ] },
  { key: 'dwarf', label: 'Dwarf', parts: [
    pair('M50.5 18C38 18 30 27 29 40H50.5Z'), fill('M27 39H73V46H27Z'), fill(oval(50, 17.5, 3.2)),
    pair('M50.5 50H31C29 60 30 72 35 84C39 93 44 100 47 106L50.5 99Z'),
    pair('M50.5 70H36C24 72 10 78 5 90C3 98 2.5 110 2.5 120H50.5Z'),
    slitPair(2.4, 'M32 75C34 86 40 97 47 106L50.3 99'),
    hole('M33 47.5H67V52.5H33Z'), dot('M47.5 46H52.5V56H47.5Z'),
  ] },
  { key: 'orc', label: 'Orc', parts: [
    pair('M50.5 19C41 19 35 25 34 34L31.5 50C31 58 39 65 50.5 65Z'),
    pair('M34 38L19 34C22 41 27 46 33 48.5Z'),
    pair('M50.5 50H38C36 59 28 65 18 68C8 71 2 80 0 96V120H50.5Z'),
    holePair('M39.5 58.5C38.5 53.5 39 49.5 41.5 46C43.5 49.5 44.5 54 44 58.5Z'),
    slit(1.6, 'M39.5 58.5C46 60 54 60 60.5 58.5'),
  ] },
  { key: 'horned', label: 'Horned figure', parts: [
    pair(HEAD), pair(SHOULDERS),
    pair('M38 28C31 26 26 19 27 6C31.5 12 37.5 16 45 19Z'),
  ] },
  { key: 'wizard', label: 'Wizard', parts: [
    pair(HEAD), pair(WOMAN_SHOULDERS),
    fill('M33 35C36 23 42 13 50 7C55 3.5 62 2.5 68 5C62 6 58 10 57 16C58 23 62 29 67 35Z'),
    fill(oval(50, 35, 28, 5.5)),
    pair('M50.5 46H35.5C34.5 60 39 78 50.5 94Z'),
    slitPair(1.8, 'M38 69C40.5 79 45 87 50 93.5'),
  ] },
  { key: 'knight', label: 'Knight', parts: [
    pair('M50.5 16C40 16 32.5 23.5 32.5 34V52C32.5 57 40 63 50.5 64Z'),
    fill('M50 18C52 9 62 5 72 9C80 12 84 20 82 29C78 22 72 18 65 18C59 18 54 20 50 23Z'),
    pair('M50.5 58H42V66C36 68 30 69 24 71C12 74 4 82 3 96V120H50.5Z'),
    holePair('M35.5 36H47.5V40.5H35.5Z'), slit(2.4, 'M50 37V57'),
    slitPair(1.8, 'M27 72C24 81 24 91 26 100'),
  ] },
  { key: 'ghost', label: 'Ghost', parts: [
    pair('M50.5 12C33 12 22 26 22 46V99C22 104 26.5 104.5 29.5 100.5C32.5 96.5 37 96.5 40 100.5C43 104.5 47.5 104.5 50.5 100.5Z'),
    pair('M24 56C16 54 11 58 8 64C13 64 18 66 24 70Z'),
    holePair(oval(41.5, 44, 4, 6)), hole(oval(50, 61, 3.5, 5)),
  ] },
  { key: 'skeleton', label: 'Skeleton', parts: [
    fill(oval(50, 36, 19, 18)),
    fill('M38 46H62V60C62 63.3 59.3 66 56 66H44C40.7 66 38 63.3 38 60Z'),
    holePair(oval(42, 38, 5.5, 6)), hole('M50 45L47 52H53Z'),
    slit(1.2, 'M40.5 58H59.5M44 58V66M48 58V66M52 58V66M56 58V66'),
    fill(`${oval(50, 70.5, 3.6, 2.2)}${oval(50, 76, 3.6, 2.2)}${oval(50, 81.5, 3.6, 2.2)}`),
    line(4.5, 'M50 86V120'),
    linePair(4, 'M47 86C40 83.5 28 85 18 91'),
    linePair(3.6, 'M46.5 95C38 93 28 96 24 104'), linePair(3.6, 'M46.5 104C39 102 31 105 28 112'), linePair(3.6, 'M46.5 113C41 111.5 36 113.5 33 119'),
    pair(oval(16, 92, 4.5)),
  ] },
  { key: 'fairy', label: 'Fairy', parts: [
    pair('M43 74C32 58 16 42 3 40C0 56 8 72 26 80C32 82.5 38 81 43 78Z'),
    pair('M41 82C29 85 17 93 12 106C23 108 35 100 43 90Z'),
    pair(WOMAN_HEAD),
    pair('M50.5 19.5C39.5 19.5 33.5 28 33.5 39.5C33.5 44 34 47 35 50L50.5 45Z'),
    fill(oval(50, 14, 7.5, 7)),
    pair('M36 38L25 31C27 39 31 44 36.5 46Z'),
    pair('M50.5 52H45.5V68C45.5 72 43 74 39 76C31 79.5 27 86 26 120H50.5Z'),
    slitPair(1.8, 'M45.5 70C45 73 43 74.5 39 76C31 79.5 27 86 26 120'),
  ] },
  { key: 'giant', label: 'Giant', parts: [
    pair('M50.5 19.5C44.5 19.5 41 23.5 41 29.5V33C39 35 38 38 38 41.5C38 47 42 51 47 51.5H50.5Z'),
    pair(oval(40, 34, 2.6, 3.8)),
    pair('M50.5 44H41C40 49 37 52.5 31 56C19 62.5 6 69 -4 76V120H50.5Z'),
    slitPair(1.8, 'M43.5 31.5L48 33.8'),
    slitPair(2, 'M21 88C24 98 24.5 109 22.5 120'),
  ] },

  // ───────────── Machines ─────────────
  { key: 'android', label: 'Android', parts: [
    pair(HEAD), pair(SHOULDERS), pair(oval(33, 42, 4.4)),
    holePair(oval(33, 42, 1.8)),
    slit(1.4, 'M50 20V34'), slit(1.6, 'M43 64.5H57M43 69H57'),
    slit(1.6, 'M28 96C38 101 62 101 72 96'),
    hole(`${oval(50, 108, 5)}${oval(50, 108, 2.6)}`),
  ] },
  { key: 'robot', label: 'Robot', parts: [
    fill('M34 24H66C69.3 24 72 26.7 72 30V52C72 55.3 69.3 58 66 58H34C30.7 58 28 55.3 28 52V30C28 26.7 30.7 24 34 24Z'),
    line(3, 'M50 24V13'), fill(oval(50, 10.5, 4.2)),
    pair('M22 35H29V47H22Z'),
    fill('M44 57H56V67H44Z'),
    fill('M18 66H82C86.4 66 90 69.6 90 74V120H10V74C10 69.6 13.6 66 18 66Z'),
    holePair(oval(40, 37.5, 5)), slit(2.4, 'M41 49.5H59'),
    slit(1.8, 'M36 80H64V98H36Z'), hole(`${oval(43, 89, 2.4)}${oval(57, 89, 2.4)}`),
  ] },
  { key: 'drone', label: 'Round robot', parts: [
    fill(oval(50, 62, 27)),
    line(3, 'M50 36V22'), fill(oval(50, 19.5, 3.8)),
    linePair(4, 'M26 52L12 44'), pair(oval(11, 42, 10.5, 2.6)),
    hole(oval(50, 62, 13)), dot(oval(50, 62, 7.5)),
  ] },
  { key: 'ai', label: 'AI presence', parts: [
    fill(oval(50, 60, 9)),
    line(3.4, 'M32.1 53.5A19 19 0 0 1 67.9 53.5'), line(3.4, 'M67.9 66.5A19 19 0 0 1 32.1 66.5'),
    line(3.4, 'M39.1 90.1A32 32 0 0 1 39.1 29.9'), line(3.4, 'M60.9 29.9A32 32 0 0 1 60.9 90.1'),
    fill(oval(50, 28, 5)), fill(oval(50, 92, 5)),
  ] },
  { key: 'cyborg', label: 'Cyborg', parts: [
    pair(MAN_HEAD), pair(MAN_SHOULDERS), fill(EAR),
    fill('M32.5 36C31 24 39 16 50 16V25C42 25.5 36 29 32.5 36Z'),
    fill('M66 34H71.5V50H66Z'), line(2.4, 'M69 34V23'), fill(oval(69, 21, 2.8)),
    hole(oval(58.5, 40, 5.5)), dot(oval(58.5, 40, 2.4)),
    slit(1.5, 'M50 18.5V35L47.5 43L52 62'),
    slit(1.5, 'M53.5 63V70M57 62V70'),
    slit(1.6, 'M62 77C71 79 79 84 83 93'), hole(oval(72, 92, 2)),
  ] },

  // ───────────── Animals and other creatures ─────────────
  { key: 'wolf', label: 'Wolf', parts: [
    pair('M50.5 31C47 31 44.5 31 42.5 31.5L35.5 10.5C34.8 8.8 32.6 9 32.3 10.8L29 35L21 47.5L27.5 50L30 58.5C35 63 40 70 43.5 77C45 80.5 47.5 82 50.5 82Z'),
    pair('M50.5 70L31 58L18.5 69.5L24.5 72L13 85.5L20 87.5C11 95 5.5 106 4.5 120H50.5Z'),
    slitPair(2, 'M30.5 59.5C35.5 64 40 70.5 43.5 77.5C45.2 80.8 47.5 82.6 50.4 82.8'),
    holePair('M35.5 44.5L45.5 49.5C44.5 52 42 53 39.5 52C37 51 35.8 48 35.5 44.5Z'),
    hole(oval(50, 77.5, 3.4, 2.4)),
  ] },
  { key: 'dog', label: 'Dog', parts: [
    pair('M50.5 24C40 24 33 31 33 42C33 50 36 55 40 59C42 63 46 66 50.5 66Z'),
    pair('M38 27C29 24 22 29 20 37C18 46 20 56 26 63C30 58 33 50 34 40Z'),
    pair('M50.5 60H40C39 72 32 80 26 90C22 98 21 108 21 120H50.5Z'),
    slit(3, 'M38.5 74C44 77.5 56 77.5 61.5 74'), hole(oval(50, 83, 3.2)),
    hole(oval(50, 56.5, 4, 2.8)),
  ] },
  { key: 'cat', label: 'Cat', parts: [
    pair('M50.5 29C46 29 43 29.5 40.5 30.5L30 15C29 13.5 27 14 27 16L27.5 36C25 41 24.5 46 26 51C28.5 59 38 64 50.5 64Z'),
    pair('M50.5 58H42C40 70 33 78 29 90C26 100 25.5 110 25.5 120H50.5Z'),
    line(6.5, 'M72 117C85 114 90 100 82 91'),
    linePair(1.2, 'M31 50L15 47M31 54L16 57'),
  ] },
  { key: 'fox', label: 'Fox', parts: [
    pair('M50.5 34C46 34 43 34.5 41 35.5L27 10C26 8.5 24 9 24 11L24.5 37C21 40 17 44 13 46C19 50 24 53 28 57C34 66 42 76 50.5 80Z'),
    pair('M50.5 70H40C38 82 31 90 28 100C26 108 26 114 26 120H50.5Z'),
    fill('M70 120C70 104 78 92 90 90C97 89 99 96 96 102C100 108 98 116 94 120Z'),
    holePair('M19 47.5C24 50 28 54 31 58C36 65 42 73 49 77.5C44 68 40 58 38 50C32 50 25 49.5 19 47.5Z'),
    slit(2, 'M79 97C84 101 90 102 96.5 100'),
  ] },
  { key: 'bear', label: 'Bear', parts: [
    fill(oval(50, 44, 23, 21)), pair(oval(30, 26, 8.5)),
    pair('M50.5 58H36C26 62 10 68 5 84C3 94 2.5 108 2.5 120H50.5Z'),
    holePair(oval(30, 26, 3.8)),
    hole(oval(50, 54, 9.5, 7.5)), dot(oval(50, 50.5, 4, 2.8)),
  ] },
  { key: 'rabbit', label: 'Rabbit', parts: [
    fill(oval(50, 58, 17, 15.5)),
    pair('M44 46C38 40 33 24 36 12C37 7.5 42 7.5 43.5 12C46 22 47.5 36 48.5 45Z'),
    pair('M50.5 68H42C40 78 33 84 30 94C28 102 27.5 112 27.5 120H50.5Z'),
    slitPair(2.4, 'M40.2 17C39.8 26 41.5 35 44 41'),
  ] },
  { key: 'mouse', label: 'Mouse', parts: [
    pair(oval(28, 34, 14)),
    pair('M50.5 30C39 30 31 38 31 48C31 58 42 68 50.5 74Z'),
    pair('M50.5 68H44C42 80 36 86 33 96C31 104 31 112 31 120H50.5Z'),
    holePair(oval(28, 34, 8)),
    linePair(1.2, 'M45 65L28 61M45 68L29 72'),
    line(2.6, 'M68 116C80 116 88 108 86 98C85 92 78 92 78 98'),
  ] },
  { key: 'horse', label: 'Horse', parts: [
    fill('M53 20L55 6C55.5 4 57.5 4 58.5 6L63 17C72 22 82 34 88 50C94 66 98 84 100 100V120H36C40 108 44 96 45 86C45.5 80 44 76 41 73C37 76 31 78 26 78C22 82 16 82 13.5 78C11 74 10.5 68 13 63C18 52 28 40 38 30C43 25 48 22 53 20Z'),
    fill('M62 15L70 12L72 20L79 19L80 28L87 29L87 38L94 41L93 50L99 54L97 63L100 66V90L88 50Z'),
    hole(oval(40, 37, 2.2)),
  ] },
  { key: 'deer', label: 'Deer', parts: [
    pair('M50.5 40C44 40 40 44 39 50C38 58 42 70 46 76C47.5 78.5 49 79.5 50.5 79.5Z'),
    pair('M40 48C33 42 25 40 19 42C22 49 30 53 39.5 53Z'),
    linePair(3.6, 'M44 41C40 32 34 26 30 14'), linePair(3.2, 'M38.5 30C34 28 28 28 24 24'), linePair(3.2, 'M41.5 35C42.5 28 43 22 42 16'),
    pair('M50.5 70H43C41 84 36 94 33 104C31 110 30.5 116 30.5 120H50.5Z'),
  ] },
  { key: 'pig', label: 'Pig', parts: [
    fill(oval(50, 50, 24, 21)),
    pair('M33 39C27 34 22 27 21.5 19.5C29 19.5 38 23 44.5 29Z'),
    pair('M50.5 66H34C22 70 12 78 9 92C7.5 102 7.5 112 7.5 120H50.5Z'),
    hole(`${oval(50, 56, 10.5, 7.5)}${oval(50, 56, 8, 5.2)}${oval(46.5, 56, 1.5, 2.2)}${oval(53.5, 56, 1.5, 2.2)}`),
  ] },
  { key: 'crow', label: 'Crow', parts: [
    fill('M4 37L22 26C24 20.5 30 18 36 19C43 20 48 25 50 32C60 38 72 50 80 64L98 98L88 99L76 84C70 90 60 94 50 93C36 92 26 80 24 64C23 56 23 49 23.5 43L4 38.5Z'),
    line(2.6, 'M50 92V106M58 91V106'), line(4, 'M30 108H86'),
    hole(oval(31, 29, 1.8)), slit(1.5, 'M40 50C52 54 66 68 74 82'),
  ] },
  { key: 'owl', label: 'Owl', parts: [
    pair('M50.5 22C44 22 40 24 36 23L28 14C27 20 26 26 27 32C23 42 22 54 23 66C24 84 36 98 50.5 98Z'),
    line(4, 'M20 102H80'),
    holePair(oval(40.5, 42, 9)), dotPair(oval(40.5, 42, 4.2)),
    hole('M50 48L46.5 54L50 61L53.5 54Z'),
    slitPair(1.6, 'M30 58C29 72 34 86 44 94'),
  ] },
  { key: 'snake', label: 'Snake', parts: [
    line(9, oval(50, 100, 30, 10)), line(9, oval(50, 87, 21, 8)),
    line(9, 'M52 80C36 75 34 60 46 54C58 48 62 40 54 31'),
    fill('M58 31C58 24 50 21 43 23C37 25 32 28 31 31C36 34.5 44 37 50 37C55 37 58 35 58 31Z'),
    line(1.3, 'M31 31L24 30M24 30L20 27M24 30L20 33'),
    hole(oval(46, 28, 1.6)),
  ] },
  { key: 'fish', label: 'Fish', parts: [
    fill('M10 62C22 44 46 38 66 48C72 51 77 56 80 60L95 44C98 54 98 70 95 80L80 64C77 68 72 73 66 76C46 86 22 80 10 62Z'),
    fill('M40 44C46 32 58 30 66 36L62 48Z'), fill('M44 80L52 92L58 78Z'),
    hole(oval(24, 58, 3)), slit(1.6, 'M34 50C38 56 38 68 34 74'),
  ] },
  { key: 'frog', label: 'Frog', parts: [
    pair(oval(34, 40, 10)),
    pair('M50.5 40C40 40 30 42 24 50C14 58 10 72 12 86C13 96 22 102 34 102H50.5Z'),
    pair(oval(16, 90, 12, 15)),
    pair('M34 96C30 102 26 108 20 110H42C42 104 40 100 38 96Z'),
    holePair(oval(34, 40, 5)), dotPair(oval(34, 40, 2.2)),
    slit(1.6, 'M27 63C37 71 63 71 73 63'),
  ] },
  { key: 'dragon', label: 'Dragon', parts: [
    fill('M8 52C8 47 12 44 17 44L22 40C28 40 32 36 38 32L44 26L72 8L60 30L84 24L66 42C76 52 82 66 82 82C82 96 78 108 76 120H38C42 108 46 96 46 86C46 78 42 72 36 68L18 64C12 63 8 58 8 52Z'),
    fill('M72 48L84 46L78 58ZM80 62L92 64L83 74ZM82 80L94 86L82 92ZM80 98L90 106L78 108Z'),
    hole('M35 41L44 37.5L42 43.5Z'), slit(1.5, 'M10 55C20 58 28 58 36 54'),
  ] },
  { key: 'alien', label: 'Alien', parts: [
    pair('M50.5 14C36 14 26 25 26 39C26 52 38 66 50.5 70Z'),
    pair('M50.5 62H46.5V76C46.5 80 44 82 40 84C30 88 25 96 24 120H50.5Z'),
    holePair('M31.5 42C33 36.5 39 36 45.5 41.5C45 48.5 39.5 52 35 50.5C32.5 49.5 31 46 31.5 42Z'),
  ] },
  { key: 'creature', label: 'Creature', parts: [
    pair('M50.5 30C36 30 24 40 22 56C20 68 20 84 20 96C20 104 26 106 30 102C34 98 38 100 40 104C43 108 47 108 50.5 104Z'),
    pair('M36 35C32 28 30 22 31 15C36 19 40 24 44 31Z'),
    pair('M22 62C14 62 9 68 8 76C13 76 18 76 22 78Z'),
    hole(oval(50, 54, 10)), dot(oval(50, 56, 4.5)),
    hole('M38 76H62C62 82 57 86 50 86C43 86 38 82 38 76Z'),
    dot('M42 76L44.5 81L47 76ZM53 76L55.5 81L58 76Z'),
  ] },
] as const satisfies readonly SilhouetteShape[];

export type SilhouetteKey = (typeof SILHOUETTES)[number]['key'];

export const SILHOUETTE_BY_KEY: Readonly<Record<string, SilhouetteShape>> = Object.fromEntries(SILHOUETTES.map((s) => [s.key, s]));

/** One thing to draw: a filled outline, or a line of `width` when it has one. `flip` mirrors it on the centre line. */
export interface SilhouetteStroke { d: string; width?: number; flip?: boolean }

export interface SilhouetteDrawing { body: SilhouetteStroke[]; cut: SilhouetteStroke[]; over: SilhouetteStroke[] }

const drawings = new Map<string, SilhouetteDrawing>();

/** A drawing laid out for the page: the body, what is cut out of it, and what is filled on top of the cuts. */
export function drawingOf(key: string): SilhouetteDrawing {
  // A key that is no drawing gets the plain person.
  const shape = SILHOUETTE_BY_KEY[key] ?? SILHOUETTE_BY_KEY.person;
  const known = drawings.get(shape.key);
  if (known) return known;
  const made: SilhouetteDrawing = { body: [], cut: [], over: [] };
  for (const part of shape.parts) {
    const into = part.layer === 'cut' ? made.cut : part.layer === 'over' ? made.over : made.body;
    // Outlines that overlap are filled one by one, so the direction they were drawn in never leaves a gap. A cut keeps
    // its outlines together: one inside another is how a ring is cut.
    const outlines = part.layer === 'cut' || part.width ? [part.d] : part.d.split(/(?=M)/);
    for (const d of outlines) {
      into.push({ d, width: part.width });
      if (part.pair) into.push({ d, width: part.width, flip: true });
    }
  }
  drawings.set(shape.key, made);
  return made;
}

/** The transform that mirrors a part on the vertical centre line. */
export const SILHOUETTE_FLIP = `matrix(-1 0 0 1 ${SILHOUETTE_BOX.width} 0)`;
