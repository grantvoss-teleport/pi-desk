/** The label shown for a session in the sidebar. */
export function displayName(s: { name?: string; firstMessage?: string }, max = 60): string {
  const name = s.name?.trim();
  if (name) return name;
  const msg = s.firstMessage?.trim();
  if (msg) return msg.length > max ? `${msg.slice(0, max - 1).trimEnd()}…` : msg;
  return "New session";
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Compact relative date: "09:05", "Yesterday", "Jan 3", "Dec 31, 2025". */
export function formatWhen(ms: number, now: Date = new Date()): string {
  const d = new Date(ms);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (ms >= startOfToday) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (ms >= startOfToday - 86_400_000) return "Yesterday";
  const md = `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  return d.getFullYear() === now.getFullYear() ? md : `${md}, ${d.getFullYear()}`;
}

const pad = (n: number) => String(n).padStart(2, "0");
