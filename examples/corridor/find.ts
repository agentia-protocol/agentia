/** Finding a door by asking, with no AI in it: it looks for your words in what each world says of itself. */
import type { Door } from './doors.ts';

const IDLE = new Set('a an and any anywhere are around ask at be can chat could door doors find for get go good have hall i in into is it like look looking love me my new nice of on or place please room search see show some somebody someone something somewhere speak speaks take that the there thing to visit want way where which who with world worlds would you'.split(' '));
/** So that `talk` finds `talking`, and `library` finds `libraries`. */
const stem = (w: string) => { const s = w.replace(/(ing|ies|ed|es|s|y|e)$/, ''); return s.length >= 3 ? s : w; };
const wordsOf = (s: string): string[] => s.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const LANGUAGES = 'ar bn cs da de el en es fa fi fr he hi hu id it ja ko nl no pl pt ro ru sv th tr uk ur vi zh'.split(' ');
const called = new Intl.DisplayNames(['en'], { type: 'language' });
const BY_NAME = new Map(LANGUAGES.map((l) => [called.of(l)!.toLowerCase(), l]));

export interface Found { doors: Door[]; /** A language nobody here says they speak. */ missing?: string; /** Nothing matched, or nothing was asked for that a door could match. */ chance: boolean }
/** Up to `most`, the best first. `doors` come in the order of the day, which decides between equals. One you couldn't go into now isn't among them. */
export function find(asked: string, doors: Door[], most = 6): Found {
  const words = wordsOf(asked); const open = words.includes('open'); const speaks = words.map((w) => BY_NAME.get(w)).find(Boolean);
  let from = doors.filter((d) => !d.unmarked && !d.dark && d.world.open && (!open || d.world.access === 'anyone')); let missing: string | undefined;
  if (speaks) { const some = from.filter((d) => d.world.languages?.some((l) => l.toLowerCase().split('-')[0] === speaks)); if (some.length) from = some; else missing = called.of(speaks)!; }
  const wanted = [...new Set(words.filter((w) => !IDLE.has(w) && w !== 'open' && !BY_NAME.has(w)).map(stem))];
  const score = ({ name, world: w }: Door) => {
    const named = new Set(wordsOf(name).map(stem)); const claims = new Set([w.kinds ?? [], w.goodFor ?? []].flat(2).flatMap((k) => k.split('_')).map(stem)); const about = new Set(wordsOf(w.description).map(stem));
    return wanted.reduce((n, x) => n + (named.has(x) ? 5 : 0) + (claims.has(x) ? 3 : 0) + (about.has(x) ? 1 : 0), 0);
  };
  const free = (d: Door) => Number(d.world.access === 'anyone');
  const hits = from.map((d) => ({ d, n: score(d) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n || free(b.d) - free(a.d)).map((x) => x.d);
  // (a language alone is something to go by)
  if (!hits.length && speaks && !missing && !wanted.length) return { doors: from.slice(0, most), chance: false };
  return hits.length ? { doors: hits.slice(0, most), chance: false, ...(missing ? { missing } : {}) } : { doors: from.filter(free).slice(0, most), chance: true, ...(missing ? { missing } : {}) };
}
