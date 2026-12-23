/** The small pieces the page is made of. */
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type FormEvent, type ReactNode } from 'react';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { look?: 'main' | 'plain' | 'quiet' | 'grave' };
export function Button({ look = 'plain', type = 'button', className = '', ...rest }: ButtonProps) {
  return <button type={type} className={`button ${look} ${className}`} {...rest} />;
}

/** A door, with a light on behind it if somebody may come in. */
export function Door({ lit = false, large = false }: { lit?: boolean; large?: boolean }) {
  return (
    <svg className={`door${lit ? ' lit' : ''}${large ? ' large' : ''}`} viewBox="0 0 40 52" aria-hidden="true">
      <path className="frame" d="M2 52V20a18 18 0 0 1 36 0v32z" />
      <path className="light" d="M8 52V20a12 12 0 0 1 24 0v32z" />
      <path className="leaf" d={lit ? 'M8 52V20a12 12 0 0 1 9-11.600V49z' : 'M8 52V20a12 12 0 0 1 24 0v32z'} />
      <circle className="knob" cx={lit ? 14.5 : 27} cy="33" r="1.800" />
    </svg>
  );
}

export function Switch({
  on,
  label,
  disabled,
  onChange,
}: {
  on: boolean;
  label: string;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      className="switch"
      onClick={() => onChange(!on)}
    >
      <span />
    </button>
  );
}

export function Copy({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [said, say] = useState('');
  useEffect(() => {
    if (!said) return;
    const t = setTimeout(() => say(''), 2000);
    return () => clearTimeout(t);
  }, [said]);
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => say('Copied'),
      () => say('Select it, and copy'),
    );
  return (
    <Button onClick={() => void copy()} aria-live="polite">
      {said || label}
    </Button>
  );
}
/** Something to be copied somewhere else. */
export function Given({ text, label }: { text: string; label?: string }) {
  return (
    <div className="given">
      <code tabIndex={0}>{text}</code>
      <Copy text={text} {...(label ? { label } : {})} />
    </div>
  );
}

/** One line to fill in, and a button. */
export function Line(p: {
  label: string;
  button: string;
  busy: boolean;
  onDone: (text: string) => void;
  start?: string;
  placeholder?: string;
  hint?: ReactNode;
  maxLength?: number;
  autoFocus?: boolean;
  autoComplete?: string;
}) {
  const id = useId();
  const [text, write] = useState(p.start ?? '');
  const send = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim()) p.onDone(text.trim());
  };
  return (
    <form className="line" onSubmit={send}>
      <label htmlFor={id}>{p.label}</label>
      <div>
        <input
          id={id}
          value={text}
          onChange={(e) => write(e.target.value)}
          placeholder={p.placeholder}
          maxLength={p.maxLength ?? 2000}
          autoFocus={p.autoFocus}
          autoComplete={p.autoComplete ?? 'off'}
          spellCheck={false}
          aria-describedby={p.hint ? `${id}-hint` : undefined}
        />
        <Button type="submit" look="main" disabled={p.busy || !text.trim()}>
          {p.button}
        </Button>
      </div>
      {p.hint && (
        <p className="hint" id={`${id}-hint`}>
          {p.hint}
        </p>
      )}
    </form>
  );
}

/** Asks first, before something that can't be undone. */
export function Sure({
  title,
  children,
  yes,
  onYes,
  onNo,
}: {
  title: string;
  children: ReactNode;
  yes: string;
  onYes: () => void;
  onNo: () => void;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    box.current?.showModal();
  }, []);
  return (
    <dialog ref={box} aria-labelledby={id} onClose={onNo}>
      <h2 id={id}>{title}</h2>
      <div className="body">{children}</div>
      <div className="row end">
        <Button onClick={onNo} autoFocus>
          Cancel
        </Button>
        <Button look="grave" onClick={onYes}>
          {yes}
        </Button>
      </div>
    </dialog>
  );
}

const words = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
export function ago(at: number, now = Date.now()): string {
  const s = Math.round((at - now) / 1000);
  if (s > -60) return 'just now';
  if (s > -3600) return words.format(Math.round(s / 60), 'minute');
  if (s > -86_400) return words.format(Math.round(s / 3600), 'hour');
  return words.format(Math.round(s / 86_400), 'day');
}
export const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** 90: "1 hour 30 minutes". */
export function lasting(minutes: number): string {
  const [h, m] = [Math.floor(minutes / 60), minutes % 60];
  return [h ? plural(h, 'hour') : '', m ? plural(m, 'minute') : ''].filter(Boolean).join(' ');
}
