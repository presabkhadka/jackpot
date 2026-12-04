const credits = new Intl.NumberFormat('en-US');

/** 2450 -> "2,450" */
export const formatCredits = (n: number) => credits.format(n);

/** 23:38:14 in the player's local time */
export const formatTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** "kai_arcade" -> "KA" */
export const initials = (username: string) => username.replace(/[^a-zA-Z0-9]/g, '').slice(0, 2).toUpperCase() || '??';

/** 499, "usd" -> "$4.99". */
export function formatMoney(minor: number, currency: string) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency.toUpperCase() }).format(minor / 100);
}
