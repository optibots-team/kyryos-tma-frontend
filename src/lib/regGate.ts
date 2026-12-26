// ============================================================
// lib/regGate.ts — «сначала регистрация, потом покупка»
//
// smart-function отвечает 403 { code: 'REGISTRATION_REQUIRED' }, если человек не прошёл регистрацию.
// Тогда любой экран покупки вызывает askRegistration(): App открывает форму регистрации поверх экрана
// и возвращает true после успешной регистрации (false — если форму закрыли).
// После true экран сам повторяет ту же покупку с теми же параметрами.
// ============================================================

type Opener = (notice?: string) => Promise<boolean>;

let opener: Opener | null = null;

export function setRegistrationOpener(fn: Opener | null) {
  opener = fn;
}

export function askRegistration(notice?: string): Promise<boolean> {
  return opener ? opener(notice) : Promise.resolve(false);
}

export function isRegistrationRequired(status: number, data: any): boolean {
  return data?.code === 'REGISTRATION_REQUIRED' || (status === 403 && /registration/i.test(String(data?.error || '')));
}
