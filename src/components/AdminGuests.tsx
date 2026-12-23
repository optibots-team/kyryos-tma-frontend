// ============================================================
// components/AdminGuests.tsx — вкладка «Гости» (админка и сканер хостес)
//
// API: admin-api (подпись init_data)
//   { action: 'list_all_events' }                         → { events: [{ id, title, event_date }] }
//   { action: 'event_attendees', event_id }               → { event, scope, summary, attendees }
//   { action: 'manual_checkin', event_id, ticket_id }     → { success } | { success:false, error }
//
// Сервер сам решает, какие поля отдать роли: цены — админу и промоутеру,
// телефон и email — только админу. Поля, которых нет в ответе, не показываем.
// ============================================================
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Search, RefreshCw, Download, CheckCircle2, X } from 'lucide-react';
import CategoryBadge, { CATEGORY_COLORS, normCategory } from './CategoryBadge';

const API_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/admin-api`;

type Attendee = {
  ticket_id: string;
  ticket_code: string;
  name?: string | null;
  username?: string | null;
  telegram_link?: string | null;
  telegram_id?: string | number | null;
  is_web_guest?: boolean;
  pool?: string | null;
  pool_label?: string | null;     // готовая подпись «BACKSTAGE · 1-я партия»
  category?: string | null;       // FAN | BACKSTAGE
  is_promo_pool?: boolean;
  access_category?: string | null;
  checked_in?: boolean;
  checked_in_at?: string | null;
  checkin_method?: 'scan' | 'manual' | string | null;
  scanned_by?: string | null;
  // админ и промоутер
  price?: number | null;
  order_total?: number | null;
  order_quantity?: number | null;
  price_includes_fee?: boolean;
  promo_code?: string | null;
  promoter?: string | null;
  channel?: 'app' | 'payment_link' | 'free_code' | string | null;
  purchased_at?: string | null;
  // только админ
  phone?: string | null;
  email?: string | null;
};

type PoolRow = { pool: string; pool_label?: string; category?: string; is_promo_pool?: boolean; issued: number; checked_in: number; revenue?: number };
type CategoryRow = { category: string; issued: number; checked_in: number; revenue?: number };
type Summary = { issued: number; checked_in: number; revenue?: number; by_pool?: PoolRow[]; by_category?: CategoryRow[] };

const poolKey = (g: { pool?: string | null; pool_label?: string | null }) => g.pool_label || g.pool || '';
const catOf = (g: { category?: string | null; access_category?: string | null }) => normCategory(g.category || g.access_category);

// ---------- тексты ----------
const TEXTS = {
  ru: {
    title: 'Гости', back: 'Назад', event: 'Мероприятие', loading: 'Загрузка…', noEvents: 'Нет мероприятий',
    issued: 'Билетов', checkedIn: 'Пришли', revenue: 'Выручка', pools: 'По пулам', pool: 'Пул',
    search: 'Имя, ник или код', allPools: 'Все пулы', allStatus: 'Все', came: 'Пришли', notCame: 'Не пришли',
    allChannels: 'Любая покупка', chApp: 'В приложении', chLink: 'Ссылка на оплату', chFree: 'Бесплатный код',
    csv: 'Выгрузить CSV', refresh: 'Обновить', checkin: 'Отметить вход',
    confirm: (n: string) => `Отметить вход гостя ${n}?`, cameAt: 'пришёл', scan: 'скан', manual: 'вручную',
    withFee: 'с комиссией', webGuest: 'без Telegram', empty: 'Никого не нашли', shown: 'Показано',
    error: 'Не удалось загрузить список',
    all: 'Все', total: 'Всего', promoPool: 'промо', noName: 'Гость без имени', promo: 'Код', promoter: 'Промоутер',
  },
  ua: {
    title: 'Гості', back: 'Назад', event: 'Захід', loading: 'Завантаження…', noEvents: 'Немає заходів',
    issued: 'Квитків', checkedIn: 'Прийшли', revenue: 'Виручка', pools: 'За пулами', pool: 'Пул',
    search: 'Ім’я, нік або код', allPools: 'Усі пули', allStatus: 'Усі', came: 'Прийшли', notCame: 'Не прийшли',
    allChannels: 'Будь-яка покупка', chApp: 'У застосунку', chLink: 'Посилання на оплату', chFree: 'Безкоштовний код',
    csv: 'Вивантажити CSV', refresh: 'Оновити', checkin: 'Відмітити вхід',
    confirm: (n: string) => `Відмітити вхід гостя ${n}?`, cameAt: 'прийшов', scan: 'скан', manual: 'вручну',
    withFee: 'з комісією', webGuest: 'без Telegram', empty: 'Нікого не знайшли', shown: 'Показано',
    error: 'Не вдалося завантажити список',
    all: 'Усі', total: 'Усього', promoPool: 'промо', noName: 'Гість без імені', promo: 'Код', promoter: 'Промоутер',
  },
  en: {
    title: 'Guests', back: 'Back', event: 'Event', loading: 'Loading…', noEvents: 'No events',
    issued: 'Tickets', checkedIn: 'Checked in', revenue: 'Revenue', pools: 'By pool', pool: 'Pool',
    search: 'Name, username or code', allPools: 'All pools', allStatus: 'All', came: 'Checked in', notCame: 'Not yet',
    allChannels: 'Any purchase', chApp: 'In app', chLink: 'Payment link', chFree: 'Free code',
    csv: 'Export CSV', refresh: 'Refresh', checkin: 'Check in',
    confirm: (n: string) => `Check in ${n}?`, cameAt: 'in', scan: 'scan', manual: 'manual',
    withFee: 'incl. fee', webGuest: 'no Telegram', empty: 'No guests found', shown: 'Shown',
    error: 'Could not load the list',
    all: 'All', total: 'Total', promoPool: 'promo', noName: 'Unnamed guest', promo: 'Code', promoter: 'Promoter',
  },
};

const pickLang = (l?: string) => {
  const s = (l || 'ru').slice(0, 2);
  return s === 'uk' || s === 'ua' ? 'ua' : s === 'en' ? 'en' : 'ru';
};

// ---------- helpers ----------
const fmtTime = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Warsaw' }) : '';
const fmtMoney = (v?: number | null) =>
  v === null || v === undefined ? '' : `${Number(v).toLocaleString('pl-PL', { maximumFractionDigits: 2 })} PLN`;
const guestName = (a: Attendee) =>
  a.name || (a.username ? `@${a.username}` : a.telegram_id ? `ID ${a.telegram_id}` : a.ticket_code);


function openTelegram(a: Attendee) {
  const tg = window.Telegram?.WebApp;
  const url = a.telegram_link || (a.username ? `https://t.me/${a.username}` : '');
  if (!url) return;
  if (url.startsWith('https://t.me/') && tg?.openTelegramLink) tg.openTelegramLink(url);
  else if (tg?.openLink) tg.openLink(url);
  else window.open(url, '_blank');
}

function askConfirm(text: string): Promise<boolean> {
  const tg = window.Telegram?.WebApp;
  if (tg?.showConfirm) return new Promise(res => tg.showConfirm(text, (ok: boolean) => res(!!ok)));
  return Promise.resolve(window.confirm(text));
}

async function api(action: string, payload: Record<string, any> = {}) {
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, init_data: window.Telegram?.WebApp?.initData || '', ...payload }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.success === false) throw new Error(data?.error || `Error ${res.status}`);
  return data;
}

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// ============================================================
export default function AdminGuests({ role, onClose }: { role: string | null; onClose?: () => void }) {
  const { i18n } = useTranslation();
  const tx = TEXTS[pickLang(i18n.language)];
  const isAdmin = role === 'admin';

  const [events, setEvents] = useState<{ id: string; title: string; event_date: string }[]>([]);
  const [eventId, setEventId] = useState('');
  const [summary, setSummary] = useState<Summary | null>(null);
  const [guests, setGuests] = useState<Attendee[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyTicket, setBusyTicket] = useState<string | null>(null);
  const [rowError, setRowError] = useState<{ id: string; msg: string } | null>(null);

  const [q, setQ] = useState('');
  const [poolF, setPoolF] = useState('');
  const [statusF, setStatusF] = useState<'' | 'in' | 'out'>('');
  const [channelF, setChannelF] = useState('');
  const [catF, setCatF] = useState(''); // '' | FAN | BACKSTAGE

  // события
  useEffect(() => {
    api('list_all_events')
      .then(d => {
        const list = d.events || [];
        setEvents(list);
        if (list.length) setEventId(list[0].id);
      })
      .catch(e => setError(e.message || tx.error));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const load = async (id = eventId) => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const d = await api('event_attendees', { event_id: id });
      setSummary(d.summary || null);
      setGuests(Array.isArray(d.attendees) ? d.attendees : []);
    } catch (e: any) {
      setError(e.message || tx.error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (eventId) load(eventId);
    setPoolF(''); setStatusF(''); setChannelF(''); setCatF(''); setQ('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId]);

  const hasPrices = useMemo(() => guests.some(g => g.price !== undefined) || summary?.revenue !== undefined, [guests, summary]);
  const hasChannel = useMemo(() => guests.some(g => g.channel), [guests]);
  // Категории события (FAN / BACKSTAGE): из summary.by_category или из самих гостей
  const categories = useMemo(() => {
    const fromSummary = (summary?.by_category || []).map(c => normCategory(c.category));
    const fromGuests = guests.map(catOf).filter(Boolean);
    return Array.from(new Set<string>([...fromSummary, ...fromGuests])).filter(Boolean);
  }, [summary, guests]);
  const hasCategories = categories.length > 1;

  // Партии для фильтра — с учётом выбранной категории
  const pools = useMemo(() => {
    const fromSummary = (summary?.by_pool || [])
      .filter(p => !catF || normCategory(p.category) === catF)
      .map(p => poolKey(p));
    const fromGuests = guests.filter(g => !catF || catOf(g) === catF).map(poolKey);
    return Array.from(new Set([...fromSummary, ...fromGuests])).filter(Boolean);
  }, [summary, guests, catF]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return guests.filter(g => {
      if (catF && catOf(g) !== catF) return false;
      if (poolF && poolKey(g) !== poolF) return false;
      if (statusF === 'in' && !g.checked_in) return false;
      if (statusF === 'out' && g.checked_in) return false;
      if (channelF && g.channel !== channelF) return false;
      if (needle) {
        const hay = `${g.name || ''} ${g.username || ''} ${g.ticket_code || ''}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [guests, q, poolF, statusF, channelF, catF]);

  const handleCheckin = async (g: Attendee) => {
    if (!(await askConfirm(tx.confirm(guestName(g))))) return;
    setBusyTicket(g.ticket_id);
    setRowError(null);
    try {
      await api('manual_checkin', { event_id: eventId, ticket_id: g.ticket_id });
      const now = new Date().toISOString();
      setGuests(prev => prev.map(x => x.ticket_id === g.ticket_id
        ? { ...x, checked_in: true, checked_in_at: now, checkin_method: 'manual' } : x));
      setSummary(s => s ? {
        ...s,
        checked_in: s.checked_in + 1,
        by_pool: s.by_pool?.map(p => poolKey(p) === poolKey(g) ? { ...p, checked_in: p.checked_in + 1 } : p),
        by_category: s.by_category?.map(c => normCategory(c.category) === catOf(g) ? { ...c, checked_in: c.checked_in + 1 } : c),
      } : s);
      window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.('success');
    } catch (e: any) {
      setRowError({ id: g.ticket_id, msg: e.message });
      window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.('error');
    } finally {
      setBusyTicket(null);
    }
  };

  const exportCsv = () => {
    const cols: (keyof Attendee)[] = [
      'name', 'username', 'telegram_id', 'phone', 'email', 'ticket_code', 'category', 'pool', 'pool_label', 'is_promo_pool', 'access_category',
      'price', 'price_includes_fee', 'order_total', 'order_quantity', 'promo_code', 'promoter', 'channel',
      'purchased_at', 'checked_in', 'checked_in_at', 'checkin_method', 'scanned_by',
    ];
    const used = cols.filter(c => guests.some(g => g[c] !== undefined));
    const lines = [used.join(';'), ...filtered.map(g => used.map(c => csvCell(g[c])).join(';'))];
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const ev = events.find(e => e.id === eventId);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `guests-${(ev?.title || 'event').replace(/[^\w-]+/g, '_')}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  const channelLabel = (c?: string | null) =>
    c === 'app' ? tx.chApp : c === 'payment_link' ? tx.chLink : c === 'free_code' ? tx.chFree : c || '';

  const selectCls = 'bg-surface-container border border-outline-variant/40 rounded-xl px-3 py-2.5 text-xs font-bold text-on-surface focus:outline-none focus:border-[#A50021] min-w-0';

  return (
    <div className="space-y-5">
      {onClose && (
        <div className="flex items-center gap-3">
          <button onClick={onClose} aria-label={tx.back} className="w-10 h-10 rounded-xl bg-surface border border-outline-variant/40 flex items-center justify-center text-on-surface active:scale-95">
            <ArrowLeft size={18} />
          </button>
          <h2 className="font-headline font-extrabold text-2xl text-on-surface">{tx.title}</h2>
        </div>
      )}

      {/* Выбор события */}
      <div className="flex gap-2">
        <select value={eventId} onChange={e => setEventId(e.target.value)} className={`${selectCls} flex-1 py-3 text-sm`} aria-label={tx.event}>
          {events.length === 0 && <option>{error ? tx.error : tx.loading}</option>}
          {events.map(ev => (
            <option key={ev.id} value={ev.id}>
              {new Date(ev.event_date).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Warsaw' })} — {ev.title}
            </option>
          ))}
        </select>
        <button onClick={() => load()} disabled={loading || !eventId} aria-label={tx.refresh}
          className="w-12 shrink-0 rounded-xl bg-surface border border-outline-variant/40 flex items-center justify-center text-on-surface active:scale-95 disabled:opacity-50">
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      {error && <p className="text-sm font-bold text-red-500">{error}</p>}

      {/* Итоги: при нескольких категориях — карточка на каждую (FAN / BACKSTAGE), иначе общие */}
      {summary && hasCategories && summary.by_category && summary.by_category.length > 0 ? (
        <section className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            {summary.by_category.map(c => {
              const cat = normCategory(c.category);
              return (
                <div key={cat} className="bg-surface rounded-2xl p-4 border-2" style={{ borderColor: `${CATEGORY_COLORS[cat] || '#71717a'}66` }}>
                  <CategoryBadge category={cat} />
                  <div className="mt-3 space-y-1 text-sm">
                    <p className="flex justify-between gap-2"><span className="text-on-surface-variant">{tx.issued}</span><span className="font-black text-on-surface tabular-nums">{c.issued}</span></p>
                    <p className="flex justify-between gap-2"><span className="text-on-surface-variant">{tx.checkedIn}</span><span className="font-black text-on-surface tabular-nums">{c.checked_in}</span></p>
                    {c.revenue !== undefined && c.revenue !== null && (
                      <p className="flex justify-between gap-2"><span className="text-on-surface-variant">{tx.revenue}</span><span className="font-black text-on-surface tabular-nums">{fmtMoney(c.revenue)}</span></p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="text-xs text-on-surface-variant px-1">
            {tx.total}: {summary.checked_in} / {summary.issued}
            {summary.revenue !== undefined && summary.revenue !== null ? ` · ${fmtMoney(summary.revenue)}` : ''}
          </p>
        </section>
      ) : summary && (
        <section className="grid grid-cols-2 gap-3">
          <div className="bg-surface rounded-2xl p-4 border border-outline-variant/40">
            <p className="text-xs text-on-surface-variant">{tx.issued}</p>
            <p className="font-headline font-black text-2xl text-on-surface">{summary.issued}</p>
          </div>
          <div className="bg-surface rounded-2xl p-4 border border-outline-variant/40">
            <p className="text-xs text-on-surface-variant">{tx.checkedIn}</p>
            <p className="font-headline font-black text-2xl text-on-surface">
              {summary.checked_in}
              {summary.issued > 0 && <span className="text-xs font-bold text-on-surface-variant ml-1">{Math.round((summary.checked_in / summary.issued) * 100)}%</span>}
            </p>
          </div>
          {summary.revenue !== undefined && (
            <div className="col-span-2 bg-surface rounded-2xl p-4 border border-outline-variant/40 flex items-baseline justify-between gap-3">
              <p className="text-xs text-on-surface-variant">{tx.revenue}</p>
              <p className="font-headline font-black text-2xl text-on-surface">{fmtMoney(summary.revenue)}</p>
            </div>
          )}
        </section>
      )}

      {/* Партии: таблица, сгруппированная по категориям (by_pool уже отсортирован: FAN, потом BACKSTAGE) */}
      {summary?.by_pool && summary.by_pool.length > 0 && (
        <section className="bg-surface rounded-2xl border border-outline-variant/40 overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-on-surface-variant text-left">
                <th className="px-4 py-2.5 font-bold">{tx.pool}</th>
                <th className="px-2 py-2.5 font-bold text-right">{tx.issued}</th>
                <th className="px-2 py-2.5 font-bold text-right">{tx.checkedIn}</th>
                {hasPrices && <th className="px-4 py-2.5 font-bold text-right">{tx.revenue}</th>}
              </tr>
            </thead>
            <tbody>
              {summary.by_pool.map((p, i, arr) => {
                const cat = normCategory(p.category);
                const prevCat = i > 0 ? normCategory(arr[i - 1].category) : null;
                const showGroup = hasCategories && cat && cat !== prevCat;
                return [
                  showGroup && (
                    <tr key={`g-${cat}`} className="border-t border-outline-variant/30 bg-surface-container/40">
                      <td colSpan={hasPrices ? 4 : 3} className="px-4 py-2"><CategoryBadge category={cat} /></td>
                    </tr>
                  ),
                  <tr key={poolKey(p) || i} className="border-t border-outline-variant/30 text-on-surface">
                    <td className="px-4 py-2.5 font-bold">
                      {hasCategories ? p.pool : (p.pool_label || p.pool)}
                      {p.is_promo_pool && <span className="ml-1.5 text-[10px] font-bold text-on-surface-variant">({tx.promoPool})</span>}
                    </td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{p.issued}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{p.checked_in}</td>
                    {hasPrices && <td className="px-4 py-2.5 text-right tabular-nums">{fmtMoney(p.revenue)}</td>}
                  </tr>,
                ];
              })}
            </tbody>
          </table>
        </section>
      )}

      {/* Поиск и фильтры */}
      <section className="space-y-2">
        {hasCategories && (
          <div className="flex gap-1 p-1 bg-surface-container rounded-xl" role="tablist">
            {['', ...categories].map(c => (
              <button key={c || 'all'} role="tab" aria-selected={catF === c}
                onClick={() => { setCatF(c); setPoolF(''); }}
                className={`flex-1 py-2 rounded-lg text-xs font-black transition-all ${catF === c ? 'bg-surface text-on-surface shadow-sm' : 'text-on-surface-variant'}`}
                style={catF === c && c ? { color: CATEGORY_COLORS[c] } : undefined}
              >
                {c || tx.all}
              </button>
            ))}
          </div>
        )}
        <div className="relative">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-on-surface-variant" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder={tx.search} type="search"
            className="w-full bg-surface border border-outline-variant/40 rounded-xl pl-10 pr-10 py-3 text-base font-medium text-on-surface focus:outline-none focus:border-[#A50021]" />
          {q && (
            <button onClick={() => setQ('')} aria-label="Clear" className="absolute right-3 top-1/2 -translate-y-1/2 text-on-surface-variant">
              <X size={16} />
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <select value={poolF} onChange={e => setPoolF(e.target.value)} className={selectCls}>
            <option value="">{tx.allPools}</option>
            {pools.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
          <select value={statusF} onChange={e => setStatusF(e.target.value as any)} className={selectCls}>
            <option value="">{tx.allStatus}</option>
            <option value="in">{tx.came}</option>
            <option value="out">{tx.notCame}</option>
          </select>
          {hasChannel && (
            <select value={channelF} onChange={e => setChannelF(e.target.value)} className={`${selectCls} col-span-2`}>
              <option value="">{tx.allChannels}</option>
              <option value="app">{tx.chApp}</option>
              <option value="payment_link">{tx.chLink}</option>
              <option value="free_code">{tx.chFree}</option>
            </select>
          )}
        </div>
        <div className="flex items-center justify-between pt-1">
          <p className="text-xs text-on-surface-variant">{tx.shown}: {filtered.length} / {guests.length}</p>
          {isAdmin && guests.length > 0 && (
            <button onClick={exportCsv} className="flex items-center gap-1.5 text-xs font-bold text-on-surface px-3 py-2 rounded-lg border border-outline-variant/40 active:scale-95">
              <Download size={14} /> {tx.csv}
            </button>
          )}
        </div>
      </section>

      {/* Список гостей */}
      <section className="space-y-2">
        {!loading && filtered.length === 0 && guests.length > 0 && (
          <p className="text-sm text-on-surface-variant text-center py-6">{tx.empty}</p>
        )}
        {filtered.map(g => {
          const canOpenTg = !!(g.telegram_link || g.username);
          return (
            <article key={g.ticket_id}
              className={`bg-surface rounded-2xl p-4 border ${g.checked_in ? 'border-emerald-500/30' : 'border-outline-variant/40'}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-bold text-on-surface truncate">{g.name || (g.username ? `@${g.username}` : tx.noName)}</p>
                  {canOpenTg ? (
                    <button onClick={() => openTelegram(g)} className="text-sm text-[#2AABEE] font-medium truncate max-w-full text-left">
                      {g.username ? `@${g.username}` : 'Telegram'}
                    </button>
                  ) : (
                    <p className="text-sm text-on-surface-variant">
                      {g.is_web_guest ? tx.webGuest : g.telegram_id ? `ID ${g.telegram_id}` : ''}
                    </p>
                  )}
                </div>
                <div className="shrink-0 flex flex-col items-end gap-1">
                  <CategoryBadge category={catOf(g)} />
                  {poolKey(g) && (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-surface-container text-on-surface-variant max-w-[11rem] truncate">
                      {hasCategories ? (g.pool || poolKey(g)) : poolKey(g)}
                    </span>
                  )}
                </div>
              </div>

              <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-on-surface-variant">
                <span className="font-mono">{g.ticket_code}</span>
                {g.price !== undefined && g.price !== null && (
                  <span>{fmtMoney(g.price)}{g.price_includes_fee ? ` (${tx.withFee})` : ''}</span>
                )}
                {g.channel && <span>{channelLabel(g.channel)}</span>}
                {g.promo_code && <span>{tx.promo}: {g.promo_code}</span>}
                {g.promoter && <span>{tx.promoter}: {g.promoter}</span>}
                {g.phone && <a href={`tel:${g.phone}`} className="underline">{g.phone}</a>}
                {g.email && <span className="break-all">{g.email}</span>}
              </div>

              <div className="mt-3">
                {g.checked_in ? (
                  <p className="flex items-center gap-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 size={14} />
                    {tx.cameAt} {fmtTime(g.checked_in_at)}
                    {g.checkin_method && ` · ${g.checkin_method === 'manual' ? tx.manual : tx.scan}`}
                    {g.scanned_by && ` · ${g.scanned_by}`}
                  </p>
                ) : (
                  <button onClick={() => handleCheckin(g)} disabled={busyTicket === g.ticket_id}
                    className="w-full py-2.5 rounded-xl bg-primary text-on-primary text-xs font-black tracking-wide active:scale-95 transition-all disabled:opacity-50">
                    {busyTicket === g.ticket_id ? '…' : tx.checkin}
                  </button>
                )}
                {rowError?.id === g.ticket_id && (
                  <p className="mt-2 text-xs font-bold text-red-500">{rowError.msg}</p>
                )}
              </div>
            </article>
          );
        })}
      </section>
    </div>
  );
}
