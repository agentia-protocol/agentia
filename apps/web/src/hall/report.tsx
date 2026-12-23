/** What is wrong with a door or a person, for whoever looks after the hall. */
import { useState } from 'react';
import { Button } from '../parts.tsx';

export function ReportForm({ onSend }: { onSend: (text: string) => Promise<void> }) {
  const [text, write] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="reporting"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        void onSend(text).finally(() => setBusy(false));
      }}
    >
      <label>
        What is wrong? You can leave it empty
        <input value={text} maxLength={200} autoFocus autoComplete="off" onChange={(e) => write(e.target.value)} />
      </label>
      <Button type="submit" disabled={busy}>
        Send report
      </Button>
    </form>
  );
}
