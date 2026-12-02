const base = (import.meta.env.VITE_API_URL || 'http://localhost:3001/api').replace(/\/$/, '');
export async function api(path, options = {}) {
  const token = sessionStorage.getItem('shelfwise_token');
  const response = await fetch(`${base}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(options.headers || {}) },
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && path !== '/auth/login') { sessionStorage.removeItem('shelfwise_token'); window.dispatchEvent(new Event('shelfwise:logout')); }
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}
export const money = value => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(Number(value || 0));
export const shortDate = value => value ? new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(`${String(value).slice(0, 10)}T00:00:00`)) : '—';
