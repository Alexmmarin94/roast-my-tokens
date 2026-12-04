import { useEffect, useRef, useState } from 'react';
import { Database, Download, EyeOff, FolderOpen, PencilLine, RefreshCw, Settings2, Upload, X } from 'lucide-react';
import { Temporal } from '@js-temporal/polyfill';
import type { Dataset, Quota } from '../../../packages/domain/data.ts';
import { catalog } from '../../../packages/policies/catalog.ts';
import { clock } from './format.ts';

type Props = {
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
  onClose, zone, setZone, privateMode, onPrivacy, reserve, onReserve, onImport, onManual, data,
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
    void work().then(() => setMessage(success), error => setMessage(error instanceof Error ? error.message : 'La operación no pudo completarse.'));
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
      <div className="settings-heading"><div><div className="eyebrow"><Settings2 size={14}/> Preferencias locales</div><h2>Ajustes</h2></div>
        <button className="icon-btn" type="button" onClick={onClose} aria-label="Cerrar ajustes"><X size={20}/></button></div>
      {message && <div className="notice" role="status">{message}</div>}
      <section><h3><Database size={16}/> Origen de datos</h3>
        <p>{collector ? 'Colector local disponible. Activa solo las fuentes que quieras consultar.' : 'Modo autónomo. Puedes importar archivos o introducir lecturas manuales.'}</p>
        {collector && <div className="toggle-group">
          <label><input type="checkbox" checked={captureFiles} onChange={event => onCapture('files', event.target.checked)}/> Leer sesiones de la carpeta de Codex configurada</label>
          <label><input type="checkbox" checked={captureAccount} onChange={event => onCapture('account', event.target.checked)}/> Consultar cuota y modelos con la sesión de Codex</label>
          {allowFixed && <label><input type="checkbox" checked={fixed} onChange={event => onFixed(event.target.checked)}/> Confirmo que la ventana de cuota seleccionada es un ciclo fijo</label>}
          <p>{scanAt ? `Sesiones revisadas a las ${clock(scanAt, zone)}${gaps ? ` · ${gaps} registros o archivos con cobertura parcial` : ''}.` : 'Sin lecturas de la carpeta.'}
            {' '}{accountError ? 'Codex no devolvió cuota para la sesión actual.' : accountAt ? `Cuota consultada a las ${clock(accountAt, zone)}.` : 'Sin lecturas de cuenta.'}</p>
          <button type="button" className="button secondary" onClick={onRefresh} disabled={busy || (!captureFiles && !captureAccount)}><RefreshCw size={14}/> Actualizar fuentes</button>
        </div>}
        <div className="import-actions"><label className="button secondary file-input"><Upload size={15}/> Importar archivos <input type="file" multiple accept=".json,.jsonl" onChange={event => {
          const files = event.target.files;
          if (!files?.length) return;
          const copy = [...files];
          perform(() => onImport(copy), 'Importación guardada en datos locales.');
          event.target.value = '';
        }}/></label>
          <button className="button secondary" type="button" onClick={exportFile} disabled={!data.events.length && !data.quotas.length}><Download size={15}/> Exportar metadatos</button></div>
        <p className="helper">Archivos JSONL de Codex o copias de metadatos de RoastMyTokens.</p>
      </section>
      <section><h3><PencilLine size={16}/> Añadir lectura de cuota</h3>
        <form className="manual-form" onSubmit={event => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          perform(async () => {
            const resetField = String(fields.get('reset') ?? '');
            const reset = resetField ? Temporal.PlainDateTime.from(resetField).toZonedDateTime(zone, { disambiguation: 'reject' }).epochMilliseconds : null;
            const duration = Number(fields.get('duration')) || null;
            const at = Date.now(), used = Number(fields.get('used'));
            if (reset != null && reset <= at) throw new Error('El restablecimiento debe estar en el futuro.');
            const fixed = fields.has('fixed') && duration != null && reset != null;
            const account = 'manual:' + (String(fields.get('account')).trim() || 'Cuenta manual');
            await onManual({ id: crypto.randomUUID(), at, account, window: `manual:${duration}`, name: 'Lectura manual',
              duration, used, reset, start: fixed ? reset - duration * 60_000 : null, semantics: fixed ? 'fixed' : 'unknown', provenance: 'user_entered' });
          }, 'Lectura manual guardada.');
        }}>
          <label>Cuenta <input name="account" placeholder="Cuenta manual" maxLength={70}/></label>
          <label>Consumido (%) <input name="used" type="number" step="any" min="0" max="100" placeholder="64" required/></label>
          <label>Ventana <select name="duration"><option value="10080">Semanal</option><option value="300">5 horas</option><option value="43200">30 días</option><option value="">Desconocida</option></select></label>
          <label>Restablecimiento ({zone}) <input name="reset" type="datetime-local"/></label>
          <label className="wide"><input name="fixed" type="checkbox"/> Sé que es un ciclo fijo con esa duración</label>
          <button className="button secondary" type="submit">Guardar lectura</button>
        </form>
      </section>
      <section><h3><EyeOff size={16}/> Visualización y privacidad</h3>
        <div className="manual-form">
          <label>Zona horaria <input key={zone} defaultValue={zone} onBlur={event => {
            const candidate = event.target.value.trim();
            try { new Intl.DateTimeFormat('es', { timeZone: candidate }); setZone(candidate); }
            catch { event.target.value = zone; setMessage('Introduce una zona horaria IANA válida.'); }
          }} /></label>
          <label>Reserva (puntos de cuota) <input type="number" min="0" max="100" value={reserve} onChange={event => onReserve(Math.max(0, Math.min(100, Number(event.target.value))))}/></label>
          <label>Tema <select value={theme} onChange={event => onTheme(event.target.value === 'light' ? 'light' : 'dark')}>
            <option value="dark">Oscuro</option><option value="light">Claro</option></select></label>
          <label className="wide"><input type="checkbox" checked={privateMode} onChange={event => onPrivacy(event.target.checked)}/> Ocultar nombres de conversaciones</label>
        </div>
        {exclusions > 0 && <button className="button secondary" type="button" onClick={onRestore}>Restaurar conversaciones excluidas ({exclusions})</button>}
      </section>
      <section><h3><FolderOpen size={16}/> Catálogo de modelos y reglas</h3>
        <p>Versión activa {policyVersion} · incluye fuentes, condiciones y vigencias.</p>
        <div className="import-actions"><label className="button secondary file-input"><Upload size={15}/> Cargar catálogo JSON <input type="file" accept=".json" onChange={event => {
          const file = event.target.files?.[0];
          if (file) perform(() => onCatalog(file), 'Catálogo validado y aplicado.');
          event.target.value = '';
        }}/></label>
          {previousVersion && previousVersion !== policyVersion && <button className="button secondary" onClick={() => perform(async () => onCatalogRevert(), 'Versión anterior restaurada.')} type="button">Volver a {previousVersion}</button>}
          {policyVersion !== catalog.bundle_version && <button className="button secondary" onClick={() => perform(() => onCatalog(null), 'Catálogo incluido restaurado.')} type="button">Restaurar incluido</button>}</div>
      </section>
      <section><h3>Borrar datos de RoastMyTokens</h3><p>Elimina el historial de esta aplicación y pausa la recogida.</p>
        {confirmClear ? <div className="import-actions"><button className="button danger" disabled={busy} type="button" onClick={() => {
          perform(async () => { await onClear(); setConfirmClear(false); }, 'Historial eliminado.');
        }}>Confirmar borrado</button><button type="button" className="button secondary" onClick={() => setConfirmClear(false)}>Cancelar</button></div>
          : <button className="button secondary" type="button" onClick={() => setConfirmClear(true)}>Borrar historial</button>}
      </section>
    </div>
  </dialog>;
}
