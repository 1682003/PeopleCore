export interface ShiftWindow {
  startAt: Date;
  endAt: Date;
  durationMinutes: number;
  crossesMidnight: boolean;
  timeZone: string;
}

function dateParts(date: string): [number, number, number] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error("INVALID_DATE");
  }

  const [year, month, day] = date.split("-").map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));

  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new Error("INVALID_DATE");
  }

  return [year, month, day];
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format();
    return true;
  } catch {
    return false;
  }
}

function localDateTimeToUtc(
  date: string,
  minuteOfDay: number,
  timeZone: string
): Date {
  const [year, month, day] = dateParts(date);

  if (!Number.isInteger(minuteOfDay) || minuteOfDay < 0 || minuteOfDay >= 1440) {
    throw new Error("INVALID_MINUTE");
  }

  if (!isValidTimeZone(timeZone)) {
    throw new Error("INVALID_TIMEZONE");
  }

  const hour = Math.floor(minuteOfDay / 60);
  const minute = minuteOfDay % 60;

  const target = Date.UTC(year, month - 1, day, hour, minute);

  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  let guess = target;

  for (let i = 0; i < 6; i++) {
    const parts = Object.fromEntries(
      formatter.formatToParts(new Date(guess)).map(p => [p.type, p.value])
    );

    const represented = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
      Number(parts.second)
    );

    const difference = target - represented;
    if (difference === 0) break;
    guess += difference;
  }

  const result = new Date(guess);

  const verified = Object.fromEntries(
    formatter.formatToParts(result).map(p => [p.type, p.value])
  );

  if (
    Number(verified.year) !== year ||
    Number(verified.month) !== month ||
    Number(verified.day) !== day ||
    Number(verified.hour) !== hour ||
    Number(verified.minute) !== minute
  ) {
    throw new Error("NONEXISTENT_LOCAL_TIME");
  }

  return result;
}

function addCalendarDay(date: string): string {
  const [year, month, day] = dateParts(date);
  const next = new Date(Date.UTC(year, month - 1, day + 1));

  return [
    next.getUTCFullYear(),
    String(next.getUTCMonth() + 1).padStart(2, "0"),
    String(next.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

export function calculateShiftWindow(input: {
  date: string;
  startMinute: number;
  endMinute: number;
  timeZone: string;
}): ShiftWindow {
  const { date, startMinute, endMinute, timeZone } = input;

  if (
    !Number.isInteger(startMinute) ||
    !Number.isInteger(endMinute) ||
    startMinute < 0 ||
    startMinute >= 1440 ||
    endMinute < 0 ||
    endMinute >= 1440 ||
    startMinute === endMinute
  ) {
    throw new Error("INVALID_SHIFT_TIME");
  }

  if (!isValidTimeZone(timeZone)) {
    throw new Error("INVALID_TIMEZONE");
  }

  const crossesMidnight = endMinute < startMinute;
  const endDate = crossesMidnight ? addCalendarDay(date) : date;

  const startAt = localDateTimeToUtc(date, startMinute, timeZone);
  const endAt = localDateTimeToUtc(endDate, endMinute, timeZone);

  const durationMinutes = Math.round(
    (endAt.getTime() - startAt.getTime()) / 60000
  );

  if (durationMinutes <= 0 || durationMinutes > 24 * 60) {
    throw new Error("INVALID_SHIFT_DURATION");
  }

  return {
    startAt,
    endAt,
    durationMinutes,
    crossesMidnight,
    timeZone,
  };
}