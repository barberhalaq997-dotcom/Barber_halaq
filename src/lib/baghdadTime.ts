const WD = ['یەکشەممە', 'دووشەممە', 'سێشەممە', 'چوارشەممە', 'پێنجشەممە', 'هەینی', 'شەممە'];
const RELATIVE_DAY_LABELS = ['ئەمڕۆ', 'بەیانی', 'دوو بەیانی'];

export const TIMEZONE = 'Asia/Baghdad';
// Iraq (Asia/Baghdad) is permanently UTC+03:00 (no DST)
const BAGHDAD_OFFSET_HOURS = 3;

export const EVERY_HOUR: number[] = Array.from({ length: 16 }, (_, i) => 9 + i); // 9..24 (9:00 AM to 1:00 AM)

export interface DayOption {
  key: string;
  label: string;
  offset: number;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

export function getBaghdadDateParts(date: Date = new Date()): { year: number; month: number; day: number } {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(date);
  const year = Number(parts.find((p) => p.type === 'year')?.value ?? '2026');
  const month = Number(parts.find((p) => p.type === 'month')?.value ?? '1');
  const day = Number(parts.find((p) => p.type === 'day')?.value ?? '1');
  return { year, month, day };
}

export function getBaghdadTodayKey(now: Date = new Date()): string {
  const { year, month, day } = getBaghdadDateParts(now);
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function addDaysToKey(dayKey: string, offsetDays: number): { key: string; dayOfWeek: number; month: number; day: number } {
  const [y, m, d] = dayKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays));
  const year = dt.getUTCFullYear();
  const month = dt.getUTCMonth() + 1;
  const day = dt.getUTCDate();
  return {
    key: `${year}-${pad2(month)}-${pad2(day)}`,
    dayOfWeek: dt.getUTCDay(),
    month,
    day,
  };
}

export function formatDayLabel(offset: number, dayOfWeek: number, day: number, month: number): string {
  const prefix = RELATIVE_DAY_LABELS[offset] ? `${RELATIVE_DAY_LABELS[offset]} · ` : '';
  const suffix = offset > 2 ? ` · ${day}/${month}` : '';
  return `${prefix}${WD[dayOfWeek]}${suffix}`;
}

export function buildDaysFromToday(count: number, now: Date = new Date()): DayOption[] {
  const todayKey = getBaghdadTodayKey(now);
  const out: DayOption[] = [];
  for (let i = 0; i <= count; i++) {
    const info = addDaysToKey(todayKey, i);
    out.push({
      key: info.key,
      label: formatDayLabel(i, info.dayOfWeek, info.day, info.month),
      offset: i,
    });
  }
  return out;
}

export function formatDayKeyLabel(dayKey: string, now: Date = new Date()): string {
  const todayKey = getBaghdadTodayKey(now);
  const [ty, tm, td] = todayKey.split('-').map(Number);
  const [y, m, d] = dayKey.split('-').map(Number);
  const todayUtc = Date.UTC(ty, tm - 1, td);
  const targetUtc = Date.UTC(y, m - 1, d);
  const offset = Math.round((targetUtc - todayUtc) / (24 * 60 * 60 * 1000));
  const dow = new Date(targetUtc).getUTCDay();
  if (offset >= 0 && offset <= 2) {
    return formatDayLabel(offset, dow, d, m);
  }
  return `${WD[dow]} · ${d}/${m}`;
}

export function formatSlotId(dayKey: string, hour: number): string {
  return `${dayKey}_${pad2(hour)}`;
}

// Matches alalaq.html hour label wording verbatim
export function hourLabel(h: number): string {
  const hr12 = h % 12 || 12;
  const period = h < 12 ? 'بەیانی' : h < 15 ? 'نیوەڕۆ' : h < 18 ? 'دوانیوەڕۆ' : h < 20 ? 'ئێوارە' : 'شەو';
  return `${hr12}:00 ${period}`;
}

export function getBookingUtcMillis(dayKey: string, hour: number): number {
  const [y, m, d] = dayKey.split('-').map(Number);
  return Date.UTC(y, m - 1, d, hour - BAGHDAD_OFFSET_HOURS, 0, 0);
}

export function formatWorkingRangeSubtitle(hours: number[]): string {
  const valid = hours.filter((h) => EVERY_HOUR.includes(h)).sort((a, b) => a - b);
  if (!valid.length) return 'نۆرەگرتنی سەرتاشین';
  return `نۆرەگرتنی سەرتاشین · ${hourLabel(valid[0])} تا ${hourLabel(valid[valid.length - 1] + 1)}`;
}
