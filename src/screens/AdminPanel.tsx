import { useEffect, useState, useRef } from 'react';
import { 
  ArrowLeft, QrCode, BarChart3, Users, Radio, Activity,
  PlusCircle, RefreshCw, Share2, Save, AlertTriangle, CheckCircle2,
  UserX, UserCheck, Send, Image, Flame, Clock, ChevronLeft, ChevronRight, Smile,
  ShieldQuestion
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Screen } from '../App';
import AdminGuests from '../components/AdminGuests';
import InviteCode from '../components/InviteCode';
import CategoryBadge, { CATEGORY_COLORS, normCategory } from '../components/CategoryBadge';

interface AdminPanelProps {
  onNavigate: (s: Screen) => void;
  userRole: string | null;
}

interface EventItem { id: string; title: string; event_date: string; is_upcoming?: boolean; }
interface CodeItem { code: string; used_count: number; guest_name: string; guest_instagram: string; link?: string | null; access_category?: string | null; }
interface InviteItem { code: string; link: string | null; access_category?: string | null; }
interface PromoType { id: string; name: string; access_category: string; is_default?: boolean; capacity?: number | null; seats_left: number | null; }
interface GuestTicketType { id: string; name: string; seats_left: number | null; }
interface BroadcastJob { id: string; message_text: string; status: string; total_recipients: number; created_at: string; }
interface UserItem { id: string; telegram_id: string; username: string; first_name: string; last_name: string; role: string; is_blacklisted: boolean; }

interface LiveData {
  total_issued: number; total_scanned: number; remaining: number; conversion: number;
  hourly: Array<{ hour: string; count: number }>;
  recent_scans: Array<{ ticket_code: string; scanned_at: string; username: string; first_name: string; category?: string | null }>;
  by_category?: Array<{ category: string; issued: number; scanned: number; remaining?: number }>;
  updated_at: string;
}

export default function AdminPanel({ onNavigate, userRole: initialRole }: AdminPanelProps) {
  const { t, i18n } = useTranslation();
  const initData = window.Telegram?.WebApp?.initData || '';
  const BASE_URL = 'https://uuxgtpzfxymhyekeuryf.supabase.co/functions/v1/admin-api';

  // Новая модель ролей:
  // admin — полный доступ (все вкладки + Manage Access)
  // promoter — урезанная панель: только Codes + Stats (свои)
  // hostess — вообще не должна попадать в Admin Panel (у неё только Scanner,
  // см. Profile.tsx), но на всякий случай оставляем defensive-редирект ниже
  const getAccessibleTabs = (r: string | null): Array<'live' | 'guests' | 'stats' | 'users' | 'broadcast' | 'codes' | 'access'> => {
    const admin = r === 'admin';
    const promoter = r === 'promoter';
    const tabs: Array<'live' | 'guests' | 'stats' | 'users' | 'broadcast' | 'codes' | 'access'> = [];
    if (admin) tabs.push('live');
    if (admin || promoter) tabs.push('guests'); // 👥 Гости: список, итоги, ручная отметка входа
    if (admin || promoter) tabs.push('stats');
    if (admin) tabs.push('users');
    if (admin) tabs.push('broadcast');
    if (admin || promoter) tabs.push('codes');
    if (admin) tabs.push('access');
    return tabs;
  };

  const [role, setRole] = useState<string | null>(initialRole);
  const [activeTab, setActiveTab] = useState<'codes' | 'stats' | 'users' | 'broadcast' | 'live' | 'access' | 'guests'>(
    () => getAccessibleTabs(initialRole)[0] || 'codes'
  );
  const [userChangedTab, setUserChangedTab] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [activeEvents, setActiveEvents] = useState<EventItem[]>([]);
  const [allEvents, setAllEvents] = useState<EventItem[]>([]);
  
  const [selectedActiveEventId, setSelectedActiveEventId] = useState<string>('');
  const [selectedStatsEventId, setSelectedStatsEventId] = useState<string>('');
  const [selectedLiveEventId, setSelectedLiveEventId] = useState<string>('');

  // === ТАБ: CODES ===
  const [generateCount, setGenerateCount] = useState<number>(10);
  const [generatedCodes, setGeneratedCodes] = useState<InviteItem[]>([]);
  const [generatePrefix, setGeneratePrefix] = useState(''); // свой префикс кода — только для админа
  const [generateCategory, setGenerateCategory] = useState<'FAN' | 'BACKSTAGE'>('FAN'); // категория кодов — только для админа
  const [promoTypes, setPromoTypes] = useState<PromoType[]>([]); // бесплатные промо-пулы события (FAN / BACKSTAGE) и остаток мест
  const [codesCatFilter, setCodesCatFilter] = useState(''); // фильтр «Мои коды»: '' | FAN | BACKSTAGE
  const [guestTicketType, setGuestTicketType] = useState<GuestTicketType | null>(null); // гостевой список и остаток мест
  const [codesWarning, setCodesWarning] = useState<string | null>(null); // нет гостевого списка → коды займут платные места
  const [myCodesList, setMyCodesList] = useState<CodeItem[]>([]);
  const [editingRow, setEditingRow] = useState<string | null>(null);
  const [tempGuestName, setTempGuestName] = useState('');
  const [tempGuestInstagram, setTempGuestInstagram] = useState('');

  // === ТАБ: STATS ===
  const [detailedStats, setDetailedStats] = useState<any>(null);
  const [scannerStats, setScannerStats] = useState<{ scanners: any[]; total_scanned: number } | null>(null);

  // === ТАБ: MANAGE ACCESS ===
  const [adminsList, setAdminsList] = useState<any[]>([]);
  const [loadingAdmins, setLoadingAdmins] = useState(false);
  const [updatingRoleId, setUpdatingRoleId] = useState<string | null>(null);

  // === ТАБ: USERS ===
  const [usersList, setUsersList] = useState<UserItem[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [userTotal, setUserTotal] = useState(0);
  const [userPage, setUserPage] = useState(1);
  const USERS_LIMIT = 50;

  // === ТАБ: BROADCAST ===
  const [broadcastText, setBroadcastText] = useState('');
  const [broadcastImg, setBroadcastImg] = useState('');
  const [audienceType, setAudienceType] = useState<'all' | 'event_buyers' | 'selected'>('all');
  const [broadcastHistory, setBroadcastHistory] = useState<BroadcastJob[]>([]);
  const [workerProgress, setWorkerProgress] = useState<{ current: number; total: number; failed?: number } | null>(null);
  const broadcastPollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const emojiPickerRef = useRef<HTMLDivElement>(null);

  // === ТАБ: LIVE DASHBOARD ===
  const [liveData, setLiveData] = useState<LiveData | null>(null);
  const livePollingRef = useRef<NodeJS.Timeout | null>(null);

  const isAdmin = role === 'admin';
  const isPromoter = role === 'promoter';
  const isHostess = role === 'hostess';

  // 🎟 Тексты вкладки «Коды» (RU/UA/EN)
  const cxLang = (i18n.language || 'ru').slice(0, 2);
  const cxDict: Record<string, any> = {
    ru: {
      prefix: 'Префикс', count: 'Кол-во', prefixHint: '2–12 латинских букв или цифр, можно оставить пустым',
      prefixError: 'Префикс: от 2 до 12 латинских букв или цифр',
      seatsLeft: (n: number | null, name: string) => n === null ? `Гостевой список «${name}»` : `Гостевой список «${name}»: осталось ${n} мест`,
      warning: 'Для события не настроен гостевой список — коды займут места в платном пуле',
      catLabel: 'Категория кодов', freeLeft: 'Осталось бесплатных мест', all: 'Все', entered: 'вошло', of: 'из',
      newCodes: 'Новые коды', share: 'Поделиться', copy: 'Скопировать ссылку', copied: 'Скопировано', qr: 'Показать QR', hideQr: 'Скрыть QR',
      invite: (title: string) => `Приглашение на ${title}`,
    },
    uk: {
      prefix: 'Префікс', count: 'К-сть', prefixHint: '2–12 латинських літер або цифр, можна залишити порожнім',
      prefixError: 'Префікс: від 2 до 12 латинських літер або цифр',
      seatsLeft: (n: number | null, name: string) => n === null ? `Гостьовий список «${name}»` : `Гостьовий список «${name}»: залишилось ${n} місць`,
      warning: 'Для заходу не налаштовано гостьовий список — коди займуть місця в платному пулі',
      catLabel: 'Категорія кодів', freeLeft: 'Залишилось безкоштовних місць', all: 'Усі', entered: 'увійшло', of: 'з',
      newCodes: 'Нові коди', share: 'Поділитися', copy: 'Скопіювати посилання', copied: 'Скопійовано', qr: 'Показати QR', hideQr: 'Сховати QR',
      invite: (title: string) => `Запрошення на ${title}`,
    },
    en: {
      prefix: 'Prefix', count: 'Count', prefixHint: '2–12 Latin letters or digits, optional',
      prefixError: 'Prefix: 2 to 12 Latin letters or digits',
      seatsLeft: (n: number | null, name: string) => n === null ? `Guest list “${name}”` : `Guest list “${name}”: ${n} seats left`,
      warning: 'No guest list is set up for this event — codes will take seats from the paid pool',
      catLabel: 'Code category', freeLeft: 'Free seats left', all: 'All', entered: 'in', of: 'of',
      newCodes: 'New codes', share: 'Share', copy: 'Copy link', copied: 'Copied', qr: 'Show QR', hideQr: 'Hide QR',
      invite: (title: string) => `Invitation to ${title}`,
    },
  };
  const cx = cxDict[cxLang === 'ua' ? 'uk' : cxLang] || cxDict.ru;

  const quickEmojis = ['🔥', '✨', '⚡', '🎉', '🎫', '🚀', '⚠️', '👀', '🥂', '🔊', '🔴', '✅'];

  // Defensive: hostess вообще не должна попадать в Admin Panel (у неё только Scanner
  // через Profile.tsx) — если всё же оказалась тут, сразу отправляем в профиль
  useEffect(() => {
    if (isHostess) {
      onNavigate('profile');
    }
  }, [isHostess]);

  // Если пользователь ещё не кликал по вкладкам сам, а роль только что подгрузилась
  // (изначально могла быть null) — переставляем на первую реально доступную вкладку
  useEffect(() => {
    if (userChangedTab) return;
    const tabs = getAccessibleTabs(role);
    if (tabs.length && !tabs.includes(activeTab)) {
      setActiveTab(tabs[0]);
    }
  }, [role]);

  const handleTabClick = (tab: 'codes' | 'stats' | 'users' | 'broadcast' | 'live' | 'access' | 'guests') => {
    setUserChangedTab(true);
    setActiveTab(tab);
    if (tab === 'access') fetchAdmins();
  };

  useEffect(() => {
    async function initPanel() {
      await fetchCurrentRole();
      fetchActiveEvents();
    }
    initPanel();
  }, []);

  useEffect(() => {
    if (activeTab !== 'live' && livePollingRef.current) {
      clearInterval(livePollingRef.current);
    }
    if (activeTab === 'codes' && selectedActiveEventId) fetchCodesData();
    if (activeTab === 'stats') fetchAllStatsEvents();
    if (activeTab === 'users') fetchUsersList();
    if (activeTab === 'broadcast') fetchBroadcastHistory();
    if (activeTab === 'access') fetchAdmins();
    if (activeTab === 'live' && selectedLiveEventId) startLivePolling(selectedLiveEventId);
  }, [activeTab, selectedActiveEventId, selectedStatsEventId, selectedLiveEventId, userPage]);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (emojiPickerRef.current && !emojiPickerRef.current.contains(event.target as Node)) {
        setShowEmojiPicker(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const apiRequest = async (action: string, payload: Record<string, any> = {}) => {
    try {
      const res = await fetch(BASE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, init_data: initData, ...payload })
      });
      const data = await res.json();
      if (!res.ok || data.success === false) {
        throw new Error(data.error || `Error ${res.status}: Request failed`);
      }
      return data;
    } catch (err: any) {
      showError(err.message);
      throw err;
    }
  };

  const showError = (msg: string) => { setErrorMsg(msg); setTimeout(() => setErrorMsg(null), 6000); };
  const showSuccess = (msg: string) => { setSuccessMsg(msg); setTimeout(() => setSuccessMsg(null), 4000); };

  const fetchCurrentRole = async () => {
    try {
      const data = await apiRequest('get_role');
      if (data.role) setRole(data.role);
    } catch (e) { console.error("Failed to sync role", e); }
  };

  const fetchActiveEvents = async () => {
    setLoading(true);
    try {
      const data = await apiRequest('list_events');
      if (data.events?.length > 0) {
        setActiveEvents(data.events);
        setSelectedActiveEventId(data.events[0].id);
        setSelectedLiveEventId(data.events[0].id);
      }
    } catch (e) { console.error(e); } finally { setLoading(false); }
  };

  const fetchCodesData = async () => {
    if (!selectedActiveEventId) return;
    setLoading(true);
    try {
      const data = await apiRequest('my_codes', { event_id: selectedActiveEventId });
      setMyCodesList(data.codes || []);
      if (data.ticket_type !== undefined) setGuestTicketType(data.ticket_type);
      if (data.warning !== undefined) setCodesWarning(data.warning || null);
      setPromoTypes(Array.isArray(data.promo_types) ? data.promo_types : []);
    } catch (e) { console.error(e); } finally { setLoading(false); }
  };

  const handleGenerate = async () => {
    if (!selectedActiveEventId) return;
    const count = Math.min(500, Math.max(1, Math.round(Number(generateCount) || 1)));
    const prefix = generatePrefix.trim().toUpperCase();
    if (isAdmin && prefix && !/^[A-Z0-9]{2,12}$/.test(prefix)) {
      showError(cx.prefixError);
      return;
    }
    setLoading(true);
    setGeneratedCodes([]);
    try {
      const data = await apiRequest('generate_codes', {
        event_id: selectedActiveEventId,
        count,
        ...(isAdmin && prefix ? { prefix } : {}),
        ...(isAdmin ? { access_category: generateCategory } : {}),
      });
      const invites: InviteItem[] = Array.isArray(data.invites)
        ? data.invites.map((i: any) => ({ code: i.code, link: i.link || null, access_category: i.access_category || data.access_category || null }))
        : (data.codes || []).map((c: string) => ({ code: c, link: null, access_category: data.access_category || null }));
      setGeneratedCodes(invites);
      if (data.ticket_type !== undefined) setGuestTicketType(data.ticket_type);
      setCodesWarning(data.warning || null);
      if (Array.isArray(data.promo_types)) setPromoTypes(data.promo_types);
      showSuccess(t('admin_panel_screen.generated_toast', { count: data.count ?? invites.length }));
      fetchCodesData();
    } catch (e) { console.error(e); } finally { setLoading(false); }
  };

  const handleSaveGuest = async (code: string) => {
    try {
      await apiRequest('update_guest', {
        code,
        guest_name: tempGuestName.trim(),
        guest_instagram: tempGuestInstagram.replace('@', '').trim()
      });
      setMyCodesList(prev => prev.map(item => item.code === code ? { ...item, guest_name: tempGuestName, guest_instagram: tempGuestInstagram } : item));
      setEditingRow(null);
      showSuccess(t('admin_panel_screen.saved_toast'));
    } catch (e) { console.error(e); }
  };

  const fetchAllStatsEvents = async () => {
    setLoading(true);
    try {
      const data = await apiRequest('list_all_events');
      if (data.events?.length > 0) {
        setAllEvents(data.events);
        if (!selectedStatsEventId) {
          setSelectedStatsEventId(data.events[0].id);
        } else {
          fetchDetailedStats(selectedStatsEventId);
        }
      }
    } catch (e) { console.error(e); } finally { setLoading(false); }
  };

  const fetchDetailedStats = async (id: string) => {
    if (!id) return;
    setLoading(true);
    try {
      const data = await apiRequest('event_stats', { event_id: id });
      setDetailedStats(data);
    } catch (e) { console.error(e); } finally { setLoading(false); }
    // Секция "Кто сканировал" — отдельный запрос, чтобы не блокировать основную статистику
    try {
      const scanData = await apiRequest('scanner_stats', { event_id: id });
      setScannerStats(scanData);
    } catch (e) { console.error(e); setScannerStats(null); }
  };

  const fetchAdmins = async () => {
    setLoadingAdmins(true);
    try {
      const data = await apiRequest('list_admins');
      setAdminsList(data.admins || []);
    } catch (e) { console.error(e); } finally { setLoadingAdmins(false); }
  };

  const handleSetRole = async (telegramId: string, newRole: string) => {
    setUpdatingRoleId(telegramId);
    try {
      await apiRequest('set_role', { telegram_id: telegramId, new_role: newRole });
      setAdminsList(prev => prev.map(a => a.telegram_id === telegramId ? { ...a, role: newRole } : a));
      showSuccess(t('admin_panel_screen.role_updated'));
    } catch (e) { console.error(e); } finally { setUpdatingRoleId(null); }
  };

  const fetchUsersList = async () => {
    setLoading(true);
    const calculatedOffset = (userPage - 1) * USERS_LIMIT;
    try {
      const data = await apiRequest('list_users', { 
        search: userSearch,
        limit: USERS_LIMIT,
        offset: calculatedOffset
      });
      setUsersList(data.users || []);
      setUserTotal(data.total || 0);
    } catch (e) { console.error(e); } finally { setLoading(false); }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setUserPage(1);
    fetchUsersList();
  };

  const handleToggleBlacklist = async (tgId: string, currentStatus: boolean) => {
    try {
      await apiRequest('toggle_blacklist', { telegram_id: tgId, is_blacklisted: !currentStatus });
      setUsersList(prev => prev.map(u => u.telegram_id === tgId ? { ...u, is_blacklisted: !currentStatus } : u));
      showSuccess(t('admin_panel_screen.security_status_updated'));
    } catch (e) { console.error(e); }
  };

  const fetchBroadcastHistory = async () => {
    try {
      const data = await apiRequest('list_broadcasts');
      setBroadcastHistory(data.jobs || []);
    } catch (e) { console.error(e); }
  };

  const handleBroadcast = async (isTest: boolean) => {
    if (!broadcastText.trim()) return showError(t('admin_panel_screen.message_empty_error'));
    setLoading(true);
    try {
      const payload: Record<string, any> = {
        message_text: broadcastText,
        audience_type: audienceType,
        ...(broadcastImg && { image_url: broadcastImg })
      };

      if (isTest) {
        payload.test_only = true;
      const testRes = await apiRequest('create_broadcast', payload);
        if (testRes?.delivered === false) {
          // Telegram отклонил сообщение — чаще всего из-за неверной HTML-разметки
          showError('Telegram не принял сообщение. Проверьте разметку: незакрытые теги <b>, <i>, <a> или символы < и > в тексте.');
        } else {
          showSuccess(t('admin_panel_screen.test_broadcast_sent'));
        }
      } else {
        const data = await apiRequest('create_broadcast', payload);
        if (data.job_id) {
          showSuccess(t('admin_panel_screen.job_created', { count: data.total_recipients }));
          setBroadcastText('');
          setBroadcastImg('');
          processJob(data.job_id);
        }
      }
    } catch (e) { console.error(e); } finally { setLoading(false); }
  };

  // 📣 Рассылка идёт на сервере: запускаем start_broadcast и раз в 5 секунд опрашиваем broadcast_status.
  // Вкладку можно закрыть — отправка продолжится.
  const processJob = async (jobId: string) => {
    try {
      await apiRequest('start_broadcast', { job_id: jobId });
    } catch (err: any) {
      setWorkerProgress(null);
      return; // apiRequest уже показал ошибку
    }
    const poll = async () => {
      try {
        const data = await apiRequest('broadcast_status', { job_id: jobId });
        const job = data.job || {};
        const sent = Number(job.sent_count) || 0;
        const failed = Number(job.failed_count) || 0;
        const total = Number(job.total_recipients) || 0;
        setWorkerProgress({ current: sent + failed, total, failed });
        if (job.status === 'completed') {
          showSuccess(t('admin_panel_screen.broadcast_complete', { count: sent }));
          setWorkerProgress(null);
          fetchBroadcastHistory();
          return;
        }
        broadcastPollRef.current = setTimeout(poll, 5000);
      } catch (err: any) {
        setWorkerProgress(null);
      }
    };
    poll();
  };

  // Останавливаем опрос рассылки, если панель закрыли (сама рассылка продолжится на сервере)
  useEffect(() => () => {
    if (broadcastPollRef.current) clearTimeout(broadcastPollRef.current);
  }, []);

  const insertEmoji = (emoji: string) => {
    setBroadcastText(prev => prev + emoji);
  };

  const startLivePolling = (eventId: string) => {
    if (livePollingRef.current) clearInterval(livePollingRef.current);
    const tick = async () => {
      try {
        const res = await fetch(`${BASE_URL}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'live_dashboard', init_data: initData, event_id: eventId })
        });
        const data = await res.json();
        if (data && data.success !== false) setLiveData(data);
      } catch (e) { console.error("Polling fault", e); }
    };
    tick();
    livePollingRef.current = setInterval(tick, 7000);
  };

  const openTgUser = (username: string) => {
    if (username) window.Telegram?.WebApp?.openTelegramLink(`https://t.me/${username.replace('@', '')}`);
  };

  // Формат "18 Jul — BABYLON GRAND HOTEL" — чтобы отличать одноимённые ивенты в дропдауне статистики
  const formatEventOption = (event: EventItem) => {
    const date = new Date(event.event_date);
    const dateStr = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    return `${dateStr} — ${event.title}`;
  };

  const handleManualRefresh = () => {
    fetchCurrentRole();
    if (activeTab === 'codes') fetchCodesData();
    if (activeTab === 'stats') fetchAllStatsEvents();
    if (activeTab === 'users') fetchUsersList();
    if (activeTab === 'broadcast') fetchBroadcastHistory();
    if (activeTab === 'access') fetchAdmins();
    if (activeTab === 'live' && selectedLiveEventId) startLivePolling(selectedLiveEventId);
  };

  const totalPages = Math.ceil(userTotal / USERS_LIMIT) || 1;

  return (
    <div className="min-h-screen bg-background pb-32 select-none text-on-surface font-sans">
      {/* HEADER */}
      <header className="w-full sticky top-0 z-50 bg-surface-variant/80 backdrop-blur-xl flex items-center justify-between px-6 pt-6 pb-4 border-b border-outline-variant/30">
        <button onClick={() => onNavigate('profile')} className="w-10 h-10 rounded-full bg-surface flex items-center justify-center border border-outline-variant/40 active:scale-95 transition-all">
          <ArrowLeft size={18} className="text-on-surface-variant" />
        </button>
        <h1 className="font-black text-sm uppercase tracking-wider text-on-surface">
          {t('admin_panel_screen.terminal')} : <span className="text-[#A50021] dark:text-red-400 font-mono">{role || t('admin_panel_screen.syncing')}</span>
        </h1>
        <button onClick={handleManualRefresh} className="w-10 h-10 rounded-full bg-surface flex items-center justify-center border border-outline-variant/40 active:scale-95 transition-all">
          <RefreshCw size={16} className={`text-on-surface-variant ${loading ? 'animate-spin' : ''}`} />
        </button>
      </header>

      {/* NOTIFICATIONS */}
      {errorMsg && (
        <div className="mx-6 mt-4 p-4 bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 rounded-2xl flex items-start gap-3 text-red-700 dark:text-red-400 animate-bounce">
          <AlertTriangle size={18} className="shrink-0 mt-0.5" />
          <p className="text-xs font-black leading-relaxed">{errorMsg}</p>
        </div>
      )}
      {successMsg && (
        <div className="mx-6 mt-4 p-4 bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 rounded-2xl flex items-start gap-3 text-emerald-800 dark:text-emerald-400">
          <CheckCircle2 size={18} className="shrink-0 mt-0.5" />
          <p className="text-xs font-bold leading-relaxed">{successMsg}</p>
        </div>
      )}

      {/* PROGRESS BAR */}
      {workerProgress && (
        <div className="mx-6 mt-4 p-4 bg-zinc-900 text-white rounded-2xl space-y-2">
          <div className="flex justify-between text-[10px] font-mono uppercase tracking-widest text-zinc-400">
            <span>{t('admin_panel_screen.pipeline_broadcasting')}</span>
            <span>{workerProgress.total ? Math.round((workerProgress.current / workerProgress.total) * 100) : 0}%</span>
          </div>
          <div className="w-full bg-zinc-800 h-2 rounded-full overflow-hidden">
            <div className="bg-red-600 h-full transition-all duration-300" style={{ width: `${workerProgress.total ? (workerProgress.current / workerProgress.total) * 100 : 0}%` }} />
          </div>
          <p className="text-[10px] font-mono text-center text-zinc-500">{t('admin_panel_screen.profiles_arrayed', { current: workerProgress.current, total: workerProgress.total })}</p>
          {!!workerProgress.failed && (
            <p className="text-[10px] font-mono text-center text-red-500">✕ {workerProgress.failed}</p>
          )}
        </div>
      )}

      {/* TABS */}
      <nav className="px-6 pt-6 flex gap-1 overflow-x-auto no-scrollbar">
        {isAdmin && (
          <button onClick={() => handleTabClick('live')} className={`flex items-center gap-2 px-5 py-3 rounded-xl font-bold text-xs uppercase tracking-wider shrink-0 transition-all ${activeTab === 'live' ? 'bg-primary text-on-primary shadow-md' : 'bg-surface border border-outline-variant/40 text-on-surface-variant'}`}>
            <Activity size={14} /> {t('admin_panel_screen.tab_live')}
          </button>
        )}
        {(isAdmin || isPromoter) && (
          <button onClick={() => handleTabClick('guests')} className={`flex items-center gap-2 px-5 py-3 rounded-xl font-bold text-xs uppercase tracking-wider shrink-0 transition-all ${activeTab === 'guests' ? 'bg-primary text-on-primary shadow-md' : 'bg-surface border border-outline-variant/40 text-on-surface-variant'}`}>
            <UserCheck size={14} /> {({ en: 'Guests', ua: 'Гості', uk: 'Гості' } as Record<string, string>)[(i18n.language || 'ru').slice(0, 2)] || 'Гости'}
          </button>
        )}
        {(isAdmin || isPromoter) && (
          <button onClick={() => handleTabClick('stats')} className={`flex items-center gap-2 px-5 py-3 rounded-xl font-bold text-xs uppercase tracking-wider shrink-0 transition-all ${activeTab === 'stats' ? 'bg-primary text-on-primary shadow-md' : 'bg-surface border border-outline-variant/40 text-on-surface-variant'}`}>
            <BarChart3 size={14} /> {t('admin_panel_screen.tab_stats')}
          </button>
        )}
        {isAdmin && (
          <button onClick={() => handleTabClick('users')} className={`flex items-center gap-2 px-5 py-3 rounded-xl font-bold text-xs uppercase tracking-wider shrink-0 transition-all ${activeTab === 'users' ? 'bg-primary text-on-primary' : 'bg-surface border border-outline-variant/40 text-on-surface-variant'}`}>
            <Users size={14} /> {t('admin_panel_screen.tab_users')}
          </button>
        )}
        {isAdmin && (
          <button onClick={() => handleTabClick('broadcast')} className={`flex items-center gap-2 px-5 py-3 rounded-xl font-bold text-xs uppercase tracking-wider shrink-0 transition-all ${activeTab === 'broadcast' ? 'bg-primary text-on-primary' : 'bg-surface border border-outline-variant/40 text-on-surface-variant'}`}>
            <Radio size={14} /> {t('admin_panel_screen.tab_broadcast')}
          </button>
        )}
        {(isAdmin || isPromoter) && (
          <button onClick={() => handleTabClick('codes')} className={`flex items-center gap-2 px-5 py-3 rounded-xl font-bold text-xs uppercase tracking-wider shrink-0 transition-all ${activeTab === 'codes' ? 'bg-primary text-on-primary shadow-md' : 'bg-surface border border-outline-variant/40 text-on-surface-variant'}`}>
            <QrCode size={14} /> {t('admin_panel_screen.tab_codes')}
          </button>
        )}
        {isAdmin && (
          <button onClick={() => handleTabClick('access')} className={`flex items-center gap-2 px-5 py-3 rounded-xl font-bold text-xs uppercase tracking-wider shrink-0 transition-all ${activeTab === 'access' ? 'bg-primary text-on-primary shadow-md' : 'bg-surface border border-outline-variant/40 text-on-surface-variant'}`}>
            <ShieldQuestion size={14} /> {t('admin_panel_screen.tab_access')}
          </button>
        )}
      </nav>

      {/* VIEWPORT AREA */}
      <main className="px-6 py-6 space-y-6">
        
        {/* TAB: GUESTS */}
        {activeTab === 'guests' && (isAdmin || isPromoter) && (
          <AdminGuests role={role} />
        )}

        {/* TAB: CODES */}
        {activeTab === 'codes' && (isAdmin || isPromoter) && (() => {
          const codesEventTitle = activeEvents.find(e => e.id === selectedActiveEventId)?.title || 'Kyrios';
          const inviteLabels = { share: cx.share, copy: cx.copy, copied: cx.copied, qr: cx.qr, hideQr: cx.hideQr, invite: cx.invite };
          return (
          <div className="space-y-6">
            <section className="bg-surface rounded-[2rem] p-6 border border-outline-variant/40 shadow-sm space-y-4">
              <h3 className="text-[10px] font-bold uppercase tracking-widest text-on-surface-variant/70">{t('admin_panel_screen.active_pool_registry')}</h3>
              <select
                value={selectedActiveEventId}
                onChange={(e) => { setSelectedActiveEventId(e.target.value); setGeneratedCodes([]); setGuestTicketType(null); setCodesWarning(null); setPromoTypes([]); setCodesCatFilter(''); }}
                className="w-full bg-surface-container border border-outline-variant/40 rounded-2xl px-5 py-4 text-sm font-black text-on-surface focus:outline-none"
              >
                {activeEvents.map(ev => (
                  <option key={ev.id} value={ev.id}>{ev.title}</option>
                ))}
              </select>

              {/* ⚠️ Нет гостевого списка → коды займут места в платном пуле */}
              {codesWarning && (
                <div role="alert" className="flex gap-2.5 items-start rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm font-bold text-amber-700 dark:text-amber-300">
                  <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                  <span>{cx.warning}</span>
                </div>
              )}

              <div className="flex gap-3 pt-2">
                <label className="w-24 shrink-0">
                  <span className="block text-xs font-bold text-on-surface-variant mb-1.5 ml-1">{cx.count}</span>
                  <input
                    type="number" inputMode="numeric" min={1} max={500}
                    value={generateCount}
                    onChange={(e) => setGenerateCount(Number(e.target.value))}
                    onBlur={() => setGenerateCount(c => Math.min(500, Math.max(1, Math.round(Number(c) || 1))))}
                    className="w-full bg-surface-container border border-outline-variant/40 rounded-2xl px-3 py-3.5 text-center font-black text-base text-on-surface focus:outline-none focus:border-[#A50021]"
                  />
                </label>
                {isAdmin && (
                  <label className="flex-1 min-w-0">
                    <span className="block text-xs font-bold text-on-surface-variant mb-1.5 ml-1">{cx.prefix}</span>
                    <input
                      type="text" inputMode="text" autoCapitalize="characters" maxLength={12}
                      value={generatePrefix}
                      onChange={(e) => setGeneratePrefix(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                      placeholder="BAL"
                      className="w-full bg-surface-container border border-outline-variant/40 rounded-2xl px-4 py-3.5 font-mono font-black text-base text-on-surface uppercase focus:outline-none focus:border-[#A50021]"
                    />
                  </label>
                )}
              </div>
              {isAdmin && <p className="text-xs text-on-surface-variant -mt-2 ml-1">{cx.prefixHint}</p>}

              {/* Категория кодов: FAN / BACKSTAGE — только админ (промоутеру сервер ответит 403) */}
              {isAdmin && (
                <div>
                  <span className="block text-xs font-bold text-on-surface-variant mb-1.5 ml-1">{cx.catLabel}</span>
                  <div className="flex gap-1 p-1 bg-surface-container rounded-2xl" role="radiogroup" aria-label={cx.catLabel}>
                    {(['FAN', 'BACKSTAGE'] as const).map(c => (
                      <button key={c} role="radio" aria-checked={generateCategory === c} onClick={() => setGenerateCategory(c)}
                        className={`flex-1 py-3 rounded-xl text-xs font-black tracking-wide transition-all ${generateCategory === c ? 'text-white shadow-sm' : 'text-on-surface-variant'}`}
                        style={generateCategory === c ? { backgroundColor: CATEGORY_COLORS[c] } : undefined}>
                        {c}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <button onClick={handleGenerate} disabled={loading || !selectedActiveEventId} className="w-full py-4 bg-[#A50021] text-white rounded-2xl flex items-center justify-center gap-2 text-xs font-black uppercase tracking-widest active:scale-[0.98] transition-all disabled:opacity-50">
                <PlusCircle size={16} /> {t('admin_panel_screen.generate_array')}
              </button>

              {/* Остаток бесплатных мест по категориям (promo_types), иначе — по гостевому списку */}
              {promoTypes.length > 0 ? (
                <p className="text-sm font-bold text-on-surface-variant text-center flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
                  <span>{cx.freeLeft}:</span>
                  {promoTypes.map(pt => (
                    <span key={pt.id} className="inline-flex items-center gap-1.5">
                      <CategoryBadge category={pt.access_category} size="xs" />
                      <span className="text-on-surface tabular-nums">{pt.seats_left ?? '∞'}</span>
                    </span>
                  ))}
                </p>
              ) : guestTicketType && (
                <p className="text-sm font-bold text-on-surface-variant text-center">
                  {cx.seatsLeft(guestTicketType.seats_left, guestTicketType.name)}
                </p>
              )}

              {generatedCodes.length > 0 && (
                <div className="pt-4 border-t border-outline-variant/40 space-y-3">
                  <p className="text-sm font-bold text-on-surface">{cx.newCodes}: {generatedCodes.length}</p>
                  <div className="space-y-3 max-h-[28rem] overflow-y-auto -mx-1 px-1">
                    {generatedCodes.map(inv => (
                      <InviteCode key={inv.code} code={inv.code} link={inv.link} eventTitle={codesEventTitle} labels={inviteLabels}
                        badge={<CategoryBadge category={inv.access_category} />} />
                    ))}
                  </div>
                </div>
              )}
            </section>

            <section className="bg-surface rounded-[2rem] p-6 border border-outline-variant/40 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-[10px] font-bold uppercase tracking-widest text-on-surface-variant/70">{t('admin_panel_screen.my_pool_allocations')}</h3>
                <span className="text-[10px] font-black bg-surface-container text-on-surface-variant px-2.5 py-1 rounded-full">{t('admin_panel_screen.size_label', { count: myCodesList.length })}</span>
              </div>
              {(() => {
                const cats: string[] = Array.from(new Set<string>(myCodesList.map(r => normCategory(r.access_category)).filter(Boolean))).sort((x, y) => (x === 'FAN' ? 0 : x === 'BACKSTAGE' ? 1 : 2) - (y === 'FAN' ? 0 : y === 'BACKSTAGE' ? 1 : 2));
                return cats.length > 1 ? (
                  <div className="flex gap-1 p-1 bg-surface-container rounded-xl" role="tablist">
                    {['', ...cats].map(c => (
                      <button key={c || 'all'} role="tab" aria-selected={codesCatFilter === c} onClick={() => setCodesCatFilter(c)}
                        className={`flex-1 py-2 rounded-lg text-xs font-black transition-all ${codesCatFilter === c ? 'bg-surface text-on-surface shadow-sm' : 'text-on-surface-variant'}`}
                        style={codesCatFilter === c && c ? { color: CATEGORY_COLORS[c] } : undefined}>
                        {c || cx.all}
                      </button>
                    ))}
                  </div>
                ) : null;
              })()}
              <div className="space-y-3">
                {myCodesList.filter(r => !codesCatFilter || normCategory(r.access_category) === codesCatFilter).map((row) => {
                  const isEditing = editingRow === row.code;
                  const startEdit = () => { setEditingRow(row.code); setTempGuestName(row.guest_name || ''); setTempGuestInstagram(row.guest_instagram || ''); };
                  return (
                    <InviteCode
                      key={row.code}
                      code={row.code}
                      link={row.link}
                      eventTitle={codesEventTitle}
                      labels={inviteLabels}
                      badge={<span className="flex items-center gap-1.5 shrink-0">
                        <CategoryBadge category={row.access_category} />
                        {row.used_count > 0 ? (
                          <span className="shrink-0 text-[10px] bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-100 dark:border-emerald-500/30 px-2 py-0.5 rounded-md uppercase font-black">{t('admin_panel_screen.status_used')}</span>
                        ) : (
                          <span className="shrink-0 text-[10px] bg-surface-container text-on-surface-variant/60 px-2 py-0.5 rounded-md uppercase font-black">{t('admin_panel_screen.status_idle')}</span>
                        )}
                      </span>}
                    >
                      {isEditing ? (
                        <div className="flex gap-2">
                          <input type="text" value={tempGuestName} onChange={(e) => setTempGuestName(e.target.value)} placeholder={t('admin_panel_screen.col_guest_identity')} className="flex-1 min-w-0 bg-surface border border-outline-variant/40 rounded-xl px-3 py-2 text-base text-on-surface" />
                          <input type="text" value={tempGuestInstagram} onChange={(e) => setTempGuestInstagram(e.target.value)} placeholder="Instagram" className="flex-1 min-w-0 bg-surface border border-outline-variant/40 rounded-xl px-3 py-2 text-base text-on-surface" />
                          <button onClick={() => handleSaveGuest(row.code)} aria-label="Save" className="w-11 shrink-0 flex items-center justify-center bg-primary text-on-primary rounded-xl"><Save size={14} /></button>
                        </div>
                      ) : (
                        <button onClick={startEdit} className="w-full text-left text-sm text-on-surface-variant flex gap-3">
                          <span className="border-b border-dashed border-outline-variant/60">{row.guest_name || t('admin_panel_screen.col_guest_identity')}</span>
                          <span className="border-b border-dashed border-outline-variant/60 opacity-70">{row.guest_instagram ? `@${row.guest_instagram}` : 'Instagram'}</span>
                        </button>
                      )}
                    </InviteCode>
                  );
                })}
              </div>
            </section>
          </div>
          );
        })()}

        {/* TAB: STATS */}
        {activeTab === 'stats' && (isAdmin || isPromoter) && (
          <div className="space-y-6">
            <section className="bg-surface rounded-[2rem] p-6 border border-outline-variant/40 shadow-sm space-y-2">
              <label className="text-[10px] font-bold uppercase tracking-widest text-on-surface-variant/70 block px-1">{t('admin_panel_screen.view_stats_event')}</label>
              <select value={selectedStatsEventId} onChange={(e) => { setSelectedStatsEventId(e.target.value); fetchDetailedStats(e.target.value); }} className="w-full bg-surface border border-outline-variant/40 rounded-2xl px-5 py-4 text-sm font-black text-on-surface focus:outline-none">
                {allEvents.map(ev => (
                  <option key={ev.id} value={ev.id}>
                    {formatEventOption(ev)} {ev.is_upcoming ? t('admin_panel_screen.upcoming_tag') : t('admin_panel_screen.past_tag')}
                  </option>
                ))}
              </select>
            </section>

            {detailedStats ? (
              <>
                <section className="bg-surface rounded-[2rem] p-6 border border-outline-variant/40 shadow-sm">
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div>
                      <p className="text-2xl font-black font-mono text-on-surface">{detailedStats.total_issued}</p>
                      <p className="text-[10px] font-black uppercase text-on-surface-variant/60">{t('admin_panel_screen.issued')}</p>
                    </div>
                    <div className="border-x border-outline-variant/30">
                      <p className="text-2xl font-black text-[#A50021] font-mono">{detailedStats.total_scanned}</p>
                      <p className="text-[10px] font-black uppercase text-on-surface-variant/60">{t('admin_panel_screen.scanned')}</p>
                    </div>
                    <div>
                      <p className="text-2xl font-black bg-zinc-900 text-white rounded-xl px-2 inline-block font-mono">{detailedStats.conversion}%</p>
                      <p className="text-[10px] font-black uppercase text-on-surface-variant/60 block mt-1">{t('admin_panel_screen.conversion')}</p>
                    </div>
                  </div>
                </section>

                {Array.isArray(detailedStats.by_category) && detailedStats.by_category.length > 1 && (
                  <section className="grid grid-cols-2 gap-3">
                    {detailedStats.by_category.map((c: any) => {
                      const cat = normCategory(c.category);
                      return (
                        <div key={cat} className="bg-surface rounded-[1.5rem] p-4 border-2" style={{ borderColor: `${CATEGORY_COLORS[cat] || '#71717a'}66` }}>
                          <CategoryBadge category={cat} />
                          <div className="mt-2 space-y-0.5 text-xs">
                            <p className="flex justify-between"><span className="text-on-surface-variant">{t('admin_panel_screen.issued')}</span><span className="font-black font-mono text-on-surface">{c.issued}</span></p>
                            <p className="flex justify-between"><span className="text-on-surface-variant">{t('admin_panel_screen.scanned')}</span><span className="font-black font-mono text-on-surface">{c.scanned}</span></p>
                            <p className="flex justify-between"><span className="text-on-surface-variant">{t('admin_panel_screen.conversion')}</span><span className="font-black font-mono text-on-surface">{c.conversion}%</span></p>
                          </div>
                        </div>
                      );
                    })}
                  </section>
                )}

                <section className="bg-surface rounded-[2rem] p-6 border border-outline-variant/40 shadow-sm space-y-4">
                  <h3 className="text-[10px] font-black uppercase tracking-widest text-on-surface-variant/70">{t('admin_panel_screen.by_series')}</h3>
                  <table className="w-full text-left">
                    <thead>
                      <tr className="border-b border-outline-variant/30 text-[10px] font-black uppercase text-on-surface-variant/60">
                        <th className="pb-2">{t('admin_panel_screen.col_series')}</th>
                        <th className="pb-2 text-center">{t('admin_panel_screen.issued')}</th>
                        <th className="pb-2 text-center">{t('admin_panel_screen.scanned')}</th>
                        <th className="pb-2 text-right">{t('admin_panel_screen.conversion')}</th>
                      </tr>
                    </thead>
                    <tbody className="text-xs font-bold divide-y divide-outline-variant/20">
                      {detailedStats.by_series?.map((s: any, idx: number) => (
                        <tr key={idx}>
                          <td className="py-3 font-mono font-black text-on-surface">{s.series}</td>
                          <td className="py-3 text-center text-on-surface-variant font-mono">{s.issued}</td>
                          <td className="py-3 text-center text-on-surface font-mono">{s.scanned}</td>
                          <td className="py-3 text-right font-mono text-on-surface">{s.conversion}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>

                <section className="bg-surface rounded-[2rem] p-6 border border-outline-variant/40 shadow-sm space-y-4">
                  <h3 className="text-[10px] font-black uppercase tracking-widest text-on-surface-variant/70">{t('admin_panel_screen.top_promoters')}</h3>
                  <table className="w-full text-left">
                    <thead>
                      <tr className="border-b border-outline-variant/30 text-[10px] font-black uppercase text-on-surface-variant/60">
                        <th className="pb-2">{t('admin_panel_screen.col_promoter')}</th>
                        <th className="pb-2 text-center">{t('admin_panel_screen.col_generated')}</th>
                        <th className="pb-2 text-center">{t('admin_panel_screen.col_used')}</th>
                        <th className="pb-2 text-right">{t('admin_panel_screen.conversion')}</th>
                      </tr>
                    </thead>
                    <tbody className="text-xs font-bold divide-y divide-outline-variant/20">
                      {detailedStats.top_promoters?.map((p: any, idx: number) => (
                        <tr key={idx} className="cursor-pointer" onClick={() => openTgUser(p.username)}>
                          <td className="py-3 font-black text-blue-600 dark:text-blue-400">@{p.username || 'unknown'}</td>
                          <td className="py-3 text-center font-mono text-on-surface-variant">{p.generated}</td>
                          <td className="py-3 text-center font-mono text-[#A50021]">{p.used}</td>
                          <td className="py-3 text-right font-mono text-on-surface">{p.conversion}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>

                {/* Кто сканировал — новая секция */}
                <section className="bg-surface rounded-[2rem] p-6 border border-outline-variant/40 shadow-sm space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[10px] font-black uppercase tracking-widest text-on-surface-variant/70">{t('admin_panel_screen.who_scanned')}</h3>
                    {scannerStats && (
                      <span className="text-[10px] font-black bg-surface-container text-on-surface-variant px-2.5 py-1 rounded-full">{scannerStats.total_scanned}</span>
                    )}
                  </div>
                  {scannerStats && scannerStats.scanners.length > 0 ? (
                    <div className="space-y-1.5">
                      {scannerStats.scanners.map((s: any, idx: number) => (
                        <div key={idx} className="flex items-center justify-between py-2 px-3 bg-surface-container rounded-xl">
                          <span className="text-xs font-bold text-on-surface">
                            {s.label || (s.username ? `@${s.username}` : t('admin_panel_screen.unknown_scanner'))}
                          </span>
                          <span className="text-xs font-mono font-black text-[#A50021]">{s.scanned_count}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-on-surface-variant/60 text-xs text-center py-4">{t('admin_panel_screen.no_scanner_data')}</p>
                  )}
                </section>
              </>
            ) : (
              <div className="bg-surface rounded-[2rem] p-8 text-center text-on-surface-variant/60 text-xs">{t('admin_panel_screen.no_analytics')}</div>
            )}
          </div>
        )}

        {/* TAB: MANAGE ACCESS — только admin */}
        {activeTab === 'access' && isAdmin && (
          <section className="bg-surface rounded-[2rem] p-6 border border-outline-variant/40 shadow-sm space-y-4 animate-fade-up">
            <h3 className="text-[10px] font-black uppercase tracking-widest text-on-surface-variant/70">{t('admin_panel_screen.manage_access')}</h3>

            {loadingAdmins ? (
              <div className="space-y-2">
                {[0, 1, 2].map(i => <div key={i} className="h-14 bg-surface-container rounded-xl animate-pulse" />)}
              </div>
            ) : adminsList.length === 0 ? (
              <p className="text-on-surface-variant/60 text-xs text-center py-4">{t('admin_panel_screen.no_admins')}</p>
            ) : (
              <div className="space-y-2">
                {adminsList.map((a: any) => (
                  <div key={a.telegram_id} className="flex items-center justify-between gap-3 p-3 bg-surface-container rounded-xl">
                    <div className="min-w-0">
                      <p className="text-xs font-black text-on-surface truncate">@{a.username || 'unknown'}</p>
                      <p className="text-[10px] text-on-surface-variant/60 truncate">{a.first_name}</p>
                    </div>
                    <select
                      value={a.role}
                      disabled={updatingRoleId === a.telegram_id}
                      onChange={(e) => handleSetRole(a.telegram_id, e.target.value)}
                      className="bg-surface border border-outline-variant/40 rounded-lg px-2 py-1.5 text-[11px] font-bold uppercase text-on-surface shrink-0 focus:outline-none disabled:opacity-50"
                    >
                      <option value="admin">{t('admin_panel_screen.role_admin')}</option>
                      <option value="promoter">{t('admin_panel_screen.role_promoter')}</option>
                      <option value="hostess">{t('admin_panel_screen.role_hostess')}</option>
                      <option value="user">{t('admin_panel_screen.role_user')}</option>
                    </select>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB: USERS */}
        {activeTab === 'users' && isAdmin && (
          <section className="bg-surface rounded-[2rem] p-6 border border-outline-variant/40 shadow-sm space-y-4 animate-fade-up">
            <form onSubmit={handleSearchSubmit} className="flex gap-2">
              <input type="text" placeholder={t('admin_panel_screen.search_profiles')} value={userSearch} onChange={(e) => setUserSearch(e.target.value)} className="flex-1 bg-surface-container border border-outline-variant/40 rounded-xl px-4 py-3 text-xs font-bold text-on-surface focus:outline-none" />
              <button type="submit" className="bg-primary text-on-primary px-5 rounded-xl text-xs font-bold active:scale-95 transition-all">{t('admin_panel_screen.query')}</button>
            </form>

            <div className="overflow-x-auto -mx-6 px-6 no-scrollbar">
              <table className="w-full text-left min-w-[450px]">
                <thead>
                  <tr className="border-b border-outline-variant/30 text-[10px] text-on-surface-variant/60 uppercase font-black">
                    <th className="pb-2">{t('admin_panel_screen.col_identity')}</th>
                    <th className="pb-2">{t('admin_panel_screen.col_access_tier')}</th>
                    <th className="pb-2 text-right">{t('admin_panel_screen.col_security_action')}</th>
                  </tr>
                </thead>
                <tbody className="text-xs font-bold divide-y divide-outline-variant/20">
                  {usersList.map(u => (
                    <tr key={u.id} className={u.is_blacklisted ? 'opacity-40 bg-red-50/30 dark:bg-red-500/5' : ''}>
                      <td className="py-3">
                        <span onClick={() => openTgUser(u.username)} className="text-on-surface font-black cursor-pointer hover:underline block">@{u.username || 'null'}</span>
                        <span className="text-[10px] text-on-surface-variant/60 block font-normal">{u.first_name} {u.last_name}</span>
                      </td>
                      <td className="py-3 font-mono text-[11px] uppercase tracking-wider text-on-surface">{u.role}</td>
                      <td className="py-3 text-right">
                        <button onClick={() => handleToggleBlacklist(u.telegram_id, u.is_blacklisted)} className={`p-2 rounded-xl transition-all ${u.is_blacklisted ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-400'}`}>
                          {u.is_blacklisted ? <UserCheck size={14} /> : <UserX size={14} />}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-outline-variant/30 pt-4 text-xs">
                <span className="font-mono text-on-surface-variant/60 font-bold">{t('admin_panel_screen.total_label', { count: userTotal })}</span>
                <div className="flex items-center gap-1.5">
                  <button type="button" disabled={userPage === 1 || loading} onClick={() => setUserPage(prev => Math.max(prev - 1, 1))} className="w-8 h-8 rounded-lg border border-outline-variant/40 flex items-center justify-center bg-surface disabled:opacity-40 text-on-surface"><ChevronLeft size={14} /></button>
                  <span className="font-mono font-black px-3 py-1 bg-surface-container rounded-md text-on-surface">{userPage} / {totalPages}</span>
                  <button type="button" disabled={userPage === totalPages || loading} onClick={() => setUserPage(prev => Math.min(prev + 1, totalPages))} className="w-8 h-8 rounded-lg border border-outline-variant/40 flex items-center justify-center bg-surface disabled:opacity-40 text-on-surface"><ChevronRight size={14} /></button>
                </div>
              </div>
            )}
          </section>
        )}

        {/* TAB: BROADCAST */}
        {activeTab === 'broadcast' && isAdmin && (
          <div className="space-y-6">
            <section className="bg-surface rounded-[2rem] p-6 border border-outline-variant/40 shadow-sm space-y-4">
              <h3 className="text-[10px] font-black uppercase tracking-widest text-on-surface-variant/70">{t('admin_panel_screen.compose_broadcast')}</h3>
              
              <div className="space-y-2 relative">
                <div className="relative">
                  <textarea placeholder={t('admin_panel_screen.write_message_placeholder')} value={broadcastText} onChange={(e) => setBroadcastText(e.target.value)} className="w-full min-h-[120px] bg-surface-container border border-outline-variant/40 rounded-2xl p-4 pr-12 text-xs font-bold text-on-surface focus:outline-none" />
                  <button type="button" onClick={() => setShowEmojiPicker(!showEmojiPicker)} className="absolute right-4 top-4 p-1 text-on-surface-variant/60"><Smile size={18} /></button>
                </div>

                {showEmojiPicker && (
                  <div ref={emojiPickerRef} className="absolute right-0 top-[130px] z-50 bg-surface border border-outline-variant/40 rounded-2xl p-3 shadow-xl max-w-[240px]">
                    <div className="grid grid-cols-6 gap-2">
                      {quickEmojis.map(emoji => (
                        <button key={emoji} type="button" onClick={() => insertEmoji(emoji)} className="w-7 h-7 flex items-center justify-center text-sm rounded-lg hover:bg-surface-container">{emoji}</button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-2 bg-surface-container border border-outline-variant/40 rounded-2xl px-4 py-3">
                  <Image size={14} className="text-on-surface-variant/60" />
                  <input type="text" placeholder={t('admin_panel_screen.image_url_placeholder')} value={broadcastImg} onChange={(e) => setBroadcastImg(e.target.value)} className="bg-transparent w-full text-xs font-bold text-on-surface focus:outline-none" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 pt-2">
                {['all', 'event_buyers'].map((type) => (
                  <button key={type} onClick={() => setAudienceType(type as any)} className={`py-2.5 px-1 rounded-xl font-bold text-[10px] uppercase tracking-wider border ${audienceType === type ? 'bg-primary text-on-primary border-primary' : 'bg-surface-container text-on-surface-variant/60 border-outline-variant/40'}`}>
                    {type === 'all' ? t('admin_panel_screen.audience_all') : t('admin_panel_screen.audience_event_buyers')}
                  </button>
                ))}
              </div>

              <div className="flex gap-2 pt-2">
                <button onClick={() => handleBroadcast(true)} className="w-1/3 border border-outline-variant/60 rounded-2xl py-3.5 text-[11px] font-black uppercase tracking-wider text-on-surface-variant">{t('admin_panel_screen.test_run')}</button>
                <button onClick={() => handleBroadcast(false)} className="flex-1 bg-[#A50021] text-white rounded-2xl py-3.5 flex items-center justify-center gap-2 text-[11px] font-black uppercase tracking-wider active:scale-95 transition-all shadow-md"><Send size={12} /> {t('admin_panel_screen.blast_matrix')}</button>
              </div>
            </section>

            <section className="bg-surface rounded-[2rem] p-6 border border-outline-variant/40 shadow-sm space-y-3">
              <h3 className="text-[10px] font-black uppercase tracking-widest text-on-surface-variant/70">{t('admin_panel_screen.broadcast_pipeline_history')}</h3>
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {broadcastHistory.map(job => (
                  <div key={job.id} className="p-3 bg-surface-container border border-outline-variant/30 rounded-xl flex justify-between items-center text-xs">
                    <div className="max-w-[70%]">
                      <p className="font-bold text-on-surface truncate">{job.message_text}</p>
                      <p className="text-[9px] font-mono text-on-surface-variant/60">{new Date(job.created_at).toLocaleDateString()}</p>
                    </div>
                    <div className="text-right">
                      <span className="text-[9px] font-mono bg-zinc-900 text-white px-2 py-0.5 rounded uppercase font-black">{job.status}</span>
                      <span className="text-[9px] text-on-surface-variant/60 font-bold block mt-0.5">{job.total_recipients} {t('admin_panel_screen.recipients_short')}</span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* TAB: LIVE DASHBOARD */}
        {activeTab === 'live' && (
          <div className="space-y-6">
            <section className="bg-surface rounded-[2rem] p-6 border border-outline-variant/40 shadow-sm space-y-2">
              <label className="text-[10px] font-bold uppercase tracking-widest text-on-surface-variant/70 block px-1">{t('admin_panel_screen.hook_target_stream')}</label>
              <select value={selectedLiveEventId} onChange={(e) => { setSelectedLiveEventId(e.target.value); startLivePolling(e.target.value); }} className="w-full bg-surface-container border border-outline-variant/40 rounded-2xl px-5 py-4 text-sm font-black text-on-surface focus:outline-none">
                {activeEvents.map(ev => (
                  <option key={ev.id} value={ev.id}>{ev.title}</option>
                ))}
              </select>
            </section>

            {liveData ? (
              <>
                <section className="grid grid-cols-2 gap-3">
                  <div className="bg-surface border border-outline-variant/40 rounded-[1.5rem] p-4 text-center">
                    <p className="text-2xl font-black font-mono text-on-surface">{liveData.total_issued}</p>
                    <p className="text-[9px] font-black uppercase text-on-surface-variant/60 tracking-wider">{t('admin_panel_screen.issued_pool')}</p>
                  </div>
                  <div className="bg-surface border border-outline-variant/40 rounded-[1.5rem] p-4 text-center">
                    <p className="text-2xl font-black font-mono text-[#A50021]">{liveData.total_scanned}</p>
                    <p className="text-[9px] font-black uppercase text-on-surface-variant/60 tracking-wider">{t('admin_panel_screen.scanned_guard')}</p>
                  </div>
                  <div className="bg-surface border border-outline-variant/40 rounded-[1.5rem] p-4 text-center">
                    <p className="text-2xl font-black font-mono text-on-surface-variant">{liveData.remaining}</p>
                    <p className="text-[9px] font-black uppercase text-on-surface-variant/60 tracking-wider">{t('admin_panel_screen.remaining_outside')}</p>
                  </div>
                  <div className="bg-zinc-900 border border-zinc-900 rounded-[1.5rem] p-4 text-center text-white">
                    <p className="text-2xl font-black font-mono text-emerald-400">{liveData.conversion}%</p>
                    <p className="text-[9px] font-black uppercase text-zinc-500 tracking-wider">{t('admin_panel_screen.gate_conversion')}</p>
                  </div>
                </section>

                {/* По категориям: «FAN: вошло X из Y», «BACKSTAGE: вошло X из Y» */}
                {liveData.by_category && liveData.by_category.length > 1 && (
                  <section className="grid grid-cols-2 gap-3">
                    {liveData.by_category.map(c => {
                      const cat = normCategory(c.category);
                      const pct = c.issued > 0 ? Math.round((c.scanned / c.issued) * 100) : 0;
                      return (
                        <div key={cat} className="bg-surface rounded-[1.5rem] p-4 border-2" style={{ borderColor: `${CATEGORY_COLORS[cat] || '#71717a'}66` }}>
                          <CategoryBadge category={cat} />
                          <p className="mt-2 text-sm text-on-surface-variant">
                            {cx.entered} <span className="font-black text-on-surface text-lg tabular-nums">{c.scanned}</span> {cx.of} <span className="font-bold tabular-nums">{c.issued}</span>
                          </p>
                          <div className="mt-2 h-1.5 rounded-full bg-surface-container overflow-hidden">
                            <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: CATEGORY_COLORS[cat] || '#71717a' }} />
                          </div>
                        </div>
                      );
                    })}
                  </section>
                )}

                <section className="bg-surface rounded-[2rem] p-6 border border-outline-variant/40 shadow-sm space-y-4">
                  <h3 className="text-[10px] font-black uppercase tracking-widest text-on-surface-variant/70 flex items-center gap-1"><Clock size={12} /> {t('admin_panel_screen.hourly_scan_influx')}</h3>
                  <div className="flex items-end justify-between h-24 pt-4 border-b border-outline-variant/30 px-2">
                    {liveData.hourly?.map((h, i) => {
                      const maxCount = Math.max(...liveData.hourly.map(o => o.count), 1);
                      const barHeight = (h.count / maxCount) * 100;
                      return (
                        <div key={i} className="flex flex-col items-center flex-1 group">
                          <span className="text-[8px] font-mono font-black opacity-0 group-hover:opacity-100 text-on-surface mb-1">{h.count}</span>
                          <div className="w-4 bg-zinc-900 dark:bg-zinc-600 group-hover:bg-[#A50021] rounded-t transition-all duration-500" style={{ height: `${Math.max(barHeight, 8)}%` }} />
                          <span className="text-[8px] font-mono font-bold text-on-surface-variant/60 mt-1.5">{h.hour}</span>
                        </div>
                      );
                    })}
                  </div>
                </section>

                <section className="bg-surface rounded-[2rem] p-6 border border-outline-variant/40 shadow-sm space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[10px] font-black uppercase tracking-widest text-on-surface-variant/70 flex items-center gap-1"><Flame size={12} className="text-orange-500 animate-pulse" /> {t('admin_panel_screen.live_scan_feed')}</h3>
                    <span className="text-[8px] font-mono text-on-surface-variant/60">{t('admin_panel_screen.sync_label', { time: liveData.updated_at ? new Date(liveData.updated_at).toLocaleTimeString() : '...' })}</span>
                  </div>
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {liveData.recent_scans?.map((scan, idx) => (
                      <div key={idx} className="p-3 bg-surface-container border border-outline-variant/30 rounded-2xl flex justify-between items-center">
                        <div>
                          <p className="text-xs font-black text-on-surface flex items-center gap-1.5">{scan.first_name || 'Guest'} <CategoryBadge category={scan.category} size="xs" /></p>
                          <p className="text-[10px] font-bold text-blue-600 dark:text-blue-400" onClick={() => openTgUser(scan.username)}>@{scan.username || 'unknown'}</p>
                        </div>
                        <div className="text-right">
                          <p className="text-[10px] font-mono font-black bg-surface-container-high dark:bg-zinc-700 text-on-surface px-2 py-0.5 rounded">{scan.ticket_code}</p>
                          <p className="text-[8px] font-mono text-on-surface-variant/60 mt-1">{new Date(scan.scanned_at).toLocaleTimeString()}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              </>
            ) : (
              <div className="bg-surface rounded-[2rem] p-12 text-center text-on-surface-variant/60 text-xs">{t('admin_panel_screen.awaiting_gate_stream')}</div>
            )}
          </div>
        )}

      </main>
    </div>
  );
}
