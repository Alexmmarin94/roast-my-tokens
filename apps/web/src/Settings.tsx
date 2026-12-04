import { Connection } from './Connection.tsx';
import type { ConnectionProps } from './Connection.tsx';
import { useEffect, useRef, useState } from 'react';
import { Database, Download, EyeOff, FolderOpen, PencilLine, RefreshCw, Settings2, Upload, X } from 'lucide-react';
import { Temporal } from '@js-temporal/polyfill';
import type { Dataset, Quota } from '../../../packages/domain/data.ts';
import { catalog } from '../../../packages/policies/catalog.ts';
import { clock } from './format.ts';

type Props = {
  browserDemo: boolean; connection: ConnectionProps; collectorState: 'checking' | 'offline' | 'ready'; onReconnect: () => void;
  autoInsights: boolean; onInsights: (value: boolean) => void; files: number; onFolder?: () => Promise<void>;
  onClose: () => void; zone: string; setZone: (zone: string) => void; privateMode: boolean;
  onPrivacy: (value: boolean) => void; reserve: number; onReserve: (value: number) => void; onImport: (files: File[]) => Promise<void>;
  onManual: (row: Quota) => Promise<void>; data: Dataset; collector: boolean; busy: boolean;
  captureFiles: boolean; captureAccount: boolean; scanAt: number | null; accountAt: number | null; gaps: number; accountError: boolean;
  onCapture: (type: 'files' | 'account', active: boolean) => void; onRefresh: () => void; onClear: () => Promise<void>; exclusions: number;
  allowFixed: boolean; fixed: boolean; onFixed: (value: boolean) => void;
  theme: 'dark' | 'light'; onTheme: (value: 'dark' | 'light') => void;
  previousVersion: string | undefined; onCatalogRevert: () => void;
  onRestore: () => void; onCatalog: (file: File | null) => Promise<void>; policyVersion: string;
};

export function Settings({
  browserDemo, connection, collectorState, onReconnect, autoInsights, onInsights, files, onFolder, onClose, zone, setZone, privateMode, onPrivacy, reserve, onReserve, onImport, onManual, data,
  collector, busy, captureFiles, captureAccount, onCapture, scanAt, accountAt, gaps, accountError, onRefresh,
  onClear, exclusions, onRestore, onCatalog, policyVersion, previousVersion, onCatalogRevert, allowFixed, fixed, onFixed, theme, onTheme,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [message, setMessage] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  const perform = (work: () => Promise<void>, success: string) => {
    setMessage('');
    void work().then(() => setMessage(success), error => setMessage(error instanceof Error ? error.message : 'Something went wrong.'));
  };
  function exportFile() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url; anchor.download = 'roast-my-tokens-metadata.json'; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <dialog ref={ref} className="settings" onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => {
    if (event.target === event.currentTarget) onClose();
  }}>
    <div className="settings-content">
      <div className="settings-heading"><div><div className="eyebrow"><Settings2 size={14}/> Local preferences</div><h2>Settings</h2></div>
        <button className="icon-btn" type="button" onClick={onClose} aria-label="Close settings"><X size={20}/></button></div>
      {message && <div className="notice" role="status">{message}</div>}
      <section><h3><Database size={16}/> Data sources</h3>
        <p>{collector ? 'Local collector available. Your Codex folder and account can update automatically.' : browserDemo ? 'Browser-only mode. Imports and manual readings stay in this browser.' : collectorState === 'checking' ? 'Connecting to the local collector…' : 'The local collector is offline. Reconnect to restore automatic updates.'}</p>
        {!collector && !browserDemo && <button className="button secondary" type="button" onClick={onReconnect}>Reconnect to collector</button>}
        {collector && <Connection {...connection}/>}
        {collector && <div className="toggle-group">
          <label><input type="checkbox" checked={captureFiles} onChange={event => onCapture('files', event.target.checked)}/> Read sessions from the configured Codex folder</label>
          <label><input type="checkbox" checked={captureAccount} onChange={event => onCapture('account', event.target.checked)}/> Read quota and available models from Codex</label>
          <label><input type="checkbox" checked={autoInsights && captureFiles} onChange={event => onInsights(event.target.checked)}/> Read conversation names and analyze requests locally for automatic tips</label>
          {onFolder && <button className="text-button" type="button" disabled={busy} onClick={() => perform(onFolder, 'Folder selection finished.')}>Choose Codex folder…</button>}
          {allowFixed && <label><input type="checkbox" checked={fixed} onChange={event => onFixed(event.target.checked)}/> The selected quota window resets on a fixed cycle</label>}
          <p>{scanAt ? `Sessions checked at ${clock(scanAt, zone)} · ${files} session files found${gaps ? ` · ${gaps} records or files with partial coverage` : ''}.` : 'No folder readings yet.'}
            {' '}{accountAt ? `Quota checked at ${clock(accountAt, zone)}.` : ''}</p>
          <button type="button" className="button secondary" onClick={onRefresh} disabled={busy || (!captureFiles && !captureAccount)}><RefreshCw size={14}/> Refresh sources</button>
        </div>}
        <div className="import-actions"><label className="button secondary file-input"><Upload size={15}/> Import files <input type="file" multiple accept=".json,.jsonl" onChange={event => {
          const files = event.target.files;
          if (!files?.length) return;
          const copy = [...files];
          perform(() => onImport(copy), 'Import saved in this browser.');
          event.target.value = '';
        }}/></label>
          <button className="button secondary" type="button" onClick={exportFile} disabled={!data.events.length && !data.quotas.length}><Download size={15}/> Export metadata</button></div>
        <p className="helper">Import Codex JSONL to read usage, quota snapshots, names, and requests for tips on this device. A metadata JSON export supplies counts only.</p>
      </section>
      <section><h3><PencilLine size={16}/> Add a quota reading</h3>
        <form className="manual-form" onSubmit={event => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          perform(async () => {
            const resetField = String(fields.get('reset') ?? '');
            const reset = resetField ? Temporal.PlainDateTime.from(resetField).toZonedDateTime(zone, { disambiguation: 'reject' }).epochMilliseconds : null;
            const duration = Number(fields.get('duration')) || null;
            const at = Date.now(), used = Number(fields.get('used'));
            if (reset != null && reset <= at) throw new Error('Choose a reset time in the future.');
            const fixed = fields.has('fixed') && duration != null && reset != null;
            const account = 'manual:' + (String(fields.get('account')).trim() || 'default');
            await onManual({ id: crypto.randomUUID(), at, account, window: `manual:${duration}`, name: 'Manual reading',
              duration, used, reset, start: fixed ? reset - duration * 60_000 : null, semantics: fixed ? 'fixed' : 'unknown', provenance: 'user_entered' });
          }, 'Manual reading saved.');
        }}>
          <label>Account <input name="account" placeholder="Manual account" maxLength={70}/></label>
          <label>Quota used (%) <input name="used" type="number" step="any" min="0" max="100" placeholder="64" required/></label>
          <label>Window <select name="duration"><option value="10080">Weekly</option><option value="300">5 hours</option><option value="43200">30 days</option><option value="">Unknown</option></select></label>
          <label>Reset time ({zone}) <input name="reset" type="datetime-local"/></label>
          <label className="wide"><input name="fixed" type="checkbox"/> This is a fixed cycle of the selected length</label>
          <button className="button secondary" type="submit">Save reading</button>
        </form>
      </section>
      <section><h3><EyeOff size={16}/> Display and privacy</h3>
        <div className="manual-form">
          <label>Time zone <input key={zone} defaultValue={zone} onBlur={event => {
            const candidate = event.target.value.trim();
            try { new Intl.DateTimeFormat('en-US', { timeZone: candidate }); setZone(candidate); }
            catch { event.target.value = zone; setMessage('Enter a valid IANA time zone.'); }
          }} /></label>
          <label>Buffer (quota points) <input type="number" min="0" max="100" value={reserve} onChange={event => onReserve(Math.max(0, Math.min(100, Number(event.target.value))))}/></label>
          <label>Theme <select value={theme} onChange={event => onTheme(event.target.value === 'light' ? 'light' : 'dark')}>
            <option value="dark">Dark</option><option value="light">Light</option></select></label>
          <label className="wide"><input type="checkbox" checked={privateMode} onChange={event => onPrivacy(event.target.checked)}/> Hide conversation titles</label>
        </div>
        {exclusions > 0 && <button className="button secondary" type="button" onClick={onRestore}>Restore excluded conversations ({exclusions})</button>}
      </section>
      <section><h3><FolderOpen size={16}/> Model and rules catalog</h3>
        <p>Active version {policyVersion} · Source references, eligibility, and effective dates.</p>
        <div className="import-actions"><label className="button secondary file-input"><Upload size={15}/> Import catalog JSON <input type="file" accept=".json" onChange={event => {
          const file = event.target.files?.[0];
          if (file) perform(() => onCatalog(file), 'Catalog validated and applied.');
          event.target.value = '';
        }}/></label>
          {previousVersion && previousVersion !== policyVersion && <button className="button secondary" onClick={() => perform(async () => onCatalogRevert(), 'Previous version restored.')} type="button">Revert to {previousVersion}</button>}
          {policyVersion !== catalog.bundle_version && <button className="button secondary" onClick={() => perform(() => onCatalog(null), 'Bundled catalog restored.')} type="button">Restore bundled catalog</button>}</div>
      </section>
      <section><h3>Clear RoastMyTokens data</h3><p>Clear this app’s history and pause collection.</p>
        {confirmClear ? <div className="import-actions"><button className="button danger" disabled={busy} type="button" onClick={() => {
          perform(async () => { await onClear(); setConfirmClear(false); }, 'History cleared.');
        }}>Confirm deletion</button><button type="button" className="button secondary" onClick={() => setConfirmClear(false)}>Cancel</button></div>
          : <button className="button secondary" type="button" onClick={() => setConfirmClear(true)}>Clear history</button>}
      </section>
    </div>
  </dialog>;
}
