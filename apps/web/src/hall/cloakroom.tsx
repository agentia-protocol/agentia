/** Before the hall: what somebody looks like in there. From the hall's wardrobe, or a file of their own. */
import { useEffect, useState } from 'react';
import type { Wardrobe } from './seen.ts';
import type { Outfit } from './stay.ts';

const KEPT = 'hall-look';
/** The page forgets a file when it is closed, and remembers the rest. */
export function kept(): Outfit {
  try {
    const o = JSON.parse(localStorage.getItem(KEPT) ?? '{}') as Outfit;
    return typeof o.wear === 'string' ? { wear: o.wear, colors: o.colors ?? {}, heightMeters: o.heightMeters } : {};
  } catch {
    return {};
  }
}
export const keep = ({ wear, colors, heightMeters }: Outfit) =>
  localStorage.setItem(KEPT, JSON.stringify(wear ? { wear, colors, heightMeters } : {}));

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export function Cloakroom({ has, on, onChange }: { has: Wardrobe; on: Outfit; onChange: (o: Outfit) => void }) {
  const [own, setOwn] = useState(!!on.own);
  const figure = has.figures.find((f) => f.name === on.wear);
  // something that has been taken out of the wardrobe since
  useEffect(() => {
    if (on.wear && !figure) onChange({});
  }, [on.wear, figure, onChange]);
  const pick = (next: Outfit) => {
    setOwn(!!next.own);
    onChange(next);
  };
  const height = on.heightMeters ?? figure?.heightMeters ?? 1.7;
  const choice = (label: string, next: Outfit, chosen: boolean) => (
    <label key={label} className={chosen ? 'chosen' : ''}>
      <input type="radio" name="look" checked={chosen} onChange={() => pick(next)} />
      {label}
    </label>
  );
  return (
    <fieldset className="cloakroom">
      <legend>What do you look like?</legend>
      <div className="choices">
        {choice('Plain', {}, !on.wear && !own)}
        {has.figures.map((f) => choice(capital(f.name), { wear: f.name, colors: {} }, on.wear === f.name))}
        {choice('A file of mine', { own: true, heightMeters: 1.7 }, own)}
      </div>
      {figure && (
        <div className="colors">
          {figure.parts.map((p) => (
            <label key={p.name}>
              <input
                type="color"
                value={on.colors?.[p.name] ?? p.color}
                onChange={(e) => onChange({ ...on, colors: { ...on.colors, [p.name]: e.target.value } })}
              />
              {capital(p.name)}
            </label>
          ))}
        </div>
      )}
      {own && (
        <>
          <label htmlFor="rig">A .glb, .vrm, .fbx or .obj, up to {Math.floor(has.maxBytes / 1e6)} MB</label>
          <input
            id="rig"
            type="file"
            accept=".glb,.vrm,.fbx,.obj"
            required
            onChange={(e) => onChange({ ...on, file: e.target.files?.[0] })}
          />
          <label htmlFor="words">In words, for those who can’t see it</label>
          <input
            id="words"
            value={on.description ?? ''}
            maxLength={200}
            required
            placeholder="A small raccoon in a red scarf"
            autoComplete="off"
            onChange={(e) => onChange({ ...on, description: e.target.value })}
          />
          <p className="aside">
            Everybody sees its shape, in one color. Its pictures, bones and names are thrown away, and the shape goes
            when you leave.
          </p>
        </>
      )}
      {(figure || own) && (
        <label className="height">
          How tall
          <input
            type="range"
            min={has.heightMeters.min}
            max={has.heightMeters.max}
            step={0.05}
            value={height}
            onChange={(e) => onChange({ ...on, heightMeters: Number(e.target.value) })}
          />
          <output>{height.toFixed(2)} m</output>
        </label>
      )}
    </fieldset>
  );
}
