// A picture for an entry: its first image, or a drawn stand-in until it has one. An image file dropped on it,
// or chosen with its button, becomes the entry's first image.

import { useRef, useState } from 'react';
import type { CSSProperties, DragEvent } from 'react';
import type { Entity, ImageRef } from '../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../shared/schema.ts';
import { mediaUrl, patchEntity, useEntity } from '../lib/store.ts';
import { asRows, asString, cx } from '../lib/util.ts';
import { Icon } from '../ui/Icon.tsx';
import { openLightbox } from '../ui/Lightbox.tsx';
import { Spinner } from '../ui/Feedback.tsx';
import { imageFiles, uploadImages } from './ImageStrip.tsx';
import { Silhouette, useStandInHue } from './Silhouette.tsx';
import { seed, standInOf } from './standIn.ts';

/** A word in the name of a thing or a place picks the drawing. The first match wins, so the more telling words come first. */
const WORDS: [RegExp, string][] = [
  [/\b(gun|pistol|revolver|rifle|weapon)s?\b/, 'Crosshair'],
  [/\b(knife|knives|blade|sword|dagger)s?\b/, 'Sword'],
  [/\b(axe|hatchet)s?\b/, 'Axe'],
  [/\b(key ?card|badge|pass|permit|licen[cs]e|id)s?\b/, 'IdCard'],
  [/\bkeys?\b/, 'KeyRound'],
  [/\b(letter|e-?mail|mail|envelope|message|telegram)s?\b/, 'Mail'],
  [/\b(photo|photograph|picture|portrait|painting|frame)s?\b/, 'Image'],
  [/\b(camera)s?\b/, 'Camera'],
  [/\b(phone|telephone|handset)s?\b/, 'Smartphone'],
  [/\b(computer|terminal|laptop|console|screen|monitor)s?\b/, 'Monitor'],
  [/\b(server|network|mainframe|database)s?\b/, 'Server'],
  [/\b(disk|drive|chip|tape|cassette|recording)s?\b/, 'HardDrive'],
  [/\b(book|journal|diary|diaries|ledger|notebook|manual)s?\b/, 'BookOpen'],
  [/\b(file|document|report|record|contract|note|page|paper|receipt|ticket|code)s?\b/, 'FileText'],
  [/\bmaps?\b/, 'Map'],
  [/\b(money|cash|coin|credit|wallet|purse)s?\b/, 'Coins'],
  [/\b(ring|gem|jewel|necklace|pendant|locket)s?\b/, 'Gem'],
  [/\b(bottle|drink|wine|whisky|whiskey|glass)\b/, 'Wine'],
  [/\b(coffee|tea|cup|mug)s?\b/, 'Coffee'],
  [/\b(pill|drug|medicine|poison)s?\b/, 'Pill'],
  [/\b(syringe|needle|injection)s?\b/, 'Syringe'],
  [/\b(clock|watch|timer)\b/, 'Watch'],
  [/\b(spectacles|glasses|goggles|monocle)\b/, 'Glasses'],
  [/\b(lamp|torch|flashlight|lantern|candle)s?\b/, 'Flashlight'],
  [/\b(hammer|mallet)s?\b/, 'Hammer'],
  [/\b(tool|wrench|spanner|screwdriver)s?\b/, 'Wrench'],
  [/\b(bag|case|briefcase|suitcase|satchel)s?\b/, 'Briefcase'],
  [/\b(basket)s?\b/, 'ShoppingBasket'],
  [/\b(box|crate|package|parcel|chest)\b/, 'Package'],
  [/\b(coat|cloak|hat|jacket|dress|uniform|clothes|glove)s?\b/, 'Shirt'],
  [/\b(food|cake|bread|meal|pie)s?\b/, 'Cookie'],
  [/\b(flower|rose|bouquet)s?\b/, 'Flower2'],
  [/\b(robot|drone|machine)s?\b/, 'Bot'],
  [/\b(wolf|wolves|dog|hound)s?\b/, 'Dog'],
  [/\bcats?\b/, 'Cat'],
  [/\b(bird|crow|raven)s?\b/, 'Bird'],
  [/\b(car|taxi|van|truck|vehicle)s?\b/, 'Car'],
  [/\b(train|subway|metro|tram|station|platform)s?\b/, 'TrainFront'],
  [/\b(ship|boat|ferry)s?\b/, 'Ship'],
  [/\b(plane|aircraft|airport)s?\b/, 'Plane'],
  [/\b(door|gate|entrance|lobby)s?\b/, 'DoorOpen'],
  [/\b(forest|wood|woods|park|garden|clearing|grove)s?\b/, 'Trees'],
  [/\b(mountain|hill|cliff|cave|tunnel|mine)s?\b/, 'Mountain'],
  [/\b(river|lake|sea|ocean|harbou?r|dock|pier|beach|canal)s?\b/, 'Waves'],
  [/\b(shop|store|market|mall|stall)s?\b/, 'Store'],
  [/\b(bar|pub|club|restaurant|cafe|café|diner|kitchen)s?\b/, 'Utensils'],
  [/\b(hospital|clinic|lab|laboratory|morgue)s?\b/, 'FlaskConical'],
  [/\b(factory|warehouse|plant|depot|yard)s?\b/, 'Factory'],
  [/\b(church|temple|shrine|chapel|cathedral)s?\b/, 'Church'],
  [/\b(school|library|archive|museum|university)s?\b/, 'Library'],
  [/\b(police|prison|jail|cell|court)s?\b/, 'Shield'],
  [/\b(castle|palace|fortress|keep)s?\b/, 'Castle'],
  [/\b(cottage|cabin|house|home|villa|mansion)s?\b/, 'House'],
  [/\b(tower|block|rooftop|roof)s?\b/, 'Building2'],
  [/\b(city|town|village|district|street|alley|square|quarter)s?\b/, 'Building'],
  [/\b(room|bedroom|office|study|hall|corridor|cellar|basement|attic)s?\b/, 'DoorClosed'],
];

/** What a place is, when its name does not say. */
const PLACE_KINDS: Record<string, string> = {
  region: 'Globe', city: 'Building', district: 'Building', building: 'Building2', interior: 'House', room: 'DoorClosed',
  exterior: 'Trees', transit: 'TrainFront', virtual: 'Server',
};

/** What a computer or other interactable is, when its name does not say. */
const USE_KINDS: Record<string, string> = {
  computer: 'Monitor', tablet: 'Tablet', terminal: 'SquareTerminal', 'control-panel': 'SlidersHorizontal', machine: 'Cog', container: 'Package',
  body: 'PersonStanding', scene: 'ScanSearch',
};

/** The drawing that stands in for an entry without an image. */
export function standInIcon(e: Entity): string {
  // Only a thing or a place is named after what it is. A clue or a line of dialogue that mentions a door is not a door.
  const named = e.type === 'items' || e.type === 'locations' || e.type === 'interactables';
  const name = asString(e.name).toLowerCase();
  return (named ? WORDS.find(([word]) => word.test(name))?.[1] : undefined)
    ?? (e.type === 'locations' ? PLACE_KINDS[asString(e.kind)] : e.type === 'interactables' ? USE_KINDS[asString(e.kind)] : undefined)
    ?? COLLECTION_BY_KEY[e.type]?.icon ?? 'Circle';
}

export interface EntityArtProps {
  id: string;
  /** wide for a place, tall for a person, square for a thing. */
  shape?: 'wide' | 'tall' | 'square';
  className?: string;
  /** Leave out the button and the drop, for a picture that is only looked at. */
  fixed?: boolean;
}

export function EntityArt({ id, shape = 'square', className, fixed }: EntityArtProps) {
  const e = useEntity(id);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const own = useStandInHue(id);
  if (!e) return null;

  const def = COLLECTION_BY_KEY[e.type];
  const images = asRows<ImageRef>(e.images).filter((x) => asString(x.src));
  const cover = images[0];
  const name = asString(e.name) || id;
  const n = seed(id);
  // A character without a picture is a drawn figure in the character's own colour.
  const person = !cover && e.type === 'characters';

  const take = async (files: File[]) => {
    if (!files.length || busy) return;
    setBusy(true);
    try {
      const added = await uploadImages(files);
      // The new picture goes first, so it is the one shown.
      if (added.length) await patchEntity(id, { images: [...added, ...images] }).catch(() => undefined);
    } finally { setBusy(false); }
  };
  const drop = fixed ? {} : {
    onDragOver: (ev: DragEvent) => { if (ev.dataTransfer.types.includes('Files')) { ev.preventDefault(); setOver(true); } },
    onDragLeave: () => setOver(false),
    onDrop: (ev: DragEvent) => { const files = imageFiles(ev.dataTransfer); setOver(false); if (files.length) { ev.preventDefault(); ev.stopPropagation(); void take(files); } },
  };

  return (
    <div className={cx('ent-art', `is-${shape}`, !cover && 'is-standin', over && 'is-over', className)} data-hue={person ? 'own' : def?.hue ?? 'slate'} {...drop}
      style={cover ? undefined : { '--art-turn': `${n % 360}deg`, '--art-x': `${20 + (n % 60)}%`, '--art-y': `${15 + ((n >> 3) % 55)}%`, ...(person ? { '--own-h': own } : {}) } as CSSProperties}>
      {cover
        ? <button type="button" className="ent-art-open" aria-label={`Look at the image of ${name}`} onClick={() => openLightbox(images, 0)}><img src={mediaUrl(asString(cover.src))} alt="" loading="lazy" draggable={false} /></button>
        : person
          ? <Silhouette shape={standInOf(e)} />
          : <span className="ent-art-icon" aria-hidden><Icon name={standInIcon(e)} size="xl" /></span>}
      {busy && <span className="ent-art-busy"><Spinner /></span>}
      {!fixed && (
        <>
          <button type="button" className="ent-art-add" aria-label={cover ? `Add another image to ${name}` : `Add an image to ${name}`} title={cover ? 'Add another image' : 'Add an image, or drop one here'} onClick={() => input.current?.click()}><Icon name="ImagePlus" size="sm" /></button>
          <input ref={input} type="file" accept="image/*" multiple hidden onChange={(ev) => { const files = [...(ev.target.files ?? [])]; ev.target.value = ''; void take(files); }} />
        </>
      )}
    </div>
  );
}
