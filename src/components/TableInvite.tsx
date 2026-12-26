// ============================================================
// components/TableInvite.tsx — карточка стола по ссылке с кодом (startapp=code_TABLE2-XXXXX)
//
// Данные: validate_promo(p_code) → ticket_type { name, category:'table', price, seats_left,
//         table_number, table_deposit, table_guests }, discount_percent
// Итог до Stripe: price + fn_calc_fee_method(p_net: price, p_method) — та же сумма, что на странице оплаты.
// Оплата: smart-function { init_data, promo_code, quantity: 1, payment_method }
//   is_free: true  → билеты созданы → «Мои билеты»
//   is_free: false → checkout_url (Stripe)
//   SOLD_OUT / PROMO_USED → «Стол уже забронирован»
// ============================================================
import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { supabase } from '../lib/supabaseClient';
import { askRegistration, isRegistrationRequired } from '../lib/regGate';

const SMART_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/smart-function`;
const ANON = import.meta.env.VITE_SUPABASE_ANON_KEY;

export type TableTicketType = {
  id?: string;
  name?: string;
  category?: string;
  price?: number;
  seats_left?: number | null;
  table_number?: number | null;
  table_deposit?: number | null;
  table_guests?: number | null;
};

type Method = 'card' | 'blik';

const TEXTS = {
  ru: {
    guests: (n: number) => `${n} гостей`, access: 'доступ FAN + BACKSTAGE', price: 'Стоимость',
    deposit: (d: string) => `депозит ${d} включён`, booked: 'Стол уже забронирован',
    getTickets: 'Получить билеты', pay: 'Оплатить', card: 'Карта', total: 'К оплате', calc: 'Считаем сумму…',
    feeNote: 'Включая сервисный сбор', error: 'Не удалось оформить. Попробуйте ещё раз', close: 'Закрыть',
  },
  ua: {
    guests: (n: number) => `${n} гостей`, access: 'доступ FAN + BACKSTAGE', price: 'Вартість',
    deposit: (d: string) => `депозит ${d} включено`, booked: 'Стіл уже заброньовано',
    getTickets: 'Отримати квитки', pay: 'Оплатити', card: 'Картка', total: 'До сплати', calc: 'Рахуємо суму…',
    feeNote: 'Включно із сервісним збором', error: 'Не вдалося оформити. Спробуйте ще раз', close: 'Закрити',
  },
  en: {
    guests: (n: number) => `${n} guests`, access: 'FAN + BACKSTAGE access', price: 'Price',
    deposit: (d: string) => `${d} deposit included`, booked: 'This table is already booked',
    getTickets: 'Get tickets', pay: 'Pay', card: 'Card', total: 'To pay', calc: 'Calculating…',
    feeNote: 'Service fee included', error: 'Something went wrong. Please try again', close: 'Close',
  },
};

const pickLang = () => {
  const l = (window.Telegram?.WebApp?.initDataUnsafe?.user?.language_code || 'ru').slice(0, 2);
  return l === 'uk' ? 'ua' : l === 'en' ? 'en' : 'ru';
};

export const fmtZl = (v?: number | null) =>
  v === null || v === undefined ? '' : `${Number(v).toLocaleString('pl-PL', { maximumFractionDigits: 2 })} zł`;

// Ответ fn_calc_fee_method может быть числом или объектом — берём сумму сбора
const readFee = (d: any): number | null => {
  if (typeof d === 'number') return d;
  if (d && typeof d === 'object') {
    const v = d.fee ?? d.service_fee ?? d.fn_calc_fee_method;
    return typeof v === 'number' ? v : v !== undefined ? Number(v) : null;
  }
  if (typeof d === 'string' && d.trim() !== '') return Number(d);
  return null;
};

export default function TableInvite({
  code,
  ticketType,
  discountPercent,
  onClose,
  onTickets,
  autoSubmit,
  regNotice,
}: {
  code: string;
  ticketType: TableTicketType;
  discountPercent?: number | null;
  onClose: () => void;
  onTickets: () => void;
  autoSubmit?: boolean;       // сразу после регистрации: код за наличные — сразу получить билеты
  regNotice?: string;         // пометка в форме регистрации, если её потребует сервер
}) {
  const tx = TEXTS[pickLang()];
  const isFree = Number(discountPercent) === 100;
  const isBooked = ticketType.seats_left === 0;
  const price = Number(ticketType.price) || 0;
  const label = ticketType.name || (ticketType.table_number ? `TABLE ${ticketType.table_number}` : 'TABLE');

  const [method, setMethod] = useState<Method>('card');
  const [fee, setFee] = useState<number | null>(null);
  const [feeLoading, setFeeLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bookedNow, setBookedNow] = useState(false);

  // Итог к оплате = цена + сбор по выбранному способу (как на странице Stripe)
  useEffect(() => {
    if (isFree || isBooked || !price) return;
    let alive = true;
    setFeeLoading(true);
    setFee(null);
    supabase.rpc('fn_calc_fee_method', { p_net: price, p_method: method })
      .then(({ data, error }) => {
        if (!alive) return;
        setFee(error ? null : readFee(data));
      })
      .then(() => { if (alive) setFeeLoading(false); });
    return () => { alive = false; };
  }, [method, price, isFree, isBooked]);

  const submit = async (retried = false): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(SMART_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: `Bearer ${ANON}` },
        body: JSON.stringify({
          init_data: window.Telegram?.WebApp?.initData || '',
          promo_code: code,
          quantity: 1,
          ...(isFree ? {} : { payment_method: method }),
        }),
      });
      const data = await res.json().catch(() => ({}));
      // 📝 Не зарегистрирован → форма регистрации → после успеха сразу повторяем оплату
      if (!retried && isRegistrationRequired(res.status, data)) {
        setBusy(false);
        if (await askRegistration(regNotice)) return submit(true);
        return;
      }
      if (!res.ok || data?.success === false) {
        if (data?.code === 'SOLD_OUT' || data?.code === 'PROMO_USED') {
          setBookedNow(true);
        } else {
          setError(data?.error || tx.error);
        }
        return;
      }
      if (data.is_free) {
        window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.('success');
        onTickets();
        return;
      }
      if (data.checkout_url) {
        const tg = window.Telegram?.WebApp;
        if (tg?.openLink) tg.openLink(data.checkout_url);
        else window.location.href = data.checkout_url;
        return;
      }
      setError(tx.error);
    } catch {
      setError(tx.error);
    } finally {
      setBusy(false);
    }
  };

  // Сразу после регистрации со ссылки «код за наличные» — без лишнего нажатия получаем билеты
  useEffect(() => {
    if (autoSubmit && isFree && !isBooked) submit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const booked = isBooked || bookedNow;
  const total = fee !== null ? price + fee : null;

  return (
    <div className="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-md bg-zinc-950 text-white rounded-[2rem] border-2 border-[#F97316]/60 shadow-[0_0_40px_rgba(249,115,22,0.25)] overflow-hidden">
        <div className="relative px-6 pt-6 pb-5 bg-[#F97316]">
          <button onClick={onClose} aria-label={tx.close} className="absolute top-4 right-4 w-9 h-9 rounded-full bg-black/20 flex items-center justify-center active:scale-95">
            <X size={18} />
          </button>
          <p className="font-headline font-black text-4xl tracking-wide">{label}</p>
          <p className="mt-1 text-sm font-bold text-white/90">
            {ticketType.table_guests ? `${tx.guests(ticketType.table_guests)} · ` : ''}{tx.access}
          </p>
        </div>

        <div className="p-6 space-y-5">
          <div>
            <p className="text-xs text-zinc-400">{tx.price}</p>
            <p className="font-headline font-black text-3xl">{fmtZl(price)}</p>
            {ticketType.table_deposit ? (
              <p className="text-sm text-zinc-300 mt-0.5">{tx.deposit(fmtZl(ticketType.table_deposit))}</p>
            ) : null}
          </div>

          {booked ? (
            <p className="rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm font-bold text-red-300">{tx.booked}</p>
          ) : isFree ? (
            <button onClick={() => submit()} disabled={busy}
              className="w-full py-4 rounded-2xl bg-[#F97316] text-white font-headline font-black text-sm tracking-wide active:scale-95 transition-all disabled:opacity-50">
              {busy ? '…' : tx.getTickets}
            </button>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2 p-1 bg-white/5 rounded-2xl" role="radiogroup">
                {(['card', 'blik'] as Method[]).map(m => (
                  <button key={m} role="radio" aria-checked={method === m} onClick={() => setMethod(m)}
                    className={`py-3 rounded-xl text-sm font-black transition-all ${method === m ? 'bg-white text-black' : 'text-zinc-300'}`}>
                    {m === 'card' ? tx.card : 'BLIK'}
                  </button>
                ))}
              </div>

              <div className="flex items-baseline justify-between">
                <span className="text-sm text-zinc-400">{tx.total}</span>
                <span className="font-headline font-black text-2xl">{feeLoading ? tx.calc : total !== null ? fmtZl(total) : fmtZl(price)}</span>
              </div>
              {total !== null && <p className="-mt-4 text-right text-[11px] text-zinc-500">{tx.feeNote}</p>}

              <button onClick={() => submit()} disabled={busy}
                className="w-full py-4 rounded-2xl bg-[#F97316] text-white font-headline font-black text-sm tracking-wide active:scale-95 transition-all disabled:opacity-50">
                {busy ? '…' : tx.pay}
              </button>
            </>
          )}

          {error && <p className="text-sm font-bold text-red-400">{error}</p>}
        </div>
      </div>
    </div>
  );
}
