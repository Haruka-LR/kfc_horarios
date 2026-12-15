export type ScheduleSummary = {
  id: string;
  branch_name: string;
  week_start_date: string;
  week_end_date: string;
  original_filename: string;
  created_at: string;
};

export type WeekRangeFilter = "all" | "current" | "past";
export type DayStatusFilter = "all" | "working" | "off";
export type ScheduleTimeframe = "current" | "upcoming" | "past";

export function getLocalTodayIso(referenceDate = new Date()): string {
  const year = referenceDate.getFullYear();
  const month = String(referenceDate.getMonth() + 1).padStart(2, "0");
  const day = String(referenceDate.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getScheduleBranches(schedules: ScheduleSummary[]): string[] {
  const branches = new Set<string>();
  for (const item of schedules) {
    if (item.branch_name.trim()) branches.add(item.branch_name.trim());
  }
  return Array.from(branches).sort((a, b) => a.localeCompare(b, "es-MX"));
}

export function getCurrentOrLatestScheduleId(
  schedules: ScheduleSummary[],
  todayIso = "",
): string | null {
  if (schedules.length === 0) return null;
  if (todayIso) {
    const activeWeek = schedules.find(
      (item) => item.week_start_date <= todayIso && item.week_end_date >= todayIso,
    );
    if (activeWeek) return activeWeek.id;
  }
  return schedules[0].id;
}

export function classifyScheduleTimeframe(
  schedule: ScheduleSummary,
  currentOrLatestId: string | null,
  todayIso = "",
): ScheduleTimeframe {
  if (todayIso) {
    if (schedule.week_start_date <= todayIso && schedule.week_end_date >= todayIso) {
      return "current";
    }
    if (schedule.week_start_date > todayIso) {
      return "upcoming";
    }
  }
  if (schedule.id === currentOrLatestId) {
    return "current";
  }
  return "past";
}

export function filterSchedules(
  schedules: ScheduleSummary[],
  options: {
    range: WeekRangeFilter;
    branch: string;
    currentOrLatestId: string | null;
    todayIso?: string;
  },
): ScheduleSummary[] {
  const todayIso = options.todayIso ?? "";
  const byBranch =
    options.branch === "all"
      ? schedules
      : schedules.filter((item) => item.branch_name === options.branch);

  if (options.range === "all") return byBranch;

  const branchCurrentId =
    options.branch === "all"
      ? options.currentOrLatestId
      : getCurrentOrLatestScheduleId(byBranch, todayIso);

  if (options.range === "current") {
    return byBranch.filter(
      (item) => classifyScheduleTimeframe(item, branchCurrentId, todayIso) !== "past",
    );
  }

  return byBranch.filter(
    (item) => classifyScheduleTimeframe(item, branchCurrentId, todayIso) === "past",
  );
}

export function getTimeframeBadgeLabel(timeframe: ScheduleTimeframe): string {
  if (timeframe === "current") return "Semana actual";
  if (timeframe === "upcoming") return "Próxima semana";
  return "Semana pasada";
}

export function partitionDayPresence<
  T extends { shifts: Record<string, { isDayOff: boolean; startTime: string | null } | undefined> },
>(employees: T[], dayKey: string): {
  working: T[];
  off: T[];
  workingCount: number;
  offCount: number;
} {
  if (dayKey === "all") {
    return {
      working: employees,
      off: [],
      workingCount: employees.length,
      offCount: 0,
    };
  }

  const working: T[] = [];
  const off: T[] = [];

  for (const person of employees) {
    const shift = person.shifts[dayKey];
    if (shift && !shift.isDayOff) {
      working.push(person);
    } else {
      off.push(person);
    }
  }

  return {
    working,
    off,
    workingCount: working.length,
    offCount: off.length,
  };
}
