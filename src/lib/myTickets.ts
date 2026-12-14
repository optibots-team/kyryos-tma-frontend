// ============================================================
// lib/myTickets.ts — «мои билеты» через edge function `my-tickets`
//
//   POST {SUPABASE_URL}/functions/v1/my-tickets
//   Body: { init_data, order_id? }   (пользователь определяется по подписи init_data)
//   200 → { success: true, tickets: [...поля как в tickets_full...], active_paid_count }
//   401 → { success: false, code: 'UNAUTHORIZED' }
//
// Пока функция не выложена (404 / сеть), возвращаем null — экраны читают старым способом.
// ============================================================

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

export type MyTicketsResult = { ok: boolean; tickets: any[]; activePaidCount: number; code?: string };

export async function fetchMyTickets(orderId?: string): Promise<MyTicketsResult | null> {
  const initData = window.Telegram?.WebApp?.initData || '';
  if (!initData) return null; // вне Telegram подписи нет — используем старый способ
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/my-tickets`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      },
      body: JSON.stringify({ init_data: initData, ...(orderId ? { order_id: orderId } : {}) }),
    });
    if (res.status === 404) return null; // функция ещё не выложена
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.success === false) {
      return { ok: false, tickets: [], activePaidCount: 0, code: data?.code };
    }
    return {
      ok: true,
      tickets: Array.isArray(data.tickets) ? data.tickets : [],
      activePaidCount: Number(data.active_paid_count) || 0,
    };
  } catch (err) {
    console.error('[myTickets] network error:', err);
    return null;
  }
}
