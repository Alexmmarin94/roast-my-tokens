import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, ArrowDownRight, ArrowLeft, ArrowRight, BarChart3, CalendarClock, ChevronDown, ChevronRight, CircleHelp, Clock3, Database, EyeOff, Flame, Gauge, LayoutDashboard, Maximize, Minimize, RefreshCw, Settings2, Sparkles } from 'lucide-react';
import { catalog, modelName, validateCatalog } from '../../../packages/policies/catalog.ts';
import { estimatePace, latestWindows, periodInterval, periods, quotaSegment, rankings, tokenBuckets, within } from '../../../packages/domain/analytics.ts';
import type { Period } from '../../../packages/domain/analytics.ts';
import { emptyData, importMetadata, mergeData, totalTokens } from '../../../packages/domain/data.ts';
import type { Availability, Dataset, Quota } from '../../../packages/domain/data.ts';
import { parseRollout, selectRollouts } from '../../../packages/adapters/rollout.ts';
import { findRoasts } from '../../../packages/domain/roast.ts';
import { demoAvailability, demoData } from '../../../fixtures/synthetic/demo.ts';
import { ActivityChart } from './Charts.tsx';
import { Settings } from './Settings.tsx';
import { clock, coverageHours, decimal, formatDate, formatTokens, integer, pct, productLabels, until, windowLabel } from './format.ts';
import { localData, readPreference, savedCollection, savePreference } from './storage.ts';

type View = '/' | '/compact' | '/roast';
type Status = { files: number; gaps: number; scanAt: number | null; account: string | null; accountAt: number | null;
  accountError: boolean; models: Availability[]; modelsAt: number | null };
type Collection = { data: Dataset; status: Status };
const route = (): View => location.pathname === '/compact' ? '/compact' : location.pathname === '/roast' ? '/roast' : '/';
const periodLabels: Record<Period, string> = { today: 'Día', week: 'Semana', month: 'Mes', cycle: 'Ciclo' };

async function collectorRequest(path: string, method = 'GET'): Promise<Collection> {
  const response = await fetch('/api/' + path, { method, cache: 'no-store', credentials: 'same-origin' });
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) throw new Error('El colector local no respondió.');
  return await response.json() as Collection;
}

function readCatalog() {
  const override = readPreference<unknown>('catalog', null);
  try { return override ? validateCatalog(override) : catalog; } catch { return catalog; }
}

function PeriodPicker({ value, onChange, roast = false }: { value: Period; onChange: (value: Period) => void; roast?: boolean }) {
  return <div className="segmented" role="group" aria-label="Periodo">
    {periods.map(period => <button key={period.id} type="button" aria-pressed={value === period.id} onClick={() => onChange(period.id)}>
      {roast ? periodLabels[period.id] : period.label}
    </button>)}
  </div>;
}

function Ring({ quota }: { quota: Quota | undefined }) {
  return <div className="ring" aria-label={quota ? pct(quota.used) + ' consumido' : 'Cuota no disponible'}>
    <svg viewBox="0 0 186 186" aria-hidden="true">
      <defs><linearGradient id="meter" x1="0" x2="1" y1="0" y2="1"><stop stopColor="#f8cb7c"/><stop offset="1" stopColor="#e9a048"/></linearGradient></defs>
      <circle cx="93" cy="93" r="78" fill="none" stroke="#33312b" strokeWidth="10"/>
      {quota && <circle cx="93" cy="93" r="78" fill="none" stroke="url(#meter)" strokeWidth="10" strokeLinecap="round" pathLength="100"
        strokeDasharray={quota.used ? `${quota.used} 100` : '0 100'} opacity={quota.used > 0 ? 1 : 0} transform="rotate(-90 93 93)"/>}
    </svg>
    <div><strong>{quota ? <>{decimal.format(quota.used)}<small>%</small></> : '—'}</strong><span>{quota ? 'consumido' : 'sin lectura'}</span></div>
  </div>;
}

export default function App() {
  const [view, setView] = useState<View>(route);
  const [compact, setCompact] = useState(() => route() === '/compact' || readPreference('compact', false));
  const [mode, setMode] = useState<'demo' | 'local'>(() => readPreference('mode', 'demo'));
  useEffect(() => {
    document.title = `RoastMyTokens · ${view === '/roast' ? 'Roast me' : view === '/compact' ? 'Panel compacto' : 'Panel de consumo'}`;
  }, [view]);
  const [period, setPeriod] = useState<Period>('week');
  const [roastPeriod, setRoastPeriod] = useState<Period>('week');
  const [spicy, setSpicy] = useState(false);
  const [humor, setHumor] = useState(true);
  const [rank, setRank] = useState<'model' | 'thread'>('model');
  const [opened, setOpened] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(() => route() !== '/compact' && !readPreference('compact', false));
  const [showAll, setShowAll] = useState(false);
  const [settings, setSettings] = useState(false);
  const [zone, setZone] = useState(() => readPreference('zone', catalog.app_defaults.timezone));
  const [privateMode, setPrivateMode] = useState(() => readPreference('privacy', false));
  const [reserve, setReserve] = useState(() => readPreference('reserve', catalog.app_defaults.reserve_percentage_points));
  const [exclude, setExclude] = useState<string[]>(() => readPreference('excluded', []));
  const [bundle, setBundle] = useState(readCatalog);
  const [now, setNow] = useState(Date.now);
  const [demoClock] = useState(now);
  const [imported, setImported] = useState<Dataset>(emptyData);
  const [collection, setCollection] = useState<Collection | null>(null);
  const [offlineData, setOfflineData] = useState<Dataset>(emptyData);
  const [offlineKnown, setOfflineKnown] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => readPreference('theme', 'dark'));
  const [fixedWindows, setFixedWindows] = useState<string[]>(() => readPreference('fixedWindows', []));
  const [previousVersion, setPreviousVersion] = useState(() => readPreference<{ bundle_version: string } | null>('previousCatalog', null)?.bundle_version);
  const receive = useCallback((response: Collection) => {
    setCollection(response);
    setOfflineData(response.data);
    void savedCollection(response.data).catch(() => undefined);
  }, []);
  const [captureFiles, setCaptureFiles] = useState(() => readPreference('captureFiles', false));
  const [captureAccount, setCaptureAccount] = useState(() => readPreference('captureAccount', false));
  const [accountChoice, setAccountChoice] = useState('');
  const [windowChoice, setWindowChoice] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const running = useRef(false);
  const fullscreenTarget = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPop = () => { const path = route(); setView(path); if (path === '/compact') { setCompact(true); setExpanded(false); } };
    window.addEventListener('popstate', onPop);
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    void localData().then(setImported, () => { /* Demo works when browser storage is unavailable. */ });
    const connect = () => void collectorRequest('data').then(receive, () => {
      setCollection(null);
      void savedCollection().then(data => { setOfflineData(data); setOfflineKnown(Boolean(data.quotas.length || data.events.length)); }, () => undefined);
    });
    connect();
    window.addEventListener('online', connect);
    window.addEventListener('offline', connect);
    return () => {
      window.removeEventListener('popstate', onPop); window.removeEventListener('online', connect);
      window.removeEventListener('offline', connect); clearInterval(timer);
    };
  }, [receive]);
  const availableCollector = collection != null;
  const queue = useRef({ files: false, account: false });
  const refresh = useCallback(async (files: boolean, account: boolean) => {
    if (!availableCollector || (!files && !account)) return;
    queue.current.files ||= files;
    queue.current.account ||= account;
    if (running.current) return;
    running.current = true; setBusy(true); setNotice('');
    try {
      while (queue.current.files || queue.current.account) {
        const next = queue.current;
        queue.current = { files: false, account: false };
        const results = await Promise.allSettled([
          next.files ? collectorRequest('scan', 'POST') : Promise.resolve(null),
          next.account ? collectorRequest('account', 'POST') : Promise.resolve(null),
        ]);
        if (results.some(result => result.status === 'fulfilled' && result.value)) {
          try { receive(await collectorRequest('data')); } catch { setNotice('El colector local no respondió.'); setCollection(null); setOfflineKnown(true); }
        }
        if (results.some(result => result.status === 'rejected')) setNotice('Alguna fuente local no pudo actualizarse.');
      }
    } finally { running.current = false; setBusy(false); setNow(Date.now()); }
  }, [availableCollector, receive]);
  useEffect(() => {
    if (mode !== 'local' || !availableCollector || (!captureFiles && !captureAccount)) return;
    const poll = () => { if (!document.hidden) void refresh(captureFiles, captureAccount); };
    poll();
    const timer = setInterval(poll, 90_000);
    document.addEventListener('visibilitychange', poll);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', poll); };
  }, [mode, availableCollector, captureFiles, captureAccount, refresh]);

  const setSource = (value: 'demo' | 'local') => {
    setMode(value); savePreference('mode', value); setAccountChoice(''); setWindowChoice('');
  };
  const setPrivate = (value: boolean) => { setPrivateMode(value); savePreference('privacy', value); };
  const setExclusions = (value: string[]) => { setExclude(value); savePreference('excluded', value); };
  function navigate(next: View) {
    if (next === '/roast') setRoastPeriod(period);
    if (next !== view) {
      history.pushState(null, '', next);
      setView(next); window.scrollTo({ top: 0 });
    }
  }
  function toggleCompact() {
    setCompact(!compact); setExpanded(compact); savePreference('compact', !compact);
    navigate(compact ? '/' : '/compact');
  }

  const demo = useMemo(() => demoData(demoClock, zone), [demoClock, zone]);
  // Use one source for local Codex activity. Quota readings stay independent of session totals.
  const realData = useMemo(() => {
    const collected = collection?.data ?? offlineData;
    const merged = mergeData(imported, { ...collected, events: [] });
    return { ...merged, events: collected.events.length ? collected.events : imported.events };
  }, [imported, collection, offlineData]);
  const data = mode === 'demo' ? demo : realData;
  const windowNow = mode === 'demo' ? Math.max(now, demoClock + 1) : now;
  const accounts = [...new Set(data.quotas.map(quota => quota.account))].sort();
  const account = accounts.includes(accountChoice) ? accountChoice
    : accounts.find(id => id === collection?.status.account) ?? data.quotas.reduce<Quota | undefined>((latest, item) => !latest || item.at >= latest.at ? item : latest, undefined)?.account;
  const accountQuotas = data.quotas.filter(item => item.account === account);
  const windows = latestWindows(accountQuotas);
  const quota = windows.find(row => row.window === windowChoice) ?? windows[0];
  const fixedKey = quota?.provenance === 'provider_reported' && quota.reset && quota.duration ? quota.account + '/' + quota.window : null;
  const fixed = fixedKey != null && fixedWindows.includes(fixedKey);
  const inferredStart = fixed && quota?.reset && quota.duration ? quota.reset - quota.duration * 60_000 : null;
  const stale = Boolean(quota?.provenance === 'provider_reported'
    && ((!collection && offlineKnown) || now - quota.at > bundle.app_defaults.stale_after_seconds * 1000));
  const cycleStart = quota?.reset && quota.reset > windowNow ? quota.start ?? inferredStart : null;
  const segment = quota ? quotaSegment(accountQuotas, quota).map(row => fixed ? { ...row, semantics: 'fixed' as const, start: inferredStart } : row) : [];
  const pace = stale ? null : estimatePace(segment, windowNow, bundle.app_defaults, reserve);
  const shortLimit = windows.find(row => row !== quota && row.duration === 300 && row.reset != null && row.reset > windowNow
    && (row.used >= 90 || row.used >= (quota?.used ?? 0) + 10));
  const interval = periodInterval(period, windowNow, zone, cycleStart);
  const roastInterval = periodInterval(roastPeriod, windowNow, zone, cycleStart);
  const events = useMemo(() => data.events.filter(row => !exclude.includes(row.thread)), [data.events, exclude]);
  const active = within(events, interval);
  const volume = active.reduce((sum, item) => sum + totalTokens(item), 0);
  const buckets = expanded ? tokenBuckets(active, interval, period, zone, mode === 'demo') : [];
  const rankRows = rankings(active, rank);
  const rankLimit = showAll ? rankRows.length : compact ? 3 : 5;
  const activityProducts = Object.entries(active.reduce<Partial<Record<keyof typeof productLabels, number>>>((products, row) => {
    products[row.origin] = (products[row.origin] ?? 0) + totalTokens(row);
    return products;
  }, {})).sort((a, b) => b[1] - a[1]);
  const available = mode === 'demo' ? demoAvailability : captureAccount && collection?.status.modelsAt
    && now - collection.status.modelsAt < bundle.app_defaults.stale_after_seconds * 1000 ? collection.status.models : [];
  const findings = view === '/roast' ? findRoasts(bundle, within(events, roastInterval), available, windowNow) : [];
  const displayedAccount = (id: string) => id.startsWith('manual:') ? id.slice(7) : `Cuenta Codex ${id.slice(0, 5).toUpperCase()}`;
  const alias = (id: string) => 'Sesión ' + id.replace(/^demo-/, '0').slice(-6).toUpperCase();
  const status = collection?.status;
  const showTitles = !privateMode;
  const updatedAt = quota?.at ?? status?.scanAt;
  const sourceLabel = mode === 'demo' ? 'Datos simulados' : (collection?.data.events.length || offlineData.events.length) ? (!collection && offlineKnown ? 'Últimas sesiones guardadas' : 'Sesiones de este dispositivo') : imported.events.length ? 'Metadatos importados' : 'Sin sesiones importadas';
  const displayName = (id: string | null, observedAt: number) => modelName(bundle, id, observedAt, available.find(model => model.id === id)?.name);

  async function importFiles(files: File[]) {
    const rollouts = [];
    let incoming = emptyData;
    let gaps = 0;
    for (const file of files) {
      if (file.size > 64 * 1024 * 1024) throw new Error('Para sesiones de más de 64 MB, usa el colector local.');
      const body = await file.text();
      if (file.name.toLowerCase().endsWith('.jsonl')) {
        const rollout = parseRollout(body);
        if (!rollout.thread) throw new Error('No se encontró una sesión reconocible de Codex en uno de los archivos.');
        rollouts.push(rollout);
        gaps += rollout.gaps;
      } else {
        try { incoming = mergeData(incoming, importMetadata(JSON.parse(body))); }
        catch { throw new Error('El JSON debe ser una copia de metadatos de RoastMyTokens.'); }
      }
    }
    incoming = mergeData(incoming, { version: 1, events: selectRollouts(rollouts).flatMap(rollout => rollout.events), quotas: [] });
    if (!incoming.events.length && !incoming.quotas.length) throw new Error('Los archivos seleccionados no contienen lecturas utilizables.');
    setImported(await localData(incoming)); setSource('local'); setNow(Date.now());
    if (gaps) setNotice(`${gaps} registros de las sesiones importadas tienen cobertura parcial.`);
  }
  async function addManual(row: Quota) {
    setImported(await localData({ version: 1, events: [], quotas: [row] })); setSource('local');
    setAccountChoice(row.account); setWindowChoice(row.window); setNow(Date.now());
  }
  function changeCapture(type: 'files' | 'account', active: boolean) {
    if (type === 'files') { setCaptureFiles(active); savePreference('captureFiles', active); }
    else { setCaptureAccount(active); savePreference('captureAccount', active); }
    if (active) setSource('local');
  }
  async function clearData() {
    if (availableCollector) setCollection(await collectorRequest('clear', 'POST'));
    await savedCollection('clear');
    setOfflineData(emptyData); setOfflineKnown(false);
    setCaptureFiles(false); setCaptureAccount(false); savePreference('captureFiles', false); savePreference('captureAccount', false);
    setImported(await localData('clear')); setExclusions([]); setSource('local');
  }
  async function changeCatalog(file: File | null) {
    if (!file) {
      savePreference('previousCatalog', bundle); setPreviousVersion(bundle.bundle_version);
      setBundle(catalog); savePreference('catalog', null); return;
    }
    try {
      const next = validateCatalog(JSON.parse(await file.text()));
      if (next.bundle_version === bundle.bundle_version) throw new Error('El catálogo tiene la misma versión activa.');
      savePreference('previousCatalog', bundle); setPreviousVersion(bundle.bundle_version);
      setBundle(next); savePreference('catalog', next);
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('El catálogo')) throw error;
      throw new Error('El catálogo no cumple el esquema, las vigencias o las reglas disponibles.');
    }
  }

  function revertCatalog() {
    const previous = validateCatalog(readPreference('previousCatalog', null));
    savePreference('previousCatalog', bundle); setPreviousVersion(bundle.bundle_version);
    savePreference('catalog', previous); setBundle(previous);
  }
  return <div className={'application' + (compact ? ' compact' : '')} data-theme={theme} ref={fullscreenTarget}>
    <header className="topbar"><div className="topbar-inner">
      <a className="brand" href={compact ? '/compact' : '/'} onClick={event => { event.preventDefault(); navigate(compact ? '/compact' : '/'); }}>
        <span className="brand-icon"><Flame size={21} strokeWidth={2.2}/></span><span>Roast<span>My</span>Tokens</span>
      </a>
      <nav aria-label="Navegación principal" className="nav">
        <a href={compact ? '/compact' : '/'} aria-current={view !== '/roast' ? 'page' : undefined} onClick={event => { event.preventDefault(); navigate(compact ? '/compact' : '/'); }}><LayoutDashboard size={15}/> <span>Panel</span></a>
        <a href="/roast" aria-current={view === '/roast' ? 'page' : undefined} onClick={event => { event.preventDefault(); navigate('/roast'); }}><Flame size={15}/> <span>Roast me</span></a>
      </nav>
      <div className="header-actions">
        <label className="source-select"><i className={mode === 'demo' ? 'demo-dot' : 'local-dot'}/><select aria-label="Origen de datos" value={mode} onChange={event => setSource(event.target.value as 'demo' | 'local')}>
          <option value="demo">Modo demo</option><option value="local">Datos locales</option>
        </select><ChevronDown size={13}/></label>
        <button type="button" className="icon-btn settings-toggle" onClick={() => setSettings(true)} aria-label="Ajustes"><Settings2 size={18}/></button>
      </div>
    </div></header>
    <main>
      {notice && <div className="notice" role="status">{notice}</div>}
      {view === '/roast' ? <>
        <button className="text-button back-button" type="button" onClick={() => navigate(compact ? '/compact' : '/')}><ArrowLeft size={15}/> Volver al panel</button>
        <section className="page-heading roast-heading"><div><div className="eyebrow"><Flame size={14}/> Análisis de uso</div>
          <h1>Roast me<span>.</span></h1><p>Consejos a partir de tu consumo observado, con el nivel de humor que elijas.</p></div></section>
        <section className="roast-controls card"><div><PeriodPicker value={roastPeriod} onChange={setRoastPeriod} roast/><span>{periods.find(item => item.id === roastPeriod)?.detail}</span></div>
          <div className="segmented" role="group" aria-label="Tono">
            <button type="button" aria-pressed={humor && !spicy} onClick={() => { setHumor(true); setSpicy(false); }}>Suave</button>
            <button type="button" aria-pressed={humor && spicy} onClick={() => { setHumor(true); setSpicy(true); }}>Picante</button>
            <button type="button" aria-pressed={!humor} onClick={() => setHumor(false)}>Solo consejos</button>
          </div></section>
        {mode === 'demo' && <p className="demo-note"><CircleHelp size={15}/> Los resultados de la demo usan sesiones y disponibilidad simuladas.</p>}
        {findings.length ? findings.map(finding => <article className="card finding" key={finding.id}>
          <div className="eyebrow"><Sparkles size={14}/> {finding.model} · {finding.threads} sesiones</div>
          <h2>{humor ? spicy ? finding.spicyPunchline : finding.punchline : 'Prueba un ajuste de razonamiento menor'}</h2>
          <p>En el periodo seleccionado, {integer.format(finding.tokens)} tokens ({pct(finding.share * 100)} del total observado) se registraron con esfuerzo {finding.effort} en {finding.model}.</p>
          <div className="finding-tip"><strong>Prueba esto</strong><p>{finding.advice}</p></div>
          <div className="comparison"><div><small>Configuración observada</small><strong>{finding.effort}</strong></div><ArrowRight size={18}/><div><small>Configuración disponible</small><strong>{finding.alternative}</strong></div></div>
          <p className="helper">Ahorro sin cuantificar · Calidad pendiente de evaluación</p>
          <details><summary>Cómo se obtuvo este consejo <ChevronDown size={13}/></summary><p>Confianza alta en los metadatos observados. El consejo es una inferencia de la aplicación para futuras tareas sencillas. Regla {finding.id.split(':')[0]} v{finding.version} · Catálogo {finding.catalogVersion} · {finding.evidence.length} registros.</p>
            <ul>{finding.sources.map(source => <li key={source.id}><a href={source.url} target="_blank" rel="noreferrer">{new URL(source.url).hostname} · {source.id}</a></li>)}</ul></details>
        </article>) : <div className="card empty-roast"><Flame size={25}/><h2>{roastInterval ? 'No encontramos un consejo con suficiente evidencia' : 'Inicio del ciclo no disponible'}</h2>
          <p>{!roastInterval ? 'Selecciona otro periodo o añade una lectura con inicio de ciclo conocido.'
            : !available.length ? 'Para comparar ajustes hace falta conocer los modelos disponibles en Codex y observar el esfuerzo de las sesiones.'
              : 'Prueba otro periodo para revisar más observaciones.'}</p>
          {mode === 'local' && !available.length && <button className="button secondary" onClick={() => setSettings(true)}>Revisar fuentes <ArrowRight size={16}/></button>}
        </div>}
      </> : <>
        <section className="page-heading"><div><div className="eyebrow"><Activity size={14}/> Panel de consumo</div>
          <h1>Tu consumo<span>.</span></h1><p>Controla tu cuota y descubre dónde se van tus tokens.</p></div>
          <div className="page-actions">
            <button type="button" className={'button secondary compact-toggle' + (compact ? ' selected' : '')} aria-pressed={compact} onClick={toggleCompact}><Minimize size={15}/> <span>Compacto</span></button>
            <button type="button" className="icon-btn full-toggle" aria-label="Pantalla completa" onClick={() => {
              const action = document.fullscreenElement ? document.exitFullscreen() : fullscreenTarget.current?.requestFullscreen?.();
              if (action) void action.catch(() => setNotice('La pantalla completa no está disponible en este navegador.'));
              else setNotice('La pantalla completa no está disponible en este navegador.');
            }}><Maximize size={16}/></button>
            <button type="button" className="button secondary update-button" disabled={busy} onClick={() => mode === 'local' && availableCollector && (captureFiles || captureAccount)
              ? void refresh(captureFiles, captureAccount) : setSettings(true)}><RefreshCw size={15} className={busy ? 'spinning' : undefined}/> <span>{busy ? 'Actualizando' : 'Actualizar'}</span></button>
          </div>
        </section>
        <div className="dashboard-grid">
          <section className="card quota-card" aria-labelledby="quota-title">
            <div className="card-heading"><h2 id="quota-title"><span className="section-icon"><Gauge size={17}/></span> Cuota de uso</h2>
              {windows.length > 0 && <label className="window-select"><select aria-label="Ventana de cuota" value={quota?.window} onChange={event => setWindowChoice(event.target.value)}>
                {windows.map(window => <option key={window.window} value={window.window}>{windowLabel(window)}{windows.filter(other => windowLabel(other) === windowLabel(window)).length > 1 ? ' · ' + window.name : ''}</option>)}
              </select><ChevronDown size={13}/></label>}
            </div>
            {mode === 'local' && accounts.length > 1 && <label className="window-select account-select"><select aria-label="Cuenta de cuota" value={account} onChange={event => { setAccountChoice(event.target.value); setWindowChoice(''); }}>
              {accounts.map(id => <option key={id} value={id}>{displayedAccount(id)}</option>)}
            </select><ChevronDown size={13}/></label>}
            <div className="quota-main"><Ring quota={quota}/><div className="quota-meta">
              {quota ? <>
                <div className="remaining"><span className="small-label">DISPONIBLE</span><strong>{pct(100 - quota.used)}</strong></div>
                <div className="reset"><CalendarClock size={16}/><div><span className="small-label">RESTABLECIMIENTO</span><strong>{quota.reset ? (quota.reset > windowNow ? 'En ' + until(quota.reset, windowNow) : 'Fecha superada') : 'Desconocido'}</strong>
                  {quota.reset && <small>{formatDate(quota.reset, zone, { weekday: 'short', day: 'numeric', month: 'short' })} · {clock(quota.reset, zone)}</small>}</div></div>
              </> : <div><strong>Cuota no disponible</strong><p className="helper">Conecta Codex o añade una lectura.</p><button className="text-button" onClick={() => setSettings(true)} type="button">Configurar <ArrowRight size={14}/></button></div>}
            </div></div>
            <div className="meter-note" title={quota?.provenance === 'provider_reported' ? quota.name : undefined}>
              <span><i className={stale ? 'warning-dot' : 'muted-dot'}/>{quota?.provenance === 'user_entered' ? 'Lectura manual' : quota?.provenance === 'provider_reported' ? 'Codex App Server' : mode === 'demo' ? 'Cuota simulada' : 'En espera de una lectura'}</span>
              {stale ? <span className="warning-text">Lectura desactualizada</span> : quota && <span>{clock(quota.at, zone)}</span>}
            </div>
            {shortLimit && <p className="quota-warning">Ventana de 5 horas · {pct(shortLimit.used)} consumido</p>}
            <div className="pace"><span className="pace-icon">{pace?.adjustment != null && pace.adjustment < 0 ? <ArrowDownRight size={17}/> : <Activity size={17}/>}</span><div>
              <strong>{pace ? pace.adjustment != null && pace.adjustment < 0 ? 'Conviene bajar el ritmo' : 'Vas con margen' : 'Ritmo hasta el reset'}</strong>
              <p>{pace ? pace.adjustment != null && pace.adjustment < 0
                ? `Reduce el ritmo un ${pct(-pace.adjustment * 100)} para llegar con ${decimal.format(reserve)} puntos de reserva.`
                : `El ritmo observado deja ${decimal.format(Math.max(0, 100 - pace.projected))} puntos al restablecerse.`
                : 'Necesitamos más datos para estimar tu ritmo.'}</p>
              {pace && !compact && <small>{coverageHours(pace.coverage)} observadas · {pace.lowConfidence ? 'confianza baja' : 'proyección condicional'}</small>}
            </div></div>
          </section>
          <section className="card activity-card" aria-labelledby="activity-title">
            <div className="card-heading"><h2 id="activity-title"><span className="section-icon"><BarChart3 size={17}/></span> Evolución</h2>
              <button type="button" className="icon-btn collapse-toggle" onClick={() => setExpanded(!expanded)} aria-expanded={expanded} aria-controls="activity-content" aria-label={expanded ? 'Plegar evolución' : 'Desplegar evolución'}><ChevronDown size={17} className={expanded ? 'up' : ''}/></button>
            </div>
            <PeriodPicker value={period} onChange={setPeriod}/>
            <div className="activity-total"><strong>{volume > 0 ? formatTokens(volume) : '—'}</strong><span>tokens observados</span></div>
            {expanded && <div id="activity-content"><ActivityChart key={period} buckets={buckets} quotas={segment} period={period} zone={zone} pace={pace}/></div>}
            {volume > 0 && <div className="product-activity">
              <div className="activity-strip" aria-label="Reparto de tokens observados">
                {activityProducts.map(([origin, count]) => <span key={origin} className={'product-' + origin} style={{ flexGrow: count }} title={`${productLabels[origin as keyof typeof productLabels]} · ${pct(count / volume * 100)} de tokens`}/>)}
              </div>
              <div className="product-legend">{activityProducts.map(([key]) => <span key={key}><i className={'product-' + key}/>{productLabels[key as keyof typeof productLabels]}</span>)}</div>
            </div>}
            {!expanded && <p className="helper">{sourceLabel}</p>}
          </section>
          <section className="card ranking-card" aria-labelledby="ranking-title">
            <div className="card-heading"><h2 id="ranking-title"><span className="section-icon"><Database size={16}/></span> Principales consumos</h2>
              <div className="segmented ranking-tabs" role="group" aria-label="Tipo de ranking">
                <button aria-pressed={rank === 'model'} onClick={() => { setRank('model'); setOpened(null); setShowAll(false); }} type="button">Por modelo</button>
                <button aria-pressed={rank === 'thread'} onClick={() => { setRank('thread'); setOpened(null); setShowAll(false); }} type="button">Por conversación</button>
              </div></div>
            <div className="ranking-caption"><span>{periods.find(item => item.id === period)?.detail} · {sourceLabel}</span>
              <button type="button" className="text-button privacy-toggle" aria-pressed={privateMode} aria-label="Ocultar nombres de conversaciones" onClick={() => setPrivate(!privateMode)}><EyeOff size={15}/></button></div>
            {rankRows.length ? <div className="ranking-list">
              {rankRows.slice(0, rankLimit).map((row, i) => <div className="rank-item" key={row.id}><button className="rank-row" type="button" aria-expanded={opened === row.id}
                onClick={() => setOpened(opened === row.id ? null : row.id)}>
                <span className="rank-index">{String(i + 1).padStart(2, '0')}</span>
                <span className="rank-name"><strong>{rank === 'model' ? displayName(row.model, row.observedAt) : (showTitles ? row.title : null) || alias(row.id)}</strong>
                  <small>{[...row.origins].map(origin => productLabels[origin]).join(' · ')}</small></span>
                <span className="rank-bar" aria-hidden="true"><i style={{ width: pct(row.tokens / rankRows[0].tokens * 100).replace(',', '.').replace(' ', '') }}/></span>
                <span className="rank-value"><strong>{formatTokens(row.tokens)}</strong><small>{pct(row.tokens / volume * 100)}</small></span><ChevronRight size={14} className={opened === row.id ? 'down' : ''}/>
              </button>
              {opened === row.id && <div className="rank-detail"><p>{integer.format(row.tokens)} tokens en {row.count} registros del periodo.</p>
                {rank === 'thread' && <p>Modelos · {[...row.models].map(id => displayName(id, row.observedAt)).join(', ') || 'Desconocido'}{row.parent ? ' · Agente de ' + alias(row.parent) : ''}</p>}
                <p>Esfuerzo · {[...row.effort].map(([key, value]) => `${key} (${formatTokens(value)})`).join(', ')}</p>
                <p>Velocidad · {[...row.speed].map(([key, value]) => `${key} (${formatTokens(value)})`).join(', ')}</p>
                {rank === 'thread' && <button className="button secondary" onClick={() => setExclusions([...exclude, row.id])} type="button">Excluir conversación</button>}
              </div>}</div>)}
            </div> : <div className="ranking-empty"><span>Sin consumos registrados en este periodo.</span>
              {mode === 'local' && <button className="text-button" type="button" onClick={() => setSettings(true)}>Añadir datos <ArrowRight size={14}/></button>}</div>}
            {rankRows.length > (compact ? 3 : 5) && <button className="text-button all-rows" type="button" onClick={() => setShowAll(!showAll)}>{showAll ? 'Ver resumen' : 'Ver ranking completo'} <ChevronRight size={14}/></button>}
            {mode === 'local' && collection?.data.events.length && imported.events.length ? <p className="helper">El ranking muestra el colector. Las importaciones quedan guardadas por separado.</p> : null}
          </section>
          <aside className="card roast-card"><div className="roast-orbit" aria-hidden="true"/><div className="roast-copy">
            <span className="roast-emblem"><Flame size={23}/></span><h2>Roast me</h2>
            <p>Descubre cuándo ajustar el razonamiento o probar otra configuración, con evidencia de tus sesiones.</p>
            <button className="button primary" onClick={() => navigate('/roast')} type="button">Ver mi roast <ArrowRight size={17}/></button>
          </div></aside>
        </div>
      </>}
      <footer><span><i className={mode === 'demo' ? 'demo-dot' : 'muted-dot'}/>{mode === 'demo' ? 'Datos simulados' : 'Modo local'}{updatedAt && mode === 'local' ? ` · Última lectura a las ${clock(updatedAt, zone)}` : ''}</span>
        <span><Clock3 size={13}/>{zone}<span className="footer-divider">·</span> Catálogo {bundle.bundle_version}</span>
      </footer>
    </main>
    {settings && <Settings onClose={() => setSettings(false)} zone={zone} setZone={value => { setZone(value); savePreference('zone', value); }}
      privateMode={privateMode} onPrivacy={setPrivate} reserve={reserve} onReserve={value => { setReserve(value); savePreference('reserve', value); }}
      onImport={importFiles} onManual={addManual} data={realData} collector={availableCollector} busy={busy} captureFiles={captureFiles} captureAccount={captureAccount}
      scanAt={status?.scanAt ?? null} accountAt={status?.accountAt ?? null} gaps={status?.gaps ?? 0} accountError={status?.accountError ?? false}
      onCapture={changeCapture} onRefresh={() => void refresh(captureFiles, captureAccount)} onClear={clearData} exclusions={exclude.length}
      onRestore={() => setExclusions([])} onCatalog={changeCatalog} policyVersion={bundle.bundle_version}
      previousVersion={previousVersion} onCatalogRevert={revertCatalog}
      theme={theme} onTheme={value => { setTheme(value); savePreference('theme', value); }}
      allowFixed={mode === 'local' && fixedKey != null} fixed={fixed} onFixed={value => {
        if (!fixedKey) return;
        const next = value ? [...fixedWindows, fixedKey] : fixedWindows.filter(key => key !== fixedKey);
        setFixedWindows(next); savePreference('fixedWindows', next);
      }}/>}
  </div>;
}
