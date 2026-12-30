import { lisbonClock, shift } from './domain';
import { birthdays } from './contacts';
import { all, getReport } from './sheets';
import type { State } from '../db/mongo';

export interface BirthdayReminder {
  id: string;
  date: string;
  names: string[];
  type: 'birth' | 'wedding';
  original: string;
}

export interface WeeklyFormReminder {
  start: string;
  end: string;
  status: 'pending' | 'needs_review';
  attendance: number;
  services: number;
  incomplete: boolean;
}

export interface TodayReminders {
  today: string;
  birthdaysToday: BirthdayReminder[];
  birthdaysUpcoming: BirthdayReminder[];
  weeklyForm: WeeklyFormReminder | null;
  unreadNotices: number;
}

function upcomingBirthdays(state: State, today: string, days = 3) {
  const end = shift(today, days);
  const months = [...new Set([today.slice(0, 7), end.slice(0, 7)])];
  const rows = months.flatMap(month => birthdays(state, month));
  const todayList: BirthdayReminder[] = [];
  const upcomingList: BirthdayReminder[] = [];
  for (const { contactIds, ...item } of rows) {
    if (item.date === today) todayList.push(item);
    else if (item.date > today && item.date <= end) upcomingList.push(item);
  }
  return { todayList, upcomingList };
}

function computeWeeklyFormReminder(state: State, now: Date): WeeklyFormReminder | null {
  const clock = lisbonClock(now);
  const today = clock.date;
  const weekday = new Date(today + 'T00:00:00Z').getUTCDay(); // 0 = Sun, 1 = Mon, ...

  // Check previous week on Monday–Wednesday first if still unsubmitted or needs review
  const candidates: Array<{ day: string; isPrevious: boolean }> = [];
  if (weekday >= 1 && weekday <= 3) candidates.push({ day: shift(today, -7), isPrevious: true });
  candidates.push({ day: today, isPrevious: false });

  for (const { day, isPrevious } of candidates) {
    const report = getReport(state, 'weekly', day);
    if (report.needsReview) {
      return {
        start: report.start,
        end: report.end,
        status: 'needs_review',
        attendance: report.attendance,
        services: report.services,
        incomplete: report.incomplete,
      };
    }
    if (!report.submission) {
      const shouldRemindCurrent = report.services > 0 || (weekday === 0 && clock.time >= '12:00');
      if (isPrevious || shouldRemindCurrent) {
        return {
          start: report.start,
          end: report.end,
          status: 'pending',
          attendance: report.attendance,
          services: report.services,
          incomplete: report.incomplete,
        };
      }
    }
  }

  return null;
}

export function buildTodayReminders(state: State, user: any, now = new Date()): TodayReminders {
  const today = lisbonClock(now).date;
  const isReader = ['admin', 'secretary', 'pastor'].includes(user.role);
  const isOffice = ['admin', 'secretary'].includes(user.role);

  const { todayList, upcomingList } = isReader
    ? upcomingBirthdays(state, today, 3)
    : { todayList: [], upcomingList: [] };

  const weeklyForm = isOffice ? computeWeeklyFormReminder(state, now) : null;

  const unreadNotices = all(state.deliveries).filter(
    item => item.recipient === user.id && item.channel === 'inApp' && item.status === 'available' && !item.readAt,
  ).length;

  return {
    today,
    birthdaysToday: todayList,
    birthdaysUpcoming: upcomingList,
    weeklyForm,
    unreadNotices,
  };
}
