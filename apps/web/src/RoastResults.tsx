import { useState } from 'react';
import { ArrowRight, ChevronDown, CircleHelp, Flame, Sparkles } from 'lucide-react';
import { Connection } from './Connection.tsx';
import type { ConnectionProps } from './Connection.tsx';
import type { findRoasts, findUsageTips } from '../../../packages/domain/roast.ts';
import type { ReadRequest } from './RequestExcerpt.tsx';
import { RequestExcerpt } from './RequestExcerpt.tsx';
import { clock, formatDate, integer } from './format.ts';

type Props = {
  usageTips: ReturnType<typeof findUsageTips>; automatic: boolean; connection?: ConnectionProps; scanning: boolean; hasEvents: boolean;
  demo: boolean; results: ReturnType<typeof findRoasts>; limit: number;
  isAgent: (id: string) => boolean; rootOf: (id: string) => string; openConversation: (id: string) => void; readRequest?: ReadRequest;
  zone: string; threadLabel: (thread: string) => string; sessions: { id: string; label: string }[];
  collector: boolean; analyze: (threads: string[]) => Promise<number>; analyzeFiles: (files: File[]) => Promise<number>;
  clear: () => void; hasEvidence: boolean;
};

export function RoastResults({ usageTips, automatic, connection, scanning, hasEvents, demo, results, limit, zone, threadLabel, rootOf, isAgent, openConversation, readRequest, sessions, collector, analyze, analyzeFiles, clear, hasEvidence }: Props) {
  const [selected, setSelected] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const eligible = selected.filter(id => sessions.some(session => session.id === id));
  function run(work: () => Promise<number>) {
    setBusy(true); setMessage('');
    void work().then(count => setMessage(count ? `Found ${count} task observations.` : 'No supported tasks found in those sessions.'), () =>
      setMessage('Those sessions could not be analyzed.')).finally(() => setBusy(false));
  }
  function example(thread: string, turn: string | null | undefined, at: number, model: string, effort: string | null, task = true, priorTurn?: string | null) {
    const root = rootOf(thread);
    return <div className="conversation-context">
      <span className="context-label">{isAgent(root) ? 'Agent activity · parent conversation unavailable' : 'Conversation'}</span>
      <button className="conversation-link" type="button" onClick={() => openConversation(root)}>{threadLabel(root)} <ArrowRight size={14}/></button>
      {root !== thread && <span className="context-agent">Agent in this conversation · {threadLabel(thread)}</span>}
      <span className="context-meta">{formatDate(at, zone, { month: 'short', day: 'numeric' })} · {clock(at, zone)} · {model}{effort && ' · ' + effort + ' effort'}</span>
      {readRequest && task && priorTurn && root === thread && <RequestExcerpt thread={thread} turn={priorTurn} read={readRequest} label="Earlier request that set the task"/>}
      {readRequest && task && turn && root === thread && <RequestExcerpt thread={thread} turn={turn} read={readRequest}/>}
    </div>;
  }
  return <>
    {demo && <p className="demo-note"><CircleHelp size={15}/> Sample sessions and simulated model availability.</p>}
    {!demo && connection && !automatic && <section className="card task-consent"><Connection {...connection}/></section>}
    {!demo && automatic && <p className="demo-note" role="status"><Sparkles size={15}/>{scanning ? 'Checking local conversations for tips…' : 'Tips update automatically from conversations on this device.'}</p>}
    {!demo && !automatic && <details className="card task-consent">
      <summary>Review specific sessions or files <ChevronDown size={14}/></summary>
      <p>Choose Codex sessions to review. Task categories and display previews stay in memory. Requests are processed on this device.</p>
      {collector && sessions.length > 0 && <fieldset className="task-sessions" disabled={busy}>
        <legend>Sessions in this period</legend>
        {sessions.map(item => <label key={item.id}><input type="checkbox" checked={selected.includes(item.id)} disabled={eligible.length >= 20 && !selected.includes(item.id)}
          onChange={event => setSelected(event.target.checked ? [...selected, item.id] : selected.filter(id => id !== item.id))}/>{item.label}</label>)}
      </fieldset>}
      <div className="import-actions">
        {collector && sessions.length > 0 && <button className="button primary" type="button" disabled={busy || !eligible.length}
          onClick={() => run(() => analyze(eligible))}>Analyze selected sessions <ArrowRight size={15}/></button>}
        <label className="button secondary file-input">Analyze session files <input aria-label="Analyze session files" type="file" accept=".jsonl" multiple disabled={busy}
          onChange={event => {
            const files = [...(event.target.files ?? [])];
            if (files.length) run(() => analyzeFiles(files));
            event.target.value = '';
          }}/></label>
        {hasEvidence && <button className="button secondary" type="button" disabled={busy}
          onClick={() => { clear(); setSelected([]); setMessage('Task evidence cleared.'); }}>Clear task evidence</button>}
      </div>
      {(message || busy) && <p role="status">{busy ? 'Reading selected sessions…' : message}</p>}
    </details>}
    {results.length + usageTips.length > 0 ? <>
      <p className="roast-result-count">{results.length + usageTips.length}{results.length + usageTips.length < limit ? ` of ${limit}` : ''} tips for this period</p>
      {results.map(finding => <article className="card finding" key={finding.id}>
        <div className="eyebrow"><Sparkles size={14}/> {finding.topic} · {finding.tasks} {finding.tasks === 1 ? 'task' : 'tasks'}</div>
        <h2>{finding.punchline}</h2>
        {example(finding.thread, finding.turn, finding.at, finding.observedModel, finding.effort)}
        <h3>What happened</h3><p>This {finding.topic.toLowerCase()} used {integer.format(finding.exampleTokens)} tokens at {finding.effort} effort on {finding.observedModel}.</p>
        <h3>Why this matters</h3><p>{finding.rationale ?? 'This request has a clear acceptance check, so you can test a different effort setting on the next comparable turn.'}</p>
        <div className="finding-tip"><strong>Try this next time</strong><p>{finding.advice}</p></div>
        <details><summary>How we got this tip <ChevronDown size={13}/></summary>
          <p>We matched an explicit user request to the same turn’s recorded token usage and reasoning effort.
            This task type accounted for {integer.format(finding.tokens)} observed tokens across {finding.records} usage {finding.records === 1 ? 'record' : 'records'}.
            {finding.alternative ? ` Codex’s model picker listed ${finding.alternative}.` : ' Check your model picker for a lower effort setting.'}
            {' '}Savings and quality are untested. Rule {finding.id.split(':')[0]} v{finding.version} · Catalog {finding.catalogVersion}.</p>
          <ul>{finding.sources.map(source => <li key={source.id}><a href={source.url} target="_blank" rel="noreferrer">{source.scope}</a></li>)}</ul>
        </details>
      </article>)}
      {usageTips.map(tip => <article className="card finding" key={tip.id}>
        <div className="eyebrow"><Sparkles size={14}/> {tip.topic} · {tip.evidence}</div>
        <h2>{tip.punchline}</h2>
        {example(tip.thread, tip.turn, tip.at, tip.observedModel, tip.effort, tip.evidence === 'Task request', tip.priorTurn)}
        <h3>What happened</h3><p>{tip.observation}</p>
        <h3>Why this matters</h3><p>{tip.rationale ?? 'Use this measured example as the starting point for the suggested workflow comparison.'}</p>
        <div className="finding-tip"><strong>Try this next time</strong><p>{tip.advice}</p></div>
        <details><summary>How we got this tip <ChevronDown size={13}/></summary><p>{tip.priorTurn ? 'We matched the follow-up to an earlier task in this thread. The token count covers the follow-up turn.' : tip.evidence === 'Task request' ? 'A local rule recognized an explicit request and matched usage from the same turn.' : 'Codex linked the agent threads to this conversation. The totals cover their activity in the selected period.'} The example includes activity on {formatDate(tip.at, zone, { month: 'short', day: 'numeric' })}. This is a workflow experiment. Savings and quality are untested. Rule {tip.id} v{tip.version} · Catalog {tip.catalogVersion}.</p>
          <ul>{tip.sources.map(source => <li key={source.id}><a href={source.url} target="_blank" rel="noreferrer">{source.scope}</a></li>)}</ul></details>
      </article>)}
    </> : <div className="card empty-roast"><Flame size={25}/>
      <h2>{scanning ? 'Reading your conversations…' : !hasEvents ? 'No recorded activity in this period' : 'No supported tip for these records'}</h2>
      <p>{scanning ? 'Tips appear as soon as the local scan completes.' : !hasEvents ? 'Choose a period with activity, or check your Codex folder in Settings.' : 'Your usage is included in Top usage. A tip needs a recognizable request linked to its turn, or measured work from linked agents.'}</p>
    </div>}
  </>;
}
