// Pure schedule helpers shared by the admin UI and the storefront config
// routes. The free-gift-discount function keeps its own copy of
// pickActiveSchedule (it is bundled separately) — keep the rule in sync.

export type ScheduleWindow = {
  enabled: boolean;
  startDate: string; // YYYY-MM-DD, shop timezone, inclusive
  endDate: string; // YYYY-MM-DD, shop timezone, inclusive
};

export type ScheduleStatus = 'live' | 'upcoming' | 'ended' | 'off' | 'invalid';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDate(value: string) {
  if (!DATE_RE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** Today's date (YYYY-MM-DD) in the given IANA timezone. */
export function todayInTimezone(timezone: string, now: Date = new Date()) {
  try {
    // en-CA formats as YYYY-MM-DD.
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone || 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export function scheduleStatus(schedule: ScheduleWindow, today: string): ScheduleStatus {
  if (!isValidDate(schedule.startDate) || !isValidDate(schedule.endDate)) return 'invalid';
  if (schedule.endDate < schedule.startDate) return 'invalid';
  if (!schedule.enabled) return 'off';
  if (today < schedule.startDate) return 'upcoming';
  if (today > schedule.endDate) return 'ended';
  return 'live';
}

/**
 * The schedule that applies today, or null. When several overlap, the one that
 * started most recently wins (so a short promo inside a longer season takes
 * over); ties go to the later entry in the list.
 */
export function pickActiveSchedule<T extends ScheduleWindow>(schedules: T[], today: string): T | null {
  let active: T | null = null;
  for (const schedule of schedules) {
    if (scheduleStatus(schedule, today) !== 'live') continue;
    if (!active || schedule.startDate >= active.startDate) active = schedule;
  }
  return active;
}
