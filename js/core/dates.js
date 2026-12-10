// Date helpers. Date-only values are stored as local 'YYYY-MM-DD' strings so a deadline means the same
// calendar day regardless of time zone; timestamps (createdAt/updatedAt) are ISO strings.
CC.dates = (() => {
  const pad = (n) => String(n).padStart(2, '0');
  const DAY = 86400000;

  // Allows tests to freeze "now".
  let nowOverride = null;
  const now = () => (nowOverride ? new Date(nowOverride) : new Date());

  const toKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = (key) => {
    if (!key) return null;
    const [y, m, d] = key.slice(0, 10).split('-').map(Number);
    return new Date(y, m - 1, d);
  };
  const today = () => toKey(now());
  const addDays = (key, n) => {
    const d = parse(key);
    d.setDate(d.getDate() + n);
    return toKey(d);
  };
  // Whole calendar days from a → b. Math.round absorbs DST hour shifts.
  const diffDays = (a, b) => Math.round((parse(b) - parse(a)) / DAY);
  const daysUntil = (key) => diffDays(today(), key);
  // Whole days since an ISO timestamp, counted in calendar days.
  const daysSince = (iso) => (iso ? diffDays(toKey(new Date(iso)), today()) : 0);
  const isoNow = () => now().toISOString();
  const isoDaysAgo = (n) => new Date(now().getTime() - n * DAY).toISOString();

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const fmt = (key, opts = {}) => {
    if (!key) return '';
    const d = parse(key);
    const base = `${opts.weekday ? WEEKDAYS[d.getDay()] + ' ' : ''}${MONTHS[d.getMonth()]} ${d.getDate()}`;
    return opts.year || d.getFullYear() !== now().getFullYear() ? `${base}, ${d.getFullYear()}` : base;
  };
  const fmtTime = (t) => {
    if (!t) return '';
    const [h, m] = t.split(':').map(Number);
    const suffix = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 || 12;
    return m ? `${h12}:${pad(m)} ${suffix}` : `${h12} ${suffix}`;
  };
  const fmtIso = (iso) => (iso ? fmt(toKey(new Date(iso))) : '');

  // Human relative label: "Today", "Tomorrow", "in 5 days", "2 days overdue"/"2 days ago".
  const relative = (key, { overdueWord = 'overdue' } = {}) => {
    if (!key) return '';
    const n = daysUntil(key);
    if (n === 0) return 'Today';
    if (n === 1) return 'Tomorrow';
    if (n === -1) return overdueWord === 'overdue' ? '1 day overdue' : 'Yesterday';
    if (n < 0) return overdueWord === 'overdue' ? `${-n} days overdue` : `${-n} days ago`;
    return `in ${n} days`;
  };
  const agoLabel = (n) => (n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`);

  const startOfWeek = (key, weekStartsOn) => {
    const d = parse(key);
    const diff = (d.getDay() - weekStartsOn + 7) % 7;
    return addDays(key, -diff);
  };
  const startOfMonth = (key) => key.slice(0, 8) + '01';
  const addMonths = (key, n) => {
    const d = parse(startOfMonth(key));
    d.setMonth(d.getMonth() + n);
    return toKey(d);
  };
  const inRange = (key, from, to) => !!key && key >= from && key <= to;
  const weekdayNames = (weekStartsOn) => [...Array(7)].map((_, i) => WEEKDAYS[(i + weekStartsOn) % 7]);

  return {
    DAY, now, toKey, parse, today, addDays, diffDays, daysUntil, daysSince, isoNow, isoDaysAgo, fmt, fmtTime,
    fmtIso, relative, agoLabel, startOfWeek, startOfMonth, addMonths, inRange, weekdayNames, MONTHS, MONTHS_LONG,
    WEEKDAYS, setNow: (v) => (nowOverride = v),
  };
})();
