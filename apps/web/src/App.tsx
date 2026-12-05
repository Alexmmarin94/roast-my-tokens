import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, ArrowLeft, ArrowRight, BarChart3, CalendarClock, ChevronDown, ChevronRight, CircleMinus, Clock3, Database, EyeOff, Flame, Gauge, LayoutDashboard, Maximize, Minimize, RefreshCw, Settings2, Undo2 } from 'lucide-react';
import { catalog, modelName, validateCatalog } from '../../../packages/policies/catalog.ts';
import { activityBucketUnit, activityCycle, currentQuotaWindows, estimatePace, latestWindows, periodInterval, periods, quotaSegment, rankings, tokenBuckets, within } from '../../../packages/domain/analytics.ts';
import type { Period } from '../../../packages/domain/analytics.ts';
import { emptyData, importMetadata, mergeData, totalTokens } from '../../../packages/domain/data.ts';
import type { Availability, Dataset, Quota, UsageEvent } from '../../../packages/domain/data.ts';
import { conversationRoots } from '../../../packages/domain/conversations.ts';
import type { ThreadContexts, TurnActivity } from '../../../packages/domain/conversations.ts';
import type { Rollout } from '../../../packages/adapters/rollout.ts';
import { RequestExcerpt } from './RequestExcerpt.tsx';
import { mergeRolloutEvents, parseRollout, selectRollouts } from '../../../packages/adapters/rollout.ts';
import { findRoasts, findUsageTips, findWorkflowTips, roastLimit } from '../../../packages/domain/roast.ts';
import { demoAvailability, demoData, demoRequest, demoTasks } from '../../../fixtures/synthetic/demo.ts';
import { Pace } from './Pace.tsx';
import { QuotaWindows, readingTime } from './QuotaWindows.tsx';
import { ActivityChart } from './Charts.tsx';
import { CycleRange } from './CycleRange.tsx';
import { Connection } from './Connection.tsx';
import type { ConnectionProps } from './Connection.tsx';
import type { AccountState } from '../../../packages/adapters/app-server.ts';
import { logAccount } from '../../../packages/adapters/limits.ts';
import { Settings } from './Settings.tsx';
import { RoastResults } from './RoastResults.tsx';
import { taskEvidence } from '../../../packages/domain/tasks.ts';
import type { TaskEvidence } from '../../../packages/domain/tasks.ts';
import { clock, coverageHours, decimal, formatDate, formatTokens, integer, pct, productLabels, tokenShare, until, windowLabel } from './format.ts';
import { localData, readPreference, savedCollection, savePreference } from './storage.ts';

type View = '/' | '/compact' | '/roast';
type Status = { plan?: string | null; workspace?: string | null; files: number; gaps: number; scanAt: number | null; account: string | null; accountAt: number | null;
  accountState: AccountState; canChooseFolder: boolean; accountError: boolean; models: Availability[]; modelsAt: number | null };
type Insights = { contexts: ThreadContexts; titles: Record<string, string>; tasks: TaskEvidence[]; turns?: TurnActivity[] };
const noInsights: Insights = { contexts: {}, titles: {}, tasks: [], turns: [] };
type Collection = { data: Dataset; status: Status; insights?: Insights; selected?: boolean; discarded?: string[] };
const browserDemo = import.meta.env.MODE === 'browser-demo';
const route = (): View => location.pathname === '/compact' ? '/compact' : location.pathname === '/roast' ? '/roast' : '/';
const periodLabels: Record<Period, string> = { today: 'Day', week: 'Week', month: 'Month', cycle: 'Cycle' };

async function collectorRequest(path: string, method = 'GET'): Promise<Collection> {
  const options = { method, cache: 'no-store' as const, credentials: 'same-origin' as const };
  let response = await fetch('/api/' + path, options);
  if (response.status === 403 && method === 'GET') {
    await fetch('/', { cache: 'no-store', credentials: 'same-origin' });
    response = await fetch('/api/' + path, options);
  }
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) throw new Error('The local collector did not respond.');
  return await response.json() as Collection;
}

function readCatalog() {
  const override = readPreference<unknown>('catalog', null);
  try { return override ? validateCatalog(override) : catalog; } catch { return catalog; }
}

function PeriodPicker({ value, onChange, roast = false }: { value: Period; onChange: (value: Period) => void; roast?: boolean }) {
  return <div className="segmented" role="group" aria-label="Time range">
    {periods.map(period => <button key={period.id} type="button" aria-pressed={value === period.id} onClick={() => onChange(period.id)}>
      {roast ? periodLabels[period.id] : period.label}
    </button>)}
  </div>;
}

function Ring({ quota }: { quota: Quota | undefined }) {
  return <div className="ring" aria-label={quota ? pct(quota.used) + ' used' : 'Quota unavailable'}>
    <svg viewBox="0 0 186 186" aria-hidden="true">
      <defs><linearGradient id="meter" x1="0" x2="1" y1="0" y2="1"><stop stopColor="#f8cb7c"/><stop offset="1" stopColor="#e9a048"/></linearGradient></defs>
      <circle cx="93" cy="93" r="78" fill="none" stroke="#33312b" strokeWidth="10"/>
      {quota && <circle cx="93" cy="93" r="78" fill="none" stroke="url(#meter)" strokeWidth="10" strokeLinecap="round" pathLength="100"
        strokeDasharray={quota.used ? `${Math.min(100, quota.used)} 100` : '0 100'} opacity={quota.used > 0 ? 1 : 0} transform="rotate(-90 93 93)"/>}
    </svg>
    <div><strong>{quota ? <>{decimal.format(quota.used)}<small>%</small></> : '—'}</strong><span>{quota ? 'used' : 'no reading'}</span></div>
  </div>;
}

export default function App() {
  const [view, setView] = useState<View>(route);
  const [compact, setCompact] = useState(() => route() === '/compact' || readPreference('compact', false));
  const [previewMode, setPreviewMode] = useState<'demo' | 'local'>(() => readPreference('mode', 'demo'));
  const mode = browserDemo ? previewMode : 'local';
  useEffect(() => {
    document.title = `RoastMyTokens · ${view === '/roast' ? 'Roast me' : view === '/compact' ? 'Compact dashboard' : 'Usage dashboard'}`;
  }, [view]);
  const [period, setPeriod] = useState<Period>('week');
  const [roastPeriod, setRoastPeriod] = useState<Period>('week');
  const [insights, setInsights] = useState<Insights>(noInsights);
  const [importTitles, setImportTitles] = useState<Record<string, string>>({});
  const importedFiles = useRef(new Map<string, Map<string, File>>());
  const [importContexts, setImportContexts] = useState<ThreadContexts>({});
  const [importTurns, setImportTurns] = useState<TurnActivity[]>([]);
  const focusConversation = useRef<string | null>(null);
  const [collectorState, setCollectorState] = useState<'checking' | 'offline' | 'ready'>('checking');
  const [loginUrl, setLoginUrl] = useState<string | null>(null);
  const [autoInsights, setAutoInsights] = useState(() => readPreference('autoInsights', false));
  const insightsAllowed = useRef(autoInsights);
  const [taskRecords, setTaskRecords] = useState<TaskEvidence[]>([]);
  const [rank, setRank] = useState<'model' | 'thread'>('model');
  const [opened, setOpened] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(() => route() !== '/compact' && !readPreference('compact', false));
  const [showAll, setShowAll] = useState(false);
  const [settings, setSettings] = useState(false);
  const [zone, setZone] = useState(() => readPreference('zone', catalog.app_defaults.timezone));
  const [privateMode, setPrivateMode] = useState(() => readPreference('privacy', false));
  const [reserve, setReserve] = useState(() => readPreference('reserve', catalog.app_defaults.reserve_percentage_points));
  const [exclude, setExclude] = useState<string[]>(() => readPreference('excluded', []));
  const [showExcluded, setShowExcluded] = useState(false);
  const [percentageBasis, setPercentageBasis] = useState<'full' | 'included'>(() => readPreference('percentageBasis', 'full'));
  const [cycleStarts, setCycleStarts] = useState(() => readPreference<Record<string, { start: number; reset: number | null }>>('activityCycleStarts', {}) ?? {});
  const rankFocus = useRef<string | null>(null);
  useEffect(() => {
    if (!rankFocus.current) return;
    const target = document.getElementById(rankFocus.current) ?? document.getElementById('toggle-excluded') ?? document.getElementById('toggle-titles');
    target?.focus();
    rankFocus.current = null;
  }, [exclude]);
  const [bundle, setBundle] = useState(readCatalog);
  const [now, setNow] = useState(Date.now);
  const [demoClock] = useState(now);
  const [imported, setImported] = useState<Dataset>(emptyData);
  const legacyImportIds = useRef(new Set<string>());
  useEffect(() => {
    legacyImportIds.current = new Set(imported.events.filter(row => row.method === 'cumulative_delta').map(row => row.id));
  }, [imported.events]);
  const [collection, setCollection] = useState<Collection | null>(null);
  const [offlineData, setOfflineData] = useState<Dataset>(emptyData);
  const [offlineKnown, setOfflineKnown] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => readPreference('theme', 'dark'));
  const [fixedWindows, setFixedWindows] = useState<string[]>(() => readPreference('fixedWindows', []));
  const [previousVersion, setPreviousVersion] = useState(() => readPreference<{ bundle_version: string } | null>('previousCatalog', null)?.bundle_version);
  const receive = useCallback((response: Collection) => {
    setCollection({ data: response.data, status: response.status }); setCollectorState('ready');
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

  const reconnect = useCallback(async () => {
    try { receive(await collectorRequest('data')); } catch {
      setCollection(null); setCollectorState('offline');
      void savedCollection().then(data => { setOfflineData(data); setOfflineKnown(Boolean(data.quotas.length || data.events.length)); }, () => undefined);
    }
  }, [receive]);
  useEffect(() => {
    const onPop = () => { const path = route(); setView(path); if (path === '/compact') { setCompact(true); setExpanded(false); } };
    window.addEventListener('popstate', onPop);
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    void localData().then(setImported, () => { /* Demo works when browser storage is unavailable. */ });
    if (browserDemo) return () => { window.removeEventListener('popstate', onPop); clearInterval(timer); };
    void reconnect();
    window.addEventListener('online', reconnect);
    window.addEventListener('offline', reconnect);
    return () => { window.removeEventListener('popstate', onPop); window.removeEventListener('online', reconnect); window.removeEventListener('offline', reconnect); clearInterval(timer); };
  }, [reconnect]);
  useEffect(() => {
    if (browserDemo || collectorState !== 'offline') return;
    const timer = setInterval(() => { if (!document.hidden && navigator.onLine) void reconnect(); }, 10_000);
    return () => clearInterval(timer);
  }, [collectorState, reconnect]);
  useEffect(() => {
    if (collection?.status.accountState !== 'signing_in') { setLoginUrl(null); return; }
    const timer = setInterval(() => void reconnect(), 1800);
    return () => clearInterval(timer);
  }, [collection?.status.accountState, reconnect]);
  const availableCollector = collection != null;
  const queue = useRef({ files: false, account: false, retry: false });
  const refresh = useCallback(async (files: boolean, account: boolean, retry = false) => {
    if (!availableCollector || (!files && !account)) return;
    queue.current.files ||= files;
    queue.current.account ||= account; queue.current.retry ||= retry;
    if (running.current) return;
    running.current = true; setBusy(true); setNotice('');
    try {
      while (queue.current.files || queue.current.account) {
        const next = queue.current;
        queue.current = { files: false, account: false, retry: false };
        const details = insightsAllowed.current;
        const results = await Promise.allSettled([
          next.files ? collectorRequest('scan?insights=' + Number(details) + '&reconcile=' + Number(legacyImportIds.current.size > 0), 'POST').then(async response => {
            if (details && insightsAllowed.current && response.insights) setInsights(response.insights);
            const invalid = response.discarded?.filter(id => legacyImportIds.current.has(id));
            if (invalid?.length) setImported(await localData(emptyData, invalid));
            receive(response); return response;
          }) : Promise.resolve(null),
          next.account ? collectorRequest(next.retry ? 'account?retry=1' : 'account', 'POST').then(response => { receive(response); return response; }) : Promise.resolve(null),
        ]);
        if (results.some(result => result.status === 'fulfilled' && result.value)) {
          try { receive(await collectorRequest('data')); } catch { setNotice('The local collector did not respond.'); setCollection(null); setCollectorState('offline'); setOfflineKnown(true); }
        }
        if (results.some(result => result.status === 'rejected')) setNotice('One or more local sources could not be refreshed.');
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
  }, [mode, availableCollector, captureFiles, captureAccount, autoInsights, refresh]);

  const setSource = (value: 'demo' | 'local') => {
    if (browserDemo) { setPreviewMode(value); savePreference('mode', value); }
    setAccountChoice(''); setWindowChoice('');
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
  const realData = useMemo(() => {
    const collected = collection?.data ?? offlineData;
    const merged = mergeData(imported, { ...collected, events: [] });
    return { ...merged, events: mergeRolloutEvents(imported.events, collected.events) };
  }, [imported, collection, offlineData]);
  const data = mode === 'demo' ? demo : realData;
  const windowNow = mode === 'demo' ? Math.max(now, demoClock + 1) : now;
  const accounts = [...new Set(data.quotas.map(quota => quota.account))].sort();
  const accountState = collection?.status.accountState;
  const liveAccount = accountState === 'connected' ? collection?.status.account : null;
  const account = accounts.includes(accountChoice) ? accountChoice
    : accounts.find(id => id === liveAccount) ?? (captureAccount && accounts.includes(logAccount) ? logAccount : undefined) ?? data.quotas.reduce<Quota | undefined>((latest, item) => !latest || item.at >= latest.at ? item : latest, undefined)?.account;
  const accountQuotas = useMemo(() => data.quotas.filter(item => item.account === account), [data.quotas, account]);
  const allWindows = latestWindows(accountQuotas);
  const currentWindows = currentQuotaWindows(accountQuotas, captureAccount && account === liveAccount
    ? collection?.status.accountAt ?? null : null, windowNow, bundle.app_defaults.stale_after_seconds * 1000, mode === 'demo');
  const manual = allWindows.filter(row => row.provenance === 'user_entered' && (row.reset == null || row.reset > windowNow));
  const windows = currentWindows.length ? currentWindows : manual;
  const quota = windows.find(row => row.window === windowChoice) ?? windows.find(row => row.duration === 10080 && (mode === 'demo' || row.window.startsWith('codex:'))) ?? windows[0];
  const historyWindows = !quota ? allWindows : [];
  const pastPace = historyWindows.find(row => row.duration === 10080 && row.reset && row.reset > windowNow)
    ?? historyWindows.find(row => row.duration && row.reset && row.reset > windowNow);
  const fixedKey = quota?.provenance === 'provider_reported' && !quota.source && quota.reset && quota.duration ? quota.account + '/' + quota.window : null;
  const fixed = fixedKey != null && fixedWindows.includes(fixedKey);
  const inferredStart = fixed && quota?.reset && quota.duration ? quota.reset - quota.duration * 60_000 : null;
  const accountUnavailable = captureAccount && accountState && accountState !== 'connected' && accountState !== 'idle';
  const stale = Boolean(quota?.provenance === 'provider_reported'
    && (quota.source === 'session_log' || accountUnavailable || (!collection && offlineKnown) || now - quota.at > bundle.app_defaults.stale_after_seconds * 1000));
  const savedWindows = allWindows.filter(row => row.reset != null && row.reset > windowNow && row.at <= windowNow + 5_000);
  const weekly = allWindows.find(row => row.duration === 10080 && (mode === 'demo' || row.window.startsWith('codex:'))
    && row.at <= windowNow + 5000 && row.reset && row.reset + 7 * 86400000 > windowNow);
  const cycleChoices = windows.length ? [...windows, ...(weekly && !windows.some(row => row.window === weekly.window) ? [weekly] : [])] : allWindows;
  const cycleWindow = cycleChoices.find(row => row.window === windowChoice) ?? weekly ?? quota
    ?? savedWindows[0] ?? allWindows[0];
  const cycleScope = JSON.stringify([mode, account ?? '', cycleWindow?.window ?? '']);
  const currentReset = cycleWindow?.reset && cycleWindow.reset > windowNow ? cycleWindow.reset : null;
  const customCycle = cycleStarts[cycleScope];
  const automaticCycle = activityCycle(cycleWindow, windowNow, zone, null, !!cycleWindow && fixedWindows.includes(cycleWindow.account + '/' + cycleWindow.window),
    !!quota && quota.window === cycleWindow?.window, accountQuotas);
  const cycle = customCycle?.reset === currentReset
    ? activityCycle(cycleWindow, windowNow, zone, customCycle.start, fixed, !!quota, accountQuotas) : automaticCycle;
  function setCycleStart(start: number | null) {
    const next = { ...cycleStarts };
    if (start == null) delete next[cycleScope];
    else next[cycleScope] = { start, reset: currentReset };
    setCycleStarts(next); savePreference('activityCycleStarts', next);
  }
  const cycleControl = <CycleRange key={cycleScope + '/' + currentReset} cycle={cycle} reading={cycleWindow} choices={cycleChoices} onWindow={setWindowChoice}
    zone={zone} now={windowNow} onStart={setCycleStart}/>;
  const periodDetail = (selected: Period) => selected === 'cycle' && cycle.source === 'recent'
    ? 'Last 7 days · cycle dates unavailable' : periods.find(item => item.id === selected)?.detail;
  const segment = quota ? quotaSegment(accountQuotas, quota).map(row => fixed ? { ...row, semantics: 'fixed' as const, start: inferredStart } : row) : [];
  const pace = stale ? null : estimatePace(segment, windowNow, bundle.app_defaults, reserve);
  const interval = periodInterval(period, windowNow, zone, cycle.start);
  const roastInterval = periodInterval(roastPeriod, windowNow, zone, cycle.start);
  const chartQuotas = period === 'cycle' && cycle.source !== 'recent' && cycleWindow
    ? within(quota?.window === cycleWindow.window ? segment : quotaSegment(accountQuotas, cycleWindow), interval) : [];
  const contexts = useMemo(() => mode === 'demo' ? {} : { ...importContexts, ...(captureFiles && autoInsights ? insights.contexts : {}) }, [mode, importContexts, captureFiles, autoInsights, insights.contexts]);
  const roots = useMemo(() => conversationRoots(data.events, contexts), [data.events, contexts]);
  const rootOf = (id: string) => roots.get(id) ?? id;
  const excludedIds = useMemo(() => new Set(exclude), [exclude]);
  const included = (row: UsageEvent) => !excludedIds.has(row.thread) && !excludedIds.has(rootOf(row.thread));
  const periodEvents = within(data.events, interval);
  const active = exclude.length ? periodEvents.filter(included) : periodEvents;
  const volume = active.reduce((sum, item) => sum + totalTokens(item), 0);
  const fullVolume = exclude.length ? periodEvents.reduce((sum, item) => sum + totalTokens(item), 0) : volume;
  const denominator = percentageBasis === 'included' ? volume : fullVolume;
  const shareLabel = percentageBasis === 'included' ? 'included tokens' : 'period total';
  const excludedVolume = fullVolume - volume;
  const showExcludedMix = percentageBasis === 'full' && excludedVolume > 0;
  const bucketUnit = activityBucketUnit(period, cycle, cycleWindow, windowNow);
  const buckets = tokenBuckets(periodEvents, interval, period, zone, mode === 'demo', { unit: bucketUnit, include: exclude.length ? included : undefined });
  const rankRows = rankings(active, rank, roots);
  const unmetered = new Map<string, number>();
  if (rank === 'thread' && period === 'cycle' && mode === 'local') {
    const measured = new Set(periodEvents.filter(event => totalTokens(event) > 0).map(event => rootOf(event.thread)));
    const turns = [...importTurns, ...(captureFiles && autoInsights ? insights.turns ?? [] : [])];
    for (const turn of within(turns, interval)) {
      const root = rootOf(turn.thread);
      if (!measured.has(root) && !excludedIds.has(root) && !excludedIds.has(turn.thread)) unmetered.set(root, Math.max(unmetered.get(root) ?? 0, turn.at));
    }
  }
  const hasExcludedActivity = !rankRows.length && fullVolume > 0 && !volume;
  const unplaced = volume - buckets.reduce((n, bucket) => n + (bucket.value ?? 0), 0);
  const originalTokens = new Map<string, number>();
  if (rank === 'thread' && showExcluded && excludedIds.size) {
    for (const event of periodEvents) {
      const root = rootOf(event.thread);
      if (excludedIds.has(root)) originalTokens.set(root, (originalTokens.get(root) ?? 0) + totalTokens(event));
      // Older exclusions can name an agent whose parent has since become known.
      if (event.thread !== root && excludedIds.has(event.thread)) {
        originalTokens.set(event.thread, (originalTokens.get(event.thread) ?? 0) + totalTokens(event));
      }
    }
  }
  const rankLimit = showAll ? rankRows.length : compact ? 3 : 5;
  const visibleRanks = rankRows.slice(0, rankLimit).map((row, index) => ({ row, index }));
  if (rank === 'thread' && opened && !showAll) {
    const index = rankRows.findIndex(row => row.id === opened);
    if (index >= rankLimit) visibleRanks.push({ row: rankRows[index], index });
  }
  const activityProducts = Object.entries(active.reduce<Partial<Record<keyof typeof productLabels, number>>>((products, row) => {
    products[row.origin] = (products[row.origin] ?? 0) + totalTokens(row);
    return products;
  }, {})).sort((a, b) => b[1] - a[1]);
  const available = mode === 'demo' ? demoAvailability : captureAccount && collection?.status.modelsAt
    && now - collection.status.modelsAt < bundle.app_defaults.stale_after_seconds * 1000 ? collection.status.models : [];
  const roastEvents = view === '/roast' ? within(data.events, roastInterval).filter(included) : [];
  const reviewedTasks = mode === 'demo' ? demoTasks(roastEvents) : [...(autoInsights && captureFiles ? insights.tasks : []), ...taskRecords];
  const findings = view === '/roast'
    ? findRoasts(bundle, roastEvents, reviewedTasks, available, windowNow, roastPeriod) : [];
  const displayedAccount = (id: string) => {
    if (id === logAccount) return 'Session log (account unknown)';
    if (id === 'manual:default') return 'Manual account';
    if (id.startsWith('manual:')) return id.slice(7);
    return `Codex account ${id.slice(0, 5).toUpperCase()}`;
  };
  const alias = (id: string) => 'Session ' + id.replace(/^demo-/, '0').slice(-6).toUpperCase();
  const conversations = useMemo(() => new Map(rankings(data.events, 'thread').map(row => [row.id, row])), [data.events]);
  const demoThreads = useMemo(() => new Set(demo.events.map(row => row.thread)), [demo]);
  const excludedConversations = browserDemo ? exclude.filter(id => mode === 'demo' ? demoThreads.has(id) : conversations.has(id) || !demoThreads.has(id)) : exclude;
  const threadLabel = (id: string) => {
    if (privateMode) return alias(id);
    const row = conversations.get(id);
    const title = (mode === 'local' && captureFiles && autoInsights ? insights.titles[id] : undefined)
      ?? (mode === 'local' ? importTitles[id] : undefined) ?? row?.title;
    if (title) return title;
    const info = contexts[id];
    if (info?.agent) return info.agent;
    const kind = info?.isAgent || row?.origins.has('agents') ? 'Unlinked agent' : 'Untitled conversation';
    return [kind, info?.project, id.slice(-8)].filter(Boolean).join(' · ');
  };
  const readRequest = useCallback(async (id: string, turn: string | null) => {
    if (privateMode) return null;
    if (mode === 'demo') return demoRequest(id);
    if (availableCollector && autoInsights && captureFiles) {
      const response = await fetch('/api/request', { method: 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(turn ? [id, turn] : [id]) });
      if (response.ok) {
        const { text } = await response.json();
        if (typeof text === 'string') return text;
      }
    }
    for (const file of importedFiles.current.get(id)?.values() ?? []) {
      const request = parseRollout(await file.text(), true, true, turn).request;
      if (request) return request;
    }
    return null;
  }, [privateMode, mode, availableCollector, autoInsights, captureFiles]);
  function openConversation(id: string) {
    const root = rootOf(id);
    setRank('thread'); setOpened(root); setShowAll(true); setPeriod(roastPeriod); focusConversation.current = root;
    navigate(compact ? '/compact' : '/');
  }
  useEffect(() => {
    if (view === '/roast' || focusConversation.current == null) return;
    document.getElementById('thread-' + focusConversation.current)?.focus();
    focusConversation.current = null;
  }, [view]);
  const isAgent = (id: string) => Boolean(contexts[id]?.isAgent || conversations.get(id)?.origins.has('agents'));
  const slots = roastLimit(roastPeriod) - findings.length;
  const workflows = view === '/roast' && mode === 'local' && slots > 0 ? findWorkflowTips(bundle, roastEvents, reviewedTasks, windowNow, findings.map(tip => tip.kind)).slice(0, slots) : [];
  const usageTips = [...workflows, ...(view === '/roast' && mode === 'local' && workflows.length < slots
    ? findUsageTips(bundle, roastEvents, windowNow, slots - workflows.length, roots) : [])];
  const roastSessions = view === '/roast' ? rankings(roastEvents, 'thread').slice(0, 60).map(row => ({ id: row.id, label: threadLabel(row.id) })) : [];
  const status = collection?.status;
  const updatedAt = quota?.at ?? historyWindows[0]?.at ?? status?.scanAt;
  const supplement = useMemo(() => {
    const seen = new Set((collection?.data ?? offlineData).events.map(event => event.id));
    return seen.size > 0 && realData.events.some(event => !seen.has(event.id));
  }, [collection, offlineData, realData.events]);
  const sourceLabel = mode === 'demo' ? 'Simulated data' : supplement ? 'Device sessions and imports' : (collection?.data.events.length || offlineData.events.length) ? (!collection && offlineKnown ? 'Last saved sessions' : 'Sessions on this device') : imported.events.length ? 'Imported metadata' : 'No sessions imported';
  const displayName = (id: string | null, observedAt: number) => modelName(bundle, id, observedAt, available.find(model => model.id === id)?.name);

  function storeTaskRecords(records: TaskEvidence[]) {
    setTaskRecords(previous => [...new Map([...previous, ...records].map(record =>
      [JSON.stringify([record.thread, record.turn, record.kind]), record])).values()]);
    return records.length;
  }

  async function analyzeThreads(threads: string[]) {
    const response = await fetch('/api/analyze', { method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(threads) });
    if (!response.ok) throw new Error('Selected sessions could not be read.');
    return storeTaskRecords(taskEvidence.array().parse((await response.json()).tasks));
  }

  function rememberFiles(selected: Rollout[], files: Map<Rollout, File>) {
    setImportTurns(previous => [...new Map([...previous, ...selected.flatMap(page => page.turns)].map(t => [JSON.stringify([t.thread, t.turn]), t])).values()]);
    setImportTitles(previous => ({ ...previous, ...Object.fromEntries(selected.filter(row => row.preview).map(row => [row.thread!, row.preview!])) }));
    setImportContexts(previous => ({ ...previous, ...Object.fromEntries(selected.map(row => [row.thread!, row.context])) }));
    for (const [page, file] of files) if (page.thread) {
      const pages = importedFiles.current.get(page.thread) ?? new Map<string, File>();
      pages.set(JSON.stringify([file.name, file.size, file.lastModified]), file); importedFiles.current.set(page.thread, pages);
    }
  }
  async function analyzeFiles(files: File[]) {
    if (files.length > 20) throw new Error('Select up to 20 session files at a time.');
    const candidates = new Map<Rollout, File>();
    for (const file of files) {
      if (!file.name.toLowerCase().endsWith('.jsonl') || file.size > 64 * 1024 * 1024) throw new Error('Select plain Codex JSONL session files up to 64 MB.');
      candidates.set(parseRollout(await file.text(), true, true), file);
    }
    const selected = selectRollouts([...candidates.keys()]);
    rememberFiles(selected, candidates);
    const normalized = selected.flatMap(rollout => rollout.events);
    const discarded = selected.flatMap(page => page.discarded);
    if (normalized.length || discarded.length) {
      setImported(await localData({ version: 1, events: normalized, quotas: selected.flatMap(rollout => rollout.quotas) }, discarded));
      setSource('local');
    }
    return storeTaskRecords(selected.flatMap(rollout => rollout.tasks));
  }

  async function importFiles(files: File[]) {
    const rollouts = new Map<Rollout, File>();
    let incoming = emptyData;
    let gaps = 0;
    for (const file of files) {
      if (file.size > 64 * 1024 * 1024) throw new Error('Use the local collector for session files larger than 64 MB.');
      const body = await file.text();
      if (file.name.toLowerCase().endsWith('.jsonl')) {
        const rollout = parseRollout(body, true, true);
        if (!rollout.thread) throw new Error('One of the files does not contain a recognizable Codex session.');
        rollouts.set(rollout, file);
        gaps += rollout.gaps;
      } else {
        try { incoming = mergeData(incoming, importMetadata(JSON.parse(body))); }
        catch { throw new Error('Import a RoastMyTokens metadata export in JSON format.'); }
      }
    }
    const selected = selectRollouts([...rollouts.keys()]);
    incoming = mergeData(incoming, { version: 1, events: selected.flatMap(rollout => rollout.events), quotas: selected.flatMap(rollout => rollout.quotas) });
    const discarded = selected.flatMap(page => page.discarded);
    if (!incoming.events.length && !incoming.quotas.length && !discarded.length && !selected.some(page => page.turns.length)) throw new Error('No usable readings were found in the selected files.');
    rememberFiles(selected, rollouts);
    storeTaskRecords(selected.flatMap(rollout => rollout.tasks));
    setImported(await localData(incoming, discarded)); setSource('local'); setNow(Date.now());
    if (gaps) setNotice(`${gaps} imported records have partial coverage.`);
  }
  async function addManual(row: Quota) {
    setImported(await localData({ version: 1, events: [], quotas: [row] })); setSource('local');
    setAccountChoice(row.account); setWindowChoice(row.window); setNow(Date.now());
  }
  function changeCapture(type: 'files' | 'account', active: boolean) {
    if (type === 'files') { if (!active) changeInsights(false); setCaptureFiles(active); savePreference('captureFiles', active); }
    else { setCaptureAccount(active); savePreference('captureAccount', active); }
    if (active) setSource('local');
  }
  function changeInsights(value: boolean) {
    insightsAllowed.current = value; setAutoInsights(value); savePreference('autoInsights', value);
    if (!value) setInsights(noInsights);
    else changeCapture('files', true);
  }
  const connection: ConnectionProps = {
    connected: captureFiles && autoInsights && captureAccount, busy, accountEnabled: captureAccount,
    accountState: status?.accountState ?? 'idle', loginUrl,
    onConnect: () => { changeCapture('files', true); changeCapture('account', true); changeInsights(true); },
    onLogin: () => { void (async () => {
      try {
        const response = await fetch('/api/login', { method: 'POST', credentials: 'same-origin' });
        if (!response.ok) throw new Error();
        const { url } = await response.json();
        if (new URL(url).origin !== 'https://auth.openai.com') throw new Error();
        setLoginUrl(url); await reconnect();
      } catch { setNotice('Sign-in could not start. Check the Codex connection and try again.'); await reconnect(); }
    })(); },
    onCancelLogin: () => { void collectorRequest('login/cancel', 'POST').then(reconnect, reconnect); },
    onRetry: () => void refresh(false, true, true),
  };
  async function clearData() {
    if (availableCollector) setCollection(await collectorRequest('clear', 'POST'));
    await savedCollection('clear');
    changeInsights(false); setImportTitles({}); setImportContexts({}); setImportTurns([]); importedFiles.current.clear(); setLoginUrl(null);
    setOfflineData(emptyData); setOfflineKnown(false);
    setCaptureFiles(false); setCaptureAccount(false); savePreference('captureFiles', false); savePreference('captureAccount', false);
    setImported(await localData('clear')); setExclusions([]); setTaskRecords([]); setSource('local');
    setCycleStarts({}); savePreference('activityCycleStarts', {});
  }
  async function changeCatalog(file: File | null) {
    if (!file) {
      savePreference('previousCatalog', bundle); setPreviousVersion(bundle.bundle_version);
      setBundle(catalog); savePreference('catalog', null); return;
    }
    try {
      const next = validateCatalog(JSON.parse(await file.text()));
      if (next.bundle_version === bundle.bundle_version) throw new Error('This catalog version is already active.');
      savePreference('previousCatalog', bundle); setPreviousVersion(bundle.bundle_version);
      setBundle(next); savePreference('catalog', next);
    } catch (error) {
      if (error instanceof Error && error.message === 'This catalog version is already active.') throw error;
      throw new Error('The catalog failed validation. Check its schema, effective dates, and supported rules.');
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
      <nav aria-label="Main navigation" className="nav">
        <a href={compact ? '/compact' : '/'} aria-current={view !== '/roast' ? 'page' : undefined} onClick={event => { event.preventDefault(); navigate(compact ? '/compact' : '/'); }}><LayoutDashboard size={15}/> <span>Dashboard</span></a>
        <a href="/roast" aria-current={view === '/roast' ? 'page' : undefined} onClick={event => { event.preventDefault(); navigate('/roast'); }}><Flame size={15}/> <span>Roast me</span></a>
      </nav>
      <div className="header-actions">
        {browserDemo && <label className="source-select"><i className={mode === 'demo' ? 'demo-dot' : 'local-dot'}/><select aria-label="Data source" value={mode} onChange={event => setSource(event.target.value === 'demo' ? 'demo' : 'local')}>
          <option value="demo">Demo mode</option><option value="local">Local data</option>
        </select><ChevronDown size={13}/></label>}
        <button type="button" className="icon-btn settings-toggle" onClick={() => setSettings(true)} aria-label="Settings"><Settings2 size={18}/></button>
      </div>
    </div></header>
    <main>
      {notice && <div className="notice" role="status">{notice}</div>}
      {view === '/roast' ? <>
        <button className="text-button back-button" type="button" onClick={() => navigate(compact ? '/compact' : '/')}><ArrowLeft size={15}/> Back to dashboard</button>
        <section className="page-heading roast-heading"><div><div className="eyebrow"><Flame size={14}/> Usage review</div>
          <h1>Roast me<span>.</span></h1><p>Big settings, small tasks, and what to try next time.</p></div></section>
        <section className="roast-controls card"><div><PeriodPicker value={roastPeriod} onChange={setRoastPeriod} roast/><span>{periodDetail(roastPeriod)}</span></div>
          {roastPeriod === 'cycle' && cycleControl}</section>
        <RoastResults demo={mode === 'demo'} results={findings} limit={roastLimit(roastPeriod)}
          zone={zone} threadLabel={threadLabel} rootOf={rootOf} isAgent={isAgent} readRequest={privateMode ? undefined : readRequest} openConversation={openConversation} usageTips={usageTips} scanning={busy && captureFiles} hasEvents={roastEvents.length > 0}
          automatic={availableCollector && captureFiles && autoInsights} connection={availableCollector ? connection : undefined}
          sessions={roastSessions} collector={Boolean(availableCollector && collection?.status.scanAt)}
          analyze={analyzeThreads} analyzeFiles={analyzeFiles} clear={() => setTaskRecords([])} hasEvidence={taskRecords.length > 0}/>
      </> : <>
        <section className="page-heading"><div><div className="eyebrow"><Activity size={14}/> Usage dashboard</div>
          <h1>Your usage<span>.</span></h1><p>Track your quota and see where your tokens go.</p></div>
          <div className="page-actions">
            <button type="button" className={'button secondary compact-toggle' + (compact ? ' selected' : '')} aria-pressed={compact} onClick={toggleCompact}><Minimize size={15}/> <span>Compact</span></button>
            <button type="button" className="icon-btn full-toggle" aria-label="Full screen" onClick={() => {
              const action = document.fullscreenElement ? document.exitFullscreen() : fullscreenTarget.current?.requestFullscreen?.();
              if (action) void action.catch(() => setNotice('Full screen is unavailable in this browser.'));
              else setNotice('Full screen is unavailable in this browser.');
            }}><Maximize size={16}/></button>
            <button type="button" className="button secondary update-button" disabled={busy} onClick={() => mode === 'local' && availableCollector && (captureFiles || captureAccount)
              ? void refresh(captureFiles, captureAccount, true) : setSettings(true)}><RefreshCw size={15} className={busy ? 'spinning' : undefined}/> <span>{busy ? 'Refreshing' : 'Refresh'}</span></button>
          </div>
        </section>
        <div className="dashboard-grid">
          <section className="card quota-card" aria-labelledby="quota-title">
            <div className="card-heading"><h2 id="quota-title"><span className="section-icon"><Gauge size={17}/></span> Usage quota</h2>
              {windows.length > 0 && <label className="window-select"><select aria-label="Quota window" value={quota?.window} onChange={event => setWindowChoice(event.target.value)}>
                {windows.map(window => <option key={window.window} value={window.window}>{windowLabel(window)}{windows.filter(other => windowLabel(other) === windowLabel(window)).length > 1 ? ' · ' + window.name : ''}</option>)}
              </select><ChevronDown size={13}/></label>}
            </div>
            {mode === 'local' && accounts.length > 1 && <label className="window-select account-select"><select aria-label="Quota account" value={account} onChange={event => { setAccountChoice(event.target.value); setWindowChoice(''); }}>
              {accounts.map(id => <option key={id} value={id}>{displayedAccount(id)}</option>)}
            </select><ChevronDown size={13}/></label>}
            <div className={quota ? "quota-main" : "quota-main empty-quota"}>{quota && <Ring quota={quota}/>}<div className="quota-meta">
              {quota ? <>
                <div className="remaining"><span className="small-label">{quota.source === 'session_log' ? 'REMAINING AT LAST READING' : 'REMAINING'}</span><strong>{pct(Math.max(0, 100 - quota.used))}</strong></div>
                <div className="reset"><CalendarClock size={16}/><div><span className="small-label">NEXT RESET</span><strong>{quota.reset ? (quota.reset > windowNow ? 'In ' + until(quota.reset, windowNow) : 'Reset time passed') : 'Unknown'}</strong>
                  {quota.reset && <small>{formatDate(quota.reset, zone, { weekday: 'short', day: 'numeric', month: 'short' })} · {clock(quota.reset, zone)}</small>}</div></div>
              </> : <div><strong>{busy && captureAccount ? 'Checking current quota…' : 'Quota unavailable'}</strong>{availableCollector ? <Connection {...connection}/> : <><p className="helper">{browserDemo ? 'Import a session file or add a reading.' : collectorState === 'checking' ? 'Connecting to the local collector…' : 'The local collector is offline.'}</p><button className="text-button" onClick={() => browserDemo ? setSettings(true) : void reconnect()} type="button">{browserDemo ? 'Set up' : 'Reconnect'} <ArrowRight size={14}/></button></>}</div>}
            </div></div>
            {quota && availableCollector && (!connection.connected || (captureAccount && connection.accountState !== 'connected')) && <Connection {...connection}/>}
            {quota && <div className="meter-note"><span><i className="muted-dot"/>{mode === 'demo' ? 'Simulated quota' : quota.provenance === 'user_entered' ? 'Manual reading' : ['Live Codex', status?.plan, status?.workspace].filter(Boolean).join(' · ')}</span>
              <span>Checked {readingTime(quota.at, zone)}</span></div>}
            {currentWindows.length > 1 && <QuotaWindows rows={currentWindows.filter(row => row !== quota)} zone={zone} now={now}/>}
            {historyWindows.length > 0 && <details className="quota-history" open><summary>Last recorded quota</summary>
              <p>{account === logAccount ? 'Codex session log · account unknown' : 'Saved reading · ' + displayedAccount(historyWindows[0].account)}</p>
              <p>These percentages describe the recorded time. The current allowance is unknown.</p>
              <QuotaWindows rows={historyWindows} zone={zone} now={now} history/>{pastPace && <Pace quota={pastPace} now={pastPace.at} zone={zone} historical/>}</details>}
            <Pace quota={quota} now={windowNow} zone={zone} historical={stale || (quota?.provenance === 'user_entered' && windowNow - quota.at > 300000)}
              cycle={quota?.window === cycleWindow?.window ? automaticCycle : undefined}/>
            {pace && !compact && <details className="helper"><summary>Estimate from recent readings</summary>
              <p>If usage continues as it did over the last {coverageHours(pace.coverage)}, you would use {pct(pace.projected)} of this allowance by reset.</p></details>}
          </section>
          <section className="card activity-card" aria-labelledby="activity-title">
            <div className="card-heading"><h2 id="activity-title"><span className="section-icon"><BarChart3 size={17}/></span> Usage over time</h2>
              <button type="button" className="icon-btn collapse-toggle" onClick={() => setExpanded(!expanded)} aria-expanded={expanded} aria-controls="activity-content" aria-label={expanded ? 'Collapse usage chart' : 'Expand usage chart'}><ChevronDown size={17} className={expanded ? 'up' : ''}/></button>
            </div>
            <PeriodPicker value={period} onChange={setPeriod}/>
            {period === 'cycle' && cycleControl}
            <div className="activity-total"><strong>{periodEvents.length || mode === 'demo' ? formatTokens(volume) : '—'}</strong>
              <span>{excludedVolume > 0 ? 'included tokens · ' + integer.format(fullVolume) + ' in the full period' : 'observed tokens'}</span></div>
            <div id="activity-content"><ActivityChart compact={!expanded} key={period} buckets={buckets} quotas={chartQuotas}
              period={period} unit={bucketUnit} denominator={denominator} shareLabel={shareLabel} zone={zone} pace={quota?.window === cycleWindow?.window ? pace : null}/></div>
            {unplaced > 0 && <p className="helper">{integer.format(unplaced)} included tokens span multiple columns. Their exact timing is unknown.</p>}
            {denominator > 0 && <div className="product-activity">
              <div className="activity-strip" aria-label="Observed token breakdown">
                {activityProducts.map(([origin, count]) => <span key={origin} className={'product-' + origin} style={{ flexGrow: count }} title={`${productLabels[origin as keyof typeof productLabels]} · ${tokenShare(count, denominator)} of ${shareLabel}`}/>)}
                {showExcludedMix && <span className="product-excluded" style={{ flexGrow: excludedVolume }} title={'Excluded · ' + tokenShare(excludedVolume, fullVolume) + ' of period total'}/>}
              </div>
              <div className="product-legend">{activityProducts.map(([key]) => <span key={key}><i className={'product-' + key}/>{productLabels[key as keyof typeof productLabels]}</span>)}
                {showExcludedMix && <span><i className="product-excluded"/>Excluded</span>}</div>
            </div>}
            {!expanded && <p className="helper">{sourceLabel}</p>}
          </section>
          <section className="card ranking-card" aria-labelledby="ranking-title">
            <div className="card-heading"><h2 id="ranking-title"><span className="section-icon"><Database size={16}/></span> Top usage</h2>
              <div className="segmented ranking-tabs" role="group" aria-label="Rank usage by">
                <button aria-pressed={rank === 'model'} onClick={() => { setRank('model'); setOpened(null); setShowAll(false); }} type="button">By model</button>
                <button aria-pressed={rank === 'thread'} onClick={() => { setRank('thread'); setOpened(null); setShowAll(false); }} type="button">By conversation</button>
              </div></div>
            <div className="ranking-caption"><span>{periodDetail(period)} · {sourceLabel}</span>
              <div className="ranking-actions"><button id="toggle-titles" type="button" className="text-button privacy-toggle" aria-pressed={privateMode} aria-label={privateMode ? 'Show conversation titles' : 'Hide conversation titles'} onClick={() => setPrivate(!privateMode)}><EyeOff size={15}/>{rank === 'thread' && (privateMode ? 'Show titles' : 'Hide titles')}</button>
                {rank === 'thread' && excludedConversations.length > 0 && <button id="toggle-excluded" type="button" className="text-button" aria-expanded={showExcluded} aria-controls="excluded-conversations" onClick={() => setShowExcluded(!showExcluded)}>
                  <Undo2 size={15}/> Restore excluded ({excludedConversations.length})
                </button>}
              </div></div>
            {(rank === 'thread' || excludedConversations.length > 0) && <div className="share-controls"><span>Share of</span>
              <div className="segmented" role="group" aria-label="Percentage basis">
                {(['full', 'included'] as const).map(basis => <button key={basis} type="button" aria-pressed={percentageBasis === basis}
                  onClick={() => { setPercentageBasis(basis); savePreference('percentageBasis', basis); }}>
                  {basis === 'full' ? 'Full period' : 'Included only'}</button>)}
              </div></div>}
            {rank === 'thread' && period === 'cycle' && <div className="cycle-coverage">
              <strong>{rankRows.length} {rankRows.length === 1 ? 'conversation' : 'conversations'} with measured tokens · {cycleWindow && cycle.source !== 'recent' ? windowLabel(cycleWindow) : 'Activity range'}</strong>
              <span>{readingTime(cycle.start, zone)} to {readingTime(windowNow, zone)} ({zone})</span>
              {mode === 'local' && <details><summary>Which activity is included?</summary>
                <p>These totals use dated token records from local Codex sessions and imports. Account quota can also include ChatGPT and work on other devices.</p>
                {collection?.status.scanAt && <p>Last scan {readingTime(collection.status.scanAt, zone)} · {collection.status.files} session files · {collection.status.gaps} gaps in the records.</p>}
                <button className="text-button" type="button" onClick={() => setSettings(true)}>Check data sources</button>
              </details>}</div>}
            {rank === 'thread' && excludedConversations.length > 0 && <ul id="excluded-conversations" aria-label="Excluded conversations" hidden={!showExcluded}>
              {excludedConversations.map(id => <li key={id}><span>{threadLabel(id)}
                <small>{originalTokens.has(id) ? integer.format(originalTokens.get(id)!) + ' tokens · ' + tokenShare(originalTokens.get(id)!, fullVolume) + ' of period total'
                  : 'No recorded activity in this period'}</small></span><button id={'restore-thread-' + id} type="button" className="text-button"
                aria-label={'Restore ' + threadLabel(id)} onClick={() => {
                  rankFocus.current = 'thread-' + id;
                  setOpened(id); setExclusions(exclude.filter(thread => thread !== id));
                }}><Undo2 size={14}/> Restore</button></li>)}
            </ul>}
            {rankRows.length ? <div className={rank === 'thread' ? 'ranking-list thread-ranking' : 'ranking-list'}>
              {visibleRanks.map(({ row, index }) => <div className="rank-item" key={row.id}><div className="rank-line"><button className="rank-row" id={rank === 'thread' ? 'thread-' + row.id : undefined} type="button" aria-expanded={opened === row.id}
                onClick={() => setOpened(opened === row.id ? null : row.id)}>
                <span className="rank-index">{String(index + 1).padStart(2, '0')}</span>
                <span className="rank-name"><strong>{rank === 'model' ? displayName(row.model, row.observedAt) : threadLabel(row.id)}</strong>
                  <small>{rank === 'thread' && !privateMode && contexts[row.id]?.project ? contexts[row.id].project + ' · ' : ''}{rank === 'thread' && !row.threads.has(row.id) ? 'Linked agent activity only' : [...row.origins].map(origin => productLabels[origin]).join(' · ')}</small>
                  {rank === 'thread' && period === 'cycle' && <small>Last counted {readingTime(row.observedAt, zone)}</small>}</span>
                <span className="rank-bar" aria-hidden="true"><i style={{ width: (denominator ? row.tokens / denominator * 100 : 0) + '%' }}/></span>
                <span className="rank-value"><strong>{formatTokens(row.tokens)}</strong><small>{tokenShare(row.tokens, denominator)}</small></span><ChevronRight size={14} className={opened === row.id ? 'down' : ''}/>
              </button>
              {rank === 'thread' && <button className="exclude-row" type="button" aria-label={'Exclude ' + threadLabel(row.id)} onClick={() => {
                rankFocus.current = 'restore-thread-' + row.id;
                setOpened(null); setShowExcluded(true); setExclusions([...exclude, row.id]);
              }}><CircleMinus size={13}/> Exclude</button>}</div>
              {opened === row.id && <div className="rank-detail"><p>{integer.format(row.tokens)} tokens across {row.count} records in this period.
                {denominator > 0 && <> {tokenShare(row.tokens, denominator)} of {shareLabel} ({integer.format(denominator)} tokens).</>}</p>
                {rank === 'thread' && <>
                  <h3>{threadLabel(row.id)}</h3>
                  <p>{!privateMode && contexts[row.id]?.project && <>Project · {contexts[row.id].project} · </>}Counted activity from {readingTime(row.firstAt, zone)} to {readingTime(row.observedAt, zone)}.</p>
                  {!privateMode && !isAgent(row.id) && <RequestExcerpt thread={row.id} read={readRequest}/>}
                  {isAgent(row.id) && rootOf(row.id) === row.id && <p>Codex did not record the parent conversation for this agent.</p>}
                  <p>Models · {[...row.models].map(id => displayName(id, row.observedAt)).join(', ') || 'Unknown'}</p>
                  {(row.threads.size > 1 || !row.threads.has(row.id)) && <div className="agent-breakdown"><strong>Usage within this conversation</strong>
                    <ul><li>Direct activity · {integer.format(row.threads.get(row.id) ?? 0)} tokens</li>
                    {[...row.threads].filter(([id]) => id !== row.id).sort((a, b) => b[1] - a[1]).map(([id, n]) =>
                      <li key={id}>Agent · {threadLabel(id)} · {integer.format(n)} tokens</li>)}</ul></div>}
                  {!privateMode && !insights.titles[row.id] && !importTitles[row.id] && !conversations.get(row.id)?.title &&
                    <p>Codex did not supply a conversation title here. Thread ID · {row.id}</p>}
                </>}
                <p>Effort · {[...row.effort].map(([key, value]) => `${key} (${formatTokens(value)})`).join(', ')}</p>
                <p>Speed · {[...row.speed].map(([key, value]) => `${key} (${formatTokens(value)})`).join(', ')}</p>
              </div>}</div>)}
            </div> : <div className="ranking-empty"><span>{hasExcludedActivity ? 'All conversations with activity in this period are excluded.' : unmetered.size ? 'No token counts recorded for these turns.' : 'No usage recorded in this period.'}</span>
              {mode === 'local' && !hasExcludedActivity && <button className="text-button" type="button" onClick={() => setSettings(true)}>Add data <ArrowRight size={14}/></button>}</div>}
            {rankRows.length > (compact ? 3 : 5) && <button className="text-button all-rows" type="button" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show fewer' : 'Show all'} <ChevronRight size={14}/></button>}
            {unmetered.size > 0 && <details className="cycle-coverage" open><summary>Conversations with activity but no measured tokens ({unmetered.size})</summary>
              <p>Codex recorded a user turn in this range. Its token share is unknown.</p>
              <ul>{[...unmetered].sort((a, b) => b[1] - a[1]).map(([id, at]) => <li key={id}>{threadLabel(id)} · {readingTime(at, zone)}</li>)}</ul>
            </details>}
            {mode === 'local' && collection?.data.events.length && imported.events.length ? <p className="helper">Matching usage records from the device and imports are counted once.</p> : null}
          </section>
          <aside className="card roast-card"><div className="roast-orbit" aria-hidden="true"/><div className="roast-copy">
            <span className="roast-emblem"><Flame size={23}/></span><h2>Roast me</h2>
            <p>See which settings are worth trying, based on the usage your sessions actually recorded.</p>
            <button className="button primary" onClick={() => navigate('/roast')} type="button">Roast my usage <ArrowRight size={17}/></button>
          </div></aside>
        </div>
      </>}
      <footer><span><i className={mode === 'demo' ? 'demo-dot' : 'muted-dot'}/>{mode === 'demo' ? 'Simulated data' : 'Local mode'}{updatedAt && mode === 'local' ? ` · Last reading at ${clock(updatedAt, zone)}` : ''}</span>
        <span><Clock3 size={13}/>{zone}<span className="footer-divider">·</span> Catalog {bundle.bundle_version}</span>
      </footer>
    </main>
    {settings && <Settings onClose={() => setSettings(false)} zone={zone} setZone={value => { setZone(value); savePreference('zone', value); }}
      privateMode={privateMode} onPrivacy={setPrivate} reserve={reserve} onReserve={value => { setReserve(value); savePreference('reserve', value); }}
      onImport={importFiles} onManual={addManual} data={realData} collector={availableCollector} busy={busy} captureFiles={captureFiles} captureAccount={captureAccount}
      scanAt={status?.scanAt ?? null} accountAt={status?.accountAt ?? null} gaps={status?.gaps ?? 0}
      browserDemo={browserDemo} connection={connection} collectorState={collectorState} onReconnect={reconnect} autoInsights={autoInsights} onInsights={changeInsights} files={status?.files ?? 0}
      onFolder={status?.canChooseFolder ? async () => {
        const response = await collectorRequest('folder', 'POST').catch(() => { throw new Error('Choose a Codex home containing sessions or archived_sessions.'); });
        if (response.selected) { setInsights(noInsights); changeCapture('files', true); await refresh(true, false); }
      } : undefined}
      onCapture={changeCapture} onRefresh={() => void refresh(captureFiles, captureAccount, true)} onClear={clearData} exclusions={exclude.length}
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
