import { useEffect, useState } from 'react';

export type ReadRequest = (thread: string, turn: string | null) => Promise<string | null>;

export function RequestExcerpt({ thread, turn = null, read, label }: { thread: string; turn?: string | null; read: ReadRequest; label?: string }) {
  const [text, setText] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    let current = true;
    setText(null); setExpanded(false);
    void read(thread, turn).then(value => { if (current) setText(value); }, () => {});
    return () => { current = false; };
  }, [read, thread, turn]);
  if (!text) return null;
  const long = text.length > 280;
  return <div className="request-excerpt"><strong>{label ?? (turn ? 'Request in this turn' : 'Opening request')}</strong>
    <blockquote>{long && !expanded ? text.slice(0, 280) + '…' : text}</blockquote>
    {long && <button className="text-button" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? 'Show less' : 'Read full request'}</button>}
  </div>;
}
