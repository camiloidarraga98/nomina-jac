import { env } from 'cloudflare:workers';

export function mailKey() {
  if (!env.PAYROLL_MAIL_KEY) throw new Error('La conexión de correo todavía no está preparada.');
  return env.PAYROLL_MAIL_KEY;
}
