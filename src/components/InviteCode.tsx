// ============================================================
// components/InviteCode.tsx — карточка приглашения во вкладке «Коды»
// Код + ссылка-приглашение (t.me/...?startapp=code_<КОД>): QR, «Поделиться», «Скопировать ссылку».
// QR рисуется по нажатию, чтобы список из сотен кодов не тормозил.
// ============================================================
import { useState, type ReactNode } from 'react';
import QRCode from 'react-qr-code';
import { Share2, Copy, QrCode, Check } from 'lucide-react';

type Props = {
  code: string;
  link?: string | null;
  eventTitle?: string;
  badge?: ReactNode;      // статус кода (использован / свободен)
  children?: ReactNode;   // гость, Instagram и т.п.
  labels: { share: string; copy: string; copied: string; qr: string; hideQr: string; invite: (title: string) => string };
};

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fallback ниже */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export default function InviteCode({ code, link, eventTitle, badge, children, labels }: Props) {
  const [showQr, setShowQr] = useState(false);
  const [copied, setCopied] = useState(false);

  const share = () => {
    if (!link) return;
    const url = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(labels.invite(eventTitle || 'Kyrios'))}`;
    const tg = window.Telegram?.WebApp;
    if (tg?.openTelegramLink) tg.openTelegramLink(url);
    else window.open(url, '_blank');
  };

  const copy = async () => {
    if (!link) return;
    if (await copyText(link)) {
      setCopied(true);
      window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.('success');
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const btn = 'flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-bold active:scale-95 transition-all disabled:opacity-40';

  return (
    <div className="bg-surface-container/50 border border-outline-variant/30 rounded-2xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <span className="font-mono font-black text-base text-on-surface tracking-wide break-all">{code}</span>
        {badge}
      </div>

      {children}

      <div className="flex gap-2">
        <button onClick={share} disabled={!link} className={`${btn} bg-primary text-on-primary`}>
          <Share2 size={14} /> {labels.share}
        </button>
        <button onClick={copy} disabled={!link} className={`${btn} bg-surface border border-outline-variant/40 text-on-surface`}>
          {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? labels.copied : labels.copy}
        </button>
        <button onClick={() => setShowQr(v => !v)} disabled={!link} aria-label={showQr ? labels.hideQr : labels.qr}
          className={`w-11 shrink-0 flex items-center justify-center rounded-xl border active:scale-95 transition-all disabled:opacity-40 ${showQr ? 'bg-on-surface text-surface border-on-surface' : 'bg-surface border-outline-variant/40 text-on-surface'}`}>
          <QrCode size={16} />
        </button>
      </div>

      {showQr && link && (
        <div className="bg-white rounded-xl p-4 mx-auto w-full max-w-[220px]">
          <QRCode value={link} level="M" style={{ width: '100%', height: 'auto' }} viewBox="0 0 256 256" />
        </div>
      )}
    </div>
  );
}
