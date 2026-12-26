import { useState, useEffect } from 'react';
import Events from './screens/Events';
import EventDetails from './screens/EventDetails';
import Profile from './screens/Profile';
import Tickets from './screens/Tickets';
import AdminPanel from './screens/AdminPanel';
import AboutKyrios from './screens/AboutKyrios';
import Gallery from './screens/Gallery';
import { AdminScanner } from './AdminScanner';
import BottomNav from './components/BottomNav';
import TopCurtain from './components/TopCurtain'; // 🌟 Импортируем верхнюю шторку Этапа 4
import TicketTransferAccept from './components/TicketTransferAccept';
import TableInvite, { type TableTicketType } from './components/TableInvite';
import Registration from './screens/Registration';
import { setRegistrationOpener } from './lib/regGate';
import { getStatus } from './lib/registration';
import { supabase } from './lib/supabaseClient';

export type Screen = 'events' | 'event-details' | 'about' | 'tickets' | 'profile' | 'admin' | 'admin-panel' | 'gallery';

export default function App() {
  const [currentScreen, setCurrentScreen] = useState<Screen>('events');
  const [userRole, setUserRole] = useState<string | null>(null);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  // 🎁 Код передачи билета из ссылки startapp=tr_<код>
  const [transferCode, setTransferCode] = useState<string | null>(null);
  // 🪑 Стол по ссылке с кодом (startapp=code_TABLE2-XXXXX): карточка стола с оплатой
  const [tableInvite, setTableInvite] = useState<{ code: string; ticketType: TableTicketType; discountPercent: number | null } | null>(null);
  // 📝 Регистрация при первом входе: null — проверяем статус, false — показать экран «Прежде чем начнём», true — всё ок
  const [registered, setRegistered] = useState<boolean | null>(null);
  // 👤 Ответ update-profile → status (профиль, баллы, роль). Профиль рисуется из него сразу, без второго запроса
  const [profileStatus, setProfileStatus] = useState<any>(null);
  // 💳 Возврат после оплаты Stripe: startapp=paid_<order_id> → «Билет оформляется…» на вкладке билетов
  const [pendingOrderId, setPendingOrderId] = useState<string | null>(null);
  // 🎟 Код из приглашения (startapp=code_<КОД>) — подставляется в окно ввода кода на странице события
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [inviteAutoClaim, setInviteAutoClaim] = useState(false); // бесплатный код из ссылки — сразу выдать билет
  // 📝 Только что прошли регистрацию при входе по ссылке стола → «код за наличные» выдаём сразу
  const [justRegistered, setJustRegistered] = useState(false);
  // 📝 Форма регистрации поверх экрана покупки (сервер ответил REGISTRATION_REQUIRED)
  const [regPrompt, setRegPrompt] = useState<{ notice?: string; resolve: (ok: boolean) => void } | null>(null);

  // Любой экран покупки может попросить регистрацию: askRegistration() → форма → true после успеха
  useEffect(() => {
    setRegistrationOpener((notice?: string) => new Promise<boolean>(resolve => setRegPrompt({ notice, resolve })));
    return () => setRegistrationOpener(null);
  }, []);

  // Пометка в форме регистрации при входе по ссылке стола
  const regLang = (window.Telegram?.WebApp?.initDataUnsafe?.user?.language_code || 'ru').slice(0, 2);
  const tableName = tableInvite ? (tableInvite.ticketType.name || (tableInvite.ticketType.table_number ? `TABLE ${tableInvite.ticketType.table_number}` : 'TABLE')) : '';
  const tableRegNotice = tableInvite
    ? (regLang === 'uk' ? `Щоб забронювати ${tableName}, заповніть дані`
      : regLang === 'en' ? `To book ${tableName}, please fill in your details`
      : `Чтобы забронировать ${tableName}, заполните данные`)
    : undefined;

  // Статус регистрации проверяем при каждом старте. Если сервер не ответил — не блокируем вход
  useEffect(() => {
    const tgUser = window.Telegram?.WebApp?.initDataUnsafe?.user;
    if (!tgUser?.id) {
      setRegistered(true);
      return;
    }
    // status с init_data сам создаёт пользователя (если его нет) и обновляет ник и имя из Telegram
    getStatus()
      .then(({ ok, data }) => {
        if (ok && data) {
          setProfileStatus(data);
          if (data.role) setUserRole(data.role);
        }
        setRegistered(ok && data?.registered === false ? false : true);
      })
      .catch(() => setRegistered(true));
  }, []);

  // 0. Разворачиваем приложение на весь экран и отключаем свайп-вниз для сворачивания —
  // иначе скролл длинных списков (юзеры, коды в админке и т.д.) закрывает Mini App
  useEffect(() => {
    const tg = window.Telegram?.WebApp;
    if (!tg) return;
    tg.ready();
    tg.expand();
    if (typeof tg.disableVerticalSwipes === 'function') {
      tg.disableVerticalSwipes();
    }

    // 🖥️ Telegram сам решает, открывать ли Mini App в режиме "fullscreen" (Bot API 8.0+) —
    // тогда его собственные кнопки (Закрыть/меню) превращаются в плавающие чипы поверх
    // контента, а не остаются отдельной полосой. В этом режиме нашей шторке и шапкам
    // нужен дополнительный отступ сверху, чтобы не перекрываться с этими чипами.
    const applyFullscreenAttr = () => {
      document.documentElement.setAttribute('data-tg-fullscreen', tg.isFullscreen ? 'true' : 'false');
    };
    applyFullscreenAttr();
    tg.onEvent?.('fullscreenChanged', applyFullscreenAttr);

    return () => {
      tg.offEvent?.('fullscreenChanged', applyFullscreenAttr);
    };
  }, []);

  // 1. Обработка Deep Linking (start_param) из Telegram при старте приложения
  useEffect(() => {
    const tg = window.Telegram?.WebApp;
    if (!tg) return;

    const startParam = tg.initDataUnsafe?.start_param;
    if (startParam && startParam.startsWith('event_')) {
      const eventId = startParam.replace('event_', '');
      
      // Моментально перенаправляем на детальный экран ивента
      setSelectedEventId(eventId);
      setCurrentScreen('event-details');
    }

    // 🎟 Приглашение по коду: startapp=code_<КОД> → проверяем код → открываем событие с подставленным кодом
    if (startParam && startParam.startsWith('code_')) {
      const code = startParam.slice(5).trim().toUpperCase();
      supabase.rpc('validate_promo', { p_code: code }).then(({ data, error }) => {
        // 🪑 Код стола → карточка стола (и когда стол уже забронирован: seats_left = 0)
        if (!error && String(data?.ticket_type?.category || '').toLowerCase() === 'table') {
          setTableInvite({ code, ticketType: data.ticket_type, discountPercent: data.discount_percent ?? null });
          return;
        }
        if (!error && data?.valid && data?.event_id) {
          setInviteCode(code);
          // Бесплатный код (Guest List, YBC, 100%) — после открытия события билет выдаётся сразу
          setInviteAutoClaim(Number(data.discount_percent) === 100 || data.is_free === true);
          setSelectedEventId(data.event_id);
          setCurrentScreen('event-details');
        } else {
          const msg = data?.error || error?.message || '';
          const lang = (window.Telegram?.WebApp?.initDataUnsafe?.user?.language_code || 'ru').slice(0, 2);
          const title = lang === 'uk' ? 'Код запрошення недійсний' : lang === 'en' ? 'This invitation code is not valid' : 'Код приглашения недействителен';
          const text = msg ? `${title}: ${msg}` : title;
          if (tg.showAlert) tg.showAlert(text); else window.alert(text);
        }
      });
    }

    // Возврат после оплаты: startapp=paid_<order_id>
    if (startParam && startParam.startsWith('paid_')) {
      setPendingOrderId(startParam.slice(5));
      setCurrentScreen('tickets');
    }

    // Ссылка «Вам передали билет»: показываем окно с предложением принять
    if (startParam && startParam.startsWith('tr_')) {
      setTransferCode(startParam.slice(3));
    }
  }, []);

  // Пользователь создаётся и обновляется на бэкенде через update-profile → status (см. выше).
  // Прямой записи в users из приложения больше нет — бэкенд её закрыл.

  // Старый вариант возврата после оплаты (?payment=success) — оставлен на всякий случай
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('payment') === 'success') {
      window.history.replaceState({}, '', window.location.pathname);
      setCurrentScreen('tickets');
    }
  }, []);

  // Управление системной кнопкой "Назад" от Telegram
  useEffect(() => {
    const tg = window.Telegram?.WebApp;
    if (!tg || !tg.BackButton) return;

    const handleBackClick = () => {
      if (currentScreen === 'admin' || currentScreen === 'admin-panel') {
        setCurrentScreen('profile');
      } else {
        setCurrentScreen('events');
      }
    };

    if (currentScreen === 'events') {
      tg.BackButton.hide();
    } else {
      tg.BackButton.show();
    }

    tg.BackButton.onClick(handleBackClick);

    return () => {
      tg.BackButton.offClick(handleBackClick);
    };
  }, [currentScreen]);

  const hideBottomNav = ['event-details', 'about'].includes(currentScreen);
  // Шторка (тема/язык) видна только на 4 основных вкладках — не на AdminPanel, AboutKyrios, EventDetails, сканере
  const showTopCurtain = ['events', 'gallery', 'tickets', 'profile'].includes(currentScreen);

  if (registered === null) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-[#A50021]/20 border-t-[#A50021] rounded-full animate-spin"></div>
      </div>
    );
  }

  // Регистрация при первом входе. Код из ссылки (стол / бесплатный код) уже сохранён в state —
  // после регистрации сразу продолжаем: карточка стола или получение билета, без возврата на главную
  if (registered === false) {
    return (
      <Registration
        notice={tableRegNotice}
        onDone={() => {
          setJustRegistered(true);
          setRegistered(true);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-background font-body text-on-surface">
      {/* 🌟 2. Верхняя сквозная шторка (RU/UA/EN, Light/Dark) — только на основных вкладках */}
      {showTopCurtain && <TopCurtain />}

      {currentScreen === 'events' && (
        <Events 
          onNavigate={setCurrentScreen} 
          onEventSelect={(id) => setSelectedEventId(id)} 
        />
      )}
      
      {currentScreen === 'event-details' && (
        <EventDetails 
          onNavigate={setCurrentScreen} 
          eventId={selectedEventId} 
          initialCode={inviteCode}
          initialCodeAutoClaim={inviteAutoClaim}
          onInitialCodeUsed={() => setInviteCode(null)}
        />
      )}
      
      {currentScreen === 'about' && <AboutKyrios onNavigate={setCurrentScreen} />}
      {currentScreen === 'tickets' && (
        <Tickets
          onNavigate={setCurrentScreen}
          pendingOrderId={pendingOrderId}
          onPendingDone={() => setPendingOrderId(null)}
        />
      )}
      {currentScreen === 'gallery' && <Gallery onNavigate={setCurrentScreen} />}
      
      {currentScreen === 'profile' && (
        <Profile 
          onNavigate={setCurrentScreen} 
          userRole={userRole} 
          status={profileStatus}
          onStatus={setProfileStatus}
        />
      )}
      
      {currentScreen === 'admin' && <AdminScanner userRole={userRole as any} />}
      
      {currentScreen === 'admin-panel' && (
        <AdminPanel onNavigate={setCurrentScreen} userRole={userRole} />
      )}
      
      {tableInvite && (
        <TableInvite
          code={tableInvite.code}
          ticketType={tableInvite.ticketType}
          discountPercent={tableInvite.discountPercent}
          autoSubmit={justRegistered}
          regNotice={tableRegNotice}
          onClose={() => setTableInvite(null)}
          onTickets={() => {
            setTableInvite(null);
            setCurrentScreen('tickets');
          }}
        />
      )}

      {/* 📝 Сервер потребовал регистрацию при покупке: форма поверх экрана, после успеха покупка повторяется */}
      {regPrompt && (
        <Registration
          notice={regPrompt.notice}
          onDone={() => {
            regPrompt.resolve(true);
            setRegPrompt(null);
            setRegistered(true);
          }}
          onCancel={() => {
            regPrompt.resolve(false);
            setRegPrompt(null);
          }}
        />
      )}

      {transferCode && (
        <TicketTransferAccept
          code={transferCode}
          onClose={() => setTransferCode(null)}
          onAccepted={() => {
            setTransferCode(null);
            setCurrentScreen('tickets');
          }}
        />
      )}

      {!hideBottomNav && (
        <BottomNav 
          currentScreen={currentScreen} 
          onNavigate={setCurrentScreen} 
        />
      )}
    </div>
  );
}
