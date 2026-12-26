import { useState, useEffect } from 'react';
import { Ticket as TicketIcon, MapPin, Calendar, Clock, User, Tag, CheckCircle2, CalendarX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Screen } from '../App';
import { Send } from 'lucide-react';
import QRCode from 'react-qr-code';
import { fetchMyTickets } from '../lib/myTickets';
import { fmtZl } from '../components/TableInvite';
import { TRANSFER_ENABLED, createTransfer, cancelTransfer, openShare, transferTexts, notify } from '../lib/ticketTransfer';

// 🎫 Категория доступа на билете (приходит из tickets_full.access_category).
// FAN — красный, BACKSTAGE — зелёный, TABLE — оранжевый (как браслеты NYE 31.12). YBC — красный.
// bar/ring — для карточки (тёмный блок), expandedBar/expandedRing — для белого полноэкранного QR.
type AccessCategory = 'FAN' | 'BACKSTAGE' | 'YBC' | 'TABLE';
const ACCESS_STYLES: Record<AccessCategory, { bar: string; ring: string; expandedBar: string; expandedRing: string }> = {
  FAN: {
    bar: 'bg-[#E11D2E] text-white',
    ring: 'ring-[#E11D2E]',
    expandedBar: 'bg-[#E11D2E] text-white',
    expandedRing: 'ring-[#E11D2E]',
  },
  YBC: {
    bar: 'bg-[#E11D2E] text-white',
    ring: 'ring-[#E11D2E]',
    expandedBar: 'bg-[#E11D2E] text-white',
    expandedRing: 'ring-[#E11D2E]',
  },
  BACKSTAGE: {
    bar: 'bg-[#4CB82B] text-white',
    ring: 'ring-[#4CB82B]',
    expandedBar: 'bg-[#4CB82B] text-white',
    expandedRing: 'ring-[#4CB82B]',
  },
  TABLE: {
    bar: 'bg-[#F97316] text-white',
    ring: 'ring-[#F97316]',
    expandedBar: 'bg-[#F97316] text-white',
    expandedRing: 'ring-[#F97316]',
  },
};
const getAccessCategory = (v: unknown): AccessCategory | null => {
  const s = typeof v === 'string' ? v.trim().toUpperCase() : '';
  if (s === 'TABLES') return 'TABLE'; // на всякий случай, если бэкенд пришлёт во множественном числе
  return s === 'FAN' || s === 'BACKSTAGE' || s === 'YBC' || s === 'TABLE' ? s : null;
};

// UUID билета: в tickets_full поле называется ticket_id (запасные варианты — id / ticketId)
const tid = (tk: any): string => tk?.ticket_id ?? tk?.id ?? tk?.ticketId;

// 🪑 Билет стола: table_label ("TABLE 2") приходит из my-tickets, у обычных билетов — null
const isTableTicket = (tk: any) => !!tk?.table_label || String(tk?.ticket_category || '').toLowerCase() === 'table';
const TABLE_TEXTS: Record<string, { guests: (n: number) => string; table: string; deposit: string }> = {
  ru: { guests: n => `${n} гостей`, table: 'Стол', deposit: 'депозит' },
  ua: { guests: n => `${n} гостей`, table: 'Стіл', deposit: 'депозит' },
  en: { guests: n => `${n} guests`, table: 'Table', deposit: 'deposit' },
};

// 💳 Тексты экрана «Билет оформляется…» после оплаты (RU/EN/UA)
const PAY_TEXTS: Record<string, { pending: string; ready: string; slow: string }> = {
  ru: { pending: 'Оплата прошла. Билет оформляется…', ready: 'Билет готов!', slow: 'Оплата прошла. Билет появится в списке в течение пары минут' },
  en: { pending: 'Payment received. Issuing your ticket…', ready: 'Your ticket is ready!', slow: 'Payment received. Your ticket will appear here within a couple of minutes' },
  ua: { pending: 'Оплата пройшла. Квиток оформлюється…', ready: 'Квиток готовий!', slow: 'Оплата пройшла. Квиток з’явиться у списку протягом кількох хвилин' },
};

export default function Tickets({
  onNavigate,
  pendingOrderId,
  onPendingDone,
}: {
  onNavigate: (s: Screen) => void;
  pendingOrderId?: string | null;
  onPendingDone?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const tx = transferTexts(i18n.language);
  const [transferBusy, setTransferBusy] = useState<string | null>(null);
  const [tickets, setTickets] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  // 💳 Статус заказа после оплаты: pending → ready | slow
  const [payState, setPayState] = useState<'pending' | 'ready' | 'slow' | null>(pendingOrderId ? 'pending' : null);
  const lang = (i18n.language || 'ru').slice(0, 2) === 'uk' ? 'ua' : (i18n.language || 'ru').slice(0, 2);
  const px = PAY_TEXTS[lang] || PAY_TEXTS.en;
  
  const [expandedQr, setExpandedQr] = useState<string | null>(null);
  const [touchStart, setTouchStart] = useState<{x: number, y: number} | null>(null);

  const tgUser = window.Telegram?.WebApp?.initDataUnsafe?.user;
  let guestName = "Guest";
  if (tgUser) {
    if (tgUser.first_name && tgUser.last_name) {
      guestName = `${tgUser.first_name} ${tgUser.last_name}`;
    } else if (tgUser.first_name) {
      guestName = tgUser.first_name;
    } else if (tgUser.username) {
      guestName = `@${tgUser.username}`;
    }
  }

  // Загружает список билетов и возвращает его (нужно для опроса после оплаты)
  const loadTickets = async (): Promise<any[] | null> => {
    if (!tgUser?.id) return null;

    // Билеты берём только из функции my-tickets (по подписи init_data)
    const r = await fetchMyTickets();
    if (r && r.ok) {
      const list = r.tickets
        .filter((tk: any) => tk.status === 'paid' || tk.status === 'used')
        .sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      setTickets(list);
      return list;
    }

    if (r && !r.ok) console.error('[Tickets] my-tickets error:', r.code);
    return null;
  };

  // 💳 После оплаты билеты создаёт вебхук Stripe через несколько секунд:
  // опрашиваем my-tickets с order_id раз в 2,5 с до ~30 с, пока не появятся билеты этого заказа
  useEffect(() => {
    if (!pendingOrderId) return;
    let stopped = false;
    let tries = 0;
    const tick = async () => {
      if (stopped) return;
      tries += 1;
      // Спрашиваем только билеты этого заказа
      const r = await fetchMyTickets(pendingOrderId);
      if (stopped) return;
      if (r?.ok && r.tickets.length > 0) {
        await loadTickets(); // обновляем весь список, чтобы новый билет появился на экране
        setPayState('ready');
        window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.('success');
        setTimeout(() => { setPayState(null); onPendingDone?.(); }, 4000);
        return;
      }
      if (tries >= 12) {
        setPayState('slow');
        onPendingDone?.();
        return;
      }
      setTimeout(tick, 2500);
    };
    setTimeout(tick, 2500);
    return () => { stopped = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingOrderId]);

  useEffect(() => {
    async function fetchTickets() {
      if (!tgUser?.id) {
        setLoading(false);
        return;
      }
      await loadTickets();
      setLoading(false);
    }

    fetchTickets();
  }, [tgUser?.id]);

  // 🎁 Передача билета: создаём код → открываем стандартное окно Telegram «Поделиться» (друзья, поиск по нику, «Отправить»)
  const handleTransfer = async (ticket: any) => {
    setTransferBusy(tid(ticket));
    const r = await createTransfer(tid(ticket));
    setTransferBusy(null);
    if (!r.ok || !r.share_url) {
      notify(r.error || 'Transfer failed');
      return;
    }
    openShare(r.share_url);
    setTickets(prev => prev.map(tk => (tid(tk) === tid(ticket) ? { ...tk, transfer_pending: true } : tk)));
  };

  const handleCancelTransfer = async (ticket: any) => {
    setTransferBusy(tid(ticket));
    const r = await cancelTransfer(tid(ticket));
    setTransferBusy(null);
    if (!r.ok) {
      notify(r.error || 'Transfer failed');
      return;
    }
    setTickets(prev => prev.map(tk => (tid(tk) === tid(ticket) ? { ...tk, transfer_pending: false } : tk)));
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    setTouchStart({ x: e.touches[0].clientX, y: e.touches[0].clientY });
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!touchStart) return;
    const touchEnd = { x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY };
    const dx = touchEnd.x - touchStart.x;
    const dy = touchEnd.y - touchStart.y;
    
    if (Math.abs(dx) > 50 || Math.abs(dy) > 50) {
      setExpandedQr(null);
    }
    setTouchStart(null);
  };

  // Использованные и прошедшие (is_expired) билеты выносим в отдельный блок «Прошедшие»
  const isTicketPast = (tk: any) => tk.status === 'used' || tk.is_expired === true;
  const activeTickets = tickets.filter(tk => !isTicketPast(tk));
  const expandedTicket = tickets.find(tk => tk.ticket_code === expandedQr);
  const expandedCategory = getAccessCategory(expandedTicket?.access_category);
  const tt = TABLE_TEXTS[lang] || TABLE_TEXTS.ru;
  const pastTickets = tickets
    .filter(isTicketPast)
    .sort((a, b) => new Date(b.event_date).getTime() - new Date(a.event_date).getTime());

  // Карточка одного билета (используется и для актуальных, и для прошедших)
  const renderTicketCard = (ticket: any, index: number) => {
    const eventDate = new Date(ticket.event_date);
    const dateString = eventDate.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
    const timeString = eventDate.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    const isUsed = ticket.status === 'used';
    // is_expired приходит из tickets_full: мероприятие прошло, а человек не пришёл
    const isExpired = !isUsed && ticket.is_expired === true;
    const isActive = !isUsed && !isExpired;
      // Цвет категории — только у действующих билетов; прошедшие и использованные остаются без цвета
    const accessCategory = isActive ? getAccessCategory(ticket.access_category) : null;

    return (
      <div 
        key={tid(ticket)}
        className={`bg-surface rounded-[2rem] overflow-hidden shadow-xl shadow-zinc-200/50 dark:shadow-black/50 animate-fade-up ${accessCategory === 'TABLE' ? 'border-2 border-[#F97316]' : 'border border-outline-variant/40'} ${isExpired ? 'opacity-75' : ''}`}
        style={{ animationDelay: `${index * 100}ms` }}
      >
        {/* 🎫 Заметная цветная полоса с категорией доступа (FAN / YBC / TABLE) */}
        {accessCategory && !isTableTicket(ticket) && (
          <div className={`${ACCESS_STYLES[accessCategory].bar} text-center py-3 font-headline font-black text-lg tracking-[0.35em] uppercase`}>
            {accessCategory}
          </div>
        )}
        {/* 🪑 Билет стола: крупно «TABLE 2», под ним зоны и стоимость стола */}
        {isTableTicket(ticket) && (
          <div className={`${isActive ? 'bg-[#F97316] text-white' : 'bg-surface-container text-on-surface'} text-center py-4 px-4`}>
            <p className="font-headline font-black text-3xl tracking-[0.15em] uppercase">{ticket.table_label || 'TABLE'}</p>
            <p className="text-xs font-black tracking-[0.25em] mt-1">FAN + BACKSTAGE</p>
            {(ticket.table_price || ticket.table_deposit) && (
              <p className="text-xs font-bold mt-1.5 opacity-90">
                {tt.table} {fmtZl(ticket.table_price)}{ticket.table_deposit ? ` · ${tt.deposit} ${fmtZl(ticket.table_deposit)}` : ''}
              </p>
            )}
          </div>
        )}

        {/* Тёмная "билетная" секция с QR — намеренно всегда тёмная в обеих темах,
            т.к. QR-код должен оставаться чёрным на белом для надёжного сканирования */}
        <div className="relative p-8 text-center bg-zinc-900 overflow-hidden">
          {ticket.event_image_url && (
            <div 
              className={`absolute inset-0 bg-cover bg-center opacity-40 blur-md scale-110 ${isExpired ? 'grayscale' : ''}`}
              style={{ backgroundImage: `url(${ticket.event_image_url})` }}
            ></div>
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-black/20 to-zinc-900/95 pointer-events-none"></div>
          
          <div className="relative z-10 flex flex-col items-center">
            <p className="text-zinc-300 text-[10px] font-bold uppercase tracking-widest mb-4">
              {isUsed ? t('tickets_screen.verified_hint') : isExpired ? t('tickets_screen.past_hint') : t('tickets_screen.tap_qr_hint')}
            </p>

            {/* QR показываем только у актуальных билетов. У посещённых и прошедших он больше не нужен */}
            {isActive ? (
              <div
                onClick={() => setExpandedQr(ticket.ticket_code)}
                className={`relative w-48 h-48 bg-white rounded-3xl p-4 mb-6 transition-all shadow-[0_0_30px_rgba(255,255,255,0.15)] cursor-pointer active:scale-95 ${accessCategory ? `ring-4 ${ACCESS_STYLES[accessCategory].ring}` : ''}`}
              >
                {/* QR рисуется прямо в приложении, без интернета и сторонних сервисов */}
                <QRCode
                  value={String(ticket.ticket_code || '')}
                  level="M"
                  fgColor="#000000"
                  bgColor="#ffffff"
                  style={{ width: '100%', height: '100%' }}
                  viewBox="0 0 256 256"
                />
              </div>
            ) : (
              <div className="flex flex-col items-center mb-6">
                <div className={`w-24 h-24 rounded-full flex items-center justify-center border-2 mb-3 ${isUsed ? 'bg-emerald-500/20 border-emerald-500/50' : 'bg-zinc-500/20 border-zinc-500/40'}`}>
                  {isUsed
                    ? <CheckCircle2 className="w-12 h-12 text-emerald-400" />
                    : <CalendarX className="w-12 h-12 text-zinc-400" />}
                </div>
                <p className={`font-headline font-black text-base tracking-wide text-center ${isUsed ? 'text-emerald-400' : 'text-zinc-400'}`}>
                  {isUsed ? t('tickets_screen.status_attended') : t('tickets_screen.status_past')}
                </p>
              </div>
            )}

            <p className="text-zinc-400 text-[10px] uppercase tracking-widest mb-1 font-bold">{t('tickets_screen.ticket_id')}</p>
            <p className="text-white font-mono text-sm opacity-90">{ticket.ticket_code}</p>
          </div>
        </div>

        <div className="relative h-8 flex items-center justify-between px-4 -my-4 z-20">
          <div className="w-6 h-6 rounded-full bg-background border border-outline-variant/40 absolute -left-3"></div>
          <div className="w-full border-t-2 border-dashed border-outline-variant/50"></div>
          <div className="w-6 h-6 rounded-full bg-background border border-outline-variant/40 absolute -right-3"></div>
        </div>

        <div className="p-8 pt-10 space-y-6 relative bg-surface">
          <div className="flex items-center gap-4 p-4 bg-surface-container rounded-2xl border border-outline-variant/40">
            <div className="w-10 h-10 bg-surface-container-high dark:bg-zinc-700 rounded-xl flex items-center justify-center text-on-surface-variant">
              <User className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-on-surface-variant/70">{t('tickets_screen.guest_name')}</p>
              <p className="font-bold text-on-surface text-base">{guestName}</p>
            </div>
          </div>

          <div className="border-t border-outline-variant/40"></div>

          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-on-surface-variant/70 mb-1">{t('tickets_screen.event_label')}</p>
            <h3 className="font-headline font-black text-2xl tracking-tight text-on-surface">
              {ticket.event_title || t('tickets_screen.default_event_title')}
            </h3>
          </div>
          
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-on-surface-variant/70">
                <Calendar className="w-4 h-4" />
                <span className="text-[10px] font-bold uppercase tracking-widest">{t('tickets_screen.date_label')}</span>
              </div>
              <p className="font-bold text-on-surface text-sm leading-tight">{dateString}</p>
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-on-surface-variant/70">
                <Clock className="w-4 h-4" />
                <span className="text-[10px] font-bold uppercase tracking-widest">{t('tickets_screen.time_label')}</span>
              </div>
              <p className="font-bold text-on-surface text-sm leading-tight">{timeString}</p>
            </div>
          </div>
          
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-on-surface-variant/70">
              <MapPin className="w-4 h-4" />
              <span className="text-[10px] font-bold uppercase tracking-widest">{t('tickets_screen.location_label')}</span>
            </div>
            <p className="font-bold text-on-surface text-base leading-tight">
              {ticket.event_location_name || t('tickets_screen.default_location_name')}
            </p>
            <p className="text-on-surface-variant text-sm font-medium">
              {ticket.event_location_address || t('tickets_screen.default_location_address')}
            </p>
          </div>

          <div className="pt-4 border-t border-outline-variant/40 flex justify-between items-start">
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-bold uppercase tracking-widest text-on-surface-variant/70">{t('tickets_screen.status_label')}</span>
                <span className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-widest w-fit ${
                  isActive
                    ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30'
                    : 'bg-surface-container text-on-surface-variant'
                }`}>
                  {isUsed ? `${t('tickets_screen.status_attended')} ✅` : isExpired ? t('tickets_screen.status_past') : t('tickets_screen.status_valid')}
                </span>
              </div>

              {/* Новые бейджи типов оплаты (заполняются бэкендом) */}
              {ticket.payment_type && (
                <div className="flex flex-wrap gap-1.5 mt-1">
                  {ticket.payment_type === 'promocode100' && (
                    <span className="text-[10px] font-mono bg-purple-50 dark:bg-purple-500/10 text-purple-600 dark:text-purple-400 px-2 py-0.5 rounded-full border border-purple-200 dark:border-purple-500/30 font-bold uppercase">
                      🎁 {t('tickets_screen.badge_free_promo')}
                    </span>
                  )}
                  {ticket.payment_type === 'Stripe50' && (
                    <span className="text-[10px] font-mono bg-blue-50 dark:bg-blue-500/10 text-blue-600 dark:text-blue-400 px-2 py-0.5 rounded-full border border-blue-200 dark:border-blue-500/30 font-bold uppercase">
                      🎟 {t('tickets_screen.badge_promo_discount')}
                    </span>
                  )}
                  {ticket.payment_type === 'early_bird30' && (
                    <span className="text-[10px] font-mono bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400 px-2 py-0.5 rounded-full border border-amber-200 dark:border-amber-500/30 font-bold uppercase">
                      ⚡ {t('tickets_screen.badge_early_bird')}
                    </span>
                  )}
                  {ticket.payment_type === 'Stripe100' && (
                    <span className="text-[10px] font-mono bg-surface-container text-on-surface-variant px-2 py-0.5 rounded-full border border-outline-variant/40 font-bold uppercase">
                      💳 {t('tickets_screen.badge_standard_paid')}
                    </span>
                  )}
                </div>
              )}

              {/* Сам текст промокода */}
              {ticket.promo_code && (
                <div className="flex items-center gap-1.5 mt-0.5">
                   <span className="text-[10px] font-mono bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400
                                   px-2 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-500/30 font-bold uppercase">
                    🏷 {ticket.promo_code} (−{ticket.promo_discount_percent}%)
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* 🎁 Передать билет другу — только для актуальных (не посещённых и не прошедших) билетов */}
          {TRANSFER_ENABLED && isActive && ticket.status === 'paid' && (
            <div className="pt-2 space-y-2">
              {ticket.transfer_pending && (
                <p className="text-[11px] font-bold text-amber-600 dark:text-amber-400 text-center">{tx.pending}</p>
              )}
              <button
                onClick={() => handleTransfer(ticket)}
                disabled={transferBusy === tid(ticket)}
                className="w-full py-3.5 rounded-2xl border-2 border-[#A50021] text-[#A50021] dark:text-white dark:border-white/40 font-headline font-black text-xs tracking-widest uppercase flex items-center justify-center gap-2 active:scale-95 transition-all disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                {tx.btn}
              </button>
              {ticket.transfer_pending && (
                <button
                  onClick={() => handleCancelTransfer(ticket)}
                  disabled={transferBusy === tid(ticket)}
                  className="w-full py-2 text-on-surface-variant font-bold text-[11px] uppercase tracking-widest active:scale-95 transition-all disabled:opacity-50"
                >
                  {tx.cancel}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-4">
        <div className="w-8 h-8 border-4 border-[#A50021]/20 border-t-[#A50021] rounded-full animate-spin"></div>
        <p className="text-on-surface-variant font-medium text-sm animate-pulse">{t('tickets_screen.loading')}</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-32">
      <header className="w-full sticky top-0 z-50 bg-surface-variant/70 backdrop-blur-xl flex items-center justify-center px-6 pt-[calc(1.5rem+var(--safe-top))] pb-2 border-b border-outline-variant/30">
        <img src="/logo.png" alt="Kyrios Logo" className="h-[55px] w-auto object-contain dark:invert" />
      </header>

      <main className="px-6 py-8 space-y-6">
        <div className="flex items-center justify-between mb-2">
          <h2 className="font-headline font-extrabold text-3xl tracking-tight text-on-surface">{t('tickets_screen.title')}</h2>
          <div className="w-10 h-10 rounded-2xl bg-surface border border-outline-variant/40 flex items-center justify-center text-on-surface shadow-sm">
            <TicketIcon className="w-5 h-5" />
          </div>
        </div>

        {/* 💳 После оплаты: «Билет оформляется…» → «Билет готов!» */}
        {payState && (
          <div
            role="status"
            className={`rounded-2xl px-5 py-4 flex items-center gap-3 border ${
              payState === 'ready'
                ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                : 'bg-surface border-outline-variant/40 text-on-surface'
            }`}
          >
            {payState === 'pending' && (
              <div className="w-5 h-5 shrink-0 border-[3px] border-[#A50021]/20 border-t-[#A50021] rounded-full animate-spin"></div>
            )}
            {payState === 'ready' && <CheckCircle2 className="w-5 h-5 shrink-0" />}
            <p className="text-sm font-bold">
              {payState === 'pending' ? px.pending : payState === 'ready' ? px.ready : px.slow}
            </p>
          </div>
        )}

        {tickets.length === 0 && payState !== 'pending' ? (
          <div className="bg-surface rounded-[2rem] p-8 text-center border border-outline-variant/40 shadow-sm animate-fade-up">
            <div className="w-16 h-16 mx-auto bg-surface-container rounded-2xl flex items-center justify-center mb-4">
              <TicketIcon className="w-8 h-8 text-on-surface-variant/50" />
            </div>
            <h3 className="font-headline font-bold text-xl text-on-surface mb-2">{t('tickets_screen.empty_title')}</h3>
            <p className="text-on-surface-variant text-sm mb-6">{t('tickets_screen.empty_desc')}</p>
            <button 
              onClick={() => onNavigate('events')}
              className="px-6 py-3 bg-primary text-on-primary font-bold text-sm rounded-xl active:scale-95 transition-all shadow-lg shadow-zinc-900/20 dark:shadow-black/40"
            >
              {t('tickets_screen.browse_events')}
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            {/* 🪑 Билеты стола одного заказа — одним блоком «TABLE 2 · 6 гостей», у каждого своя кнопка «Передать» */}
            {(() => {
              const out: any[] = [];
              const seen = new Set<string>();
              let idx = 0;
              for (const tk of activeTickets) {
                if (isTableTicket(tk) && tk.order_id) {
                  const key = String(tk.order_id);
                  if (seen.has(key)) continue;
                  seen.add(key);
                  const group = activeTickets.filter(x => isTableTicket(x) && String(x.order_id) === key);
                  const first = group[0];
                  out.push(
                    <section key={`table-${key}`} className="rounded-[2.25rem] border-2 border-[#F97316]/50 p-3 space-y-4">
                      <div className="px-3 pt-2">
                        <p className="font-headline font-black text-2xl text-on-surface">
                          {first.table_label || 'TABLE'} · {tt.guests(first.table_guests || group.length)}
                        </p>
                        <p className="text-xs font-bold text-on-surface-variant mt-0.5">
                          FAN + BACKSTAGE{first.table_price ? ` · ${tt.table} ${fmtZl(first.table_price)}` : ''}{first.table_deposit ? ` · ${tt.deposit} ${fmtZl(first.table_deposit)}` : ''}
                        </p>
                      </div>
                      {group.map(g => renderTicketCard(g, idx++))}
                    </section>
                  );
                } else {
                  out.push(renderTicketCard(tk, idx++));
                }
              }
              return out;
            })()}

            {pastTickets.length > 0 && (
              <>
                <div className="flex items-center gap-3 pt-4">
                  <div className="h-px flex-1 bg-outline-variant/40"></div>
                  <h3 className="text-[10px] font-bold uppercase tracking-[0.2em] text-on-surface-variant/60">
                    {t('tickets_screen.past_section_title')} · {pastTickets.length}
                  </h3>
                  <div className="h-px flex-1 bg-outline-variant/40"></div>
                </div>
                {pastTickets.map(renderTicketCard)}
              </>
            )}
          </div>
        )}

        {expandedQr && (
          /* Полноэкранный QR намеренно остаётся белым в любой теме — так надёжнее сканируется на входе */
          <div 
            className="fixed inset-0 z-[100] bg-white flex flex-col animate-in fade-in zoom-in-95 duration-200"
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
          >
            {/* 🎫 Категория доступа крупно сверху развёрнутого билета */}
            {expandedCategory && (
              <div className={`${ACCESS_STYLES[expandedCategory].expandedBar} text-center pt-[calc(1rem+var(--safe-top))] pb-4 font-headline font-black text-4xl tracking-[0.3em] uppercase`}>
                {expandedTicket?.table_label || expandedCategory}
                {expandedTicket?.table_label && (
                  <span className="block mt-1 text-sm tracking-[0.2em]">FAN + BACKSTAGE</span>
                )}
              </div>
            )}
            <div className="flex-1 flex flex-col items-center justify-center p-8">
              <p className="text-zinc-400 font-bold uppercase tracking-widest text-xs mb-8 text-center">
                {t('tickets_screen.expanded_hint')}<br/>{t('tickets_screen.expanded_hint_swipe')}
              </p>
              
              <div className={`w-full max-w-sm aspect-square bg-white rounded-3xl p-4 ${expandedCategory ? `ring-8 ${ACCESS_STYLES[expandedCategory].expandedRing}` : ''}`}>
                <QRCode
                  value={String(expandedQr || '')}
                  level="M"
                  fgColor="#000000"
                  bgColor="#ffffff"
                  style={{ width: '100%', height: '100%' }}
                  viewBox="0 0 256 256"
                />
              </div>
            </div>
            
            <div className="w-full p-6 pb-12 bg-white">
              <button 
                onClick={() => setExpandedQr(null)}
                className="w-full py-4 bg-[#A50021] text-white font-headline font-black text-lg rounded-2xl shadow-[0_8px_30px_rgba(165,0,33,0.3)] active:scale-95 transition-all"
              >
                {t('tickets_screen.back')}
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
