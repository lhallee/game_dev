/**
 * Dates for any century. Years count astronomically: 1 BC is year 0 and
 * 1250 BC is -1249. Hours are local solar time, so 12 is when the sun stands
 * highest on average, as every clock ran before railways.
 */
export interface GameDate {
  year: number
  /** 1 to 12. */
  month: number
  day: number
  /** 0 to 24. */
  hour: number
  /** Which calendar the numbers are in. Most of Europe left the Julian calendar between 1582 and 1923. */
  calendar?: Calendar
}
export type Calendar = 'gregorian' | 'julian'

/** Days since noon on January 1, 4713 BC. The one count of days that never changes. */
export function toJulianDay(d: GameDate): number {
  const a = Math.floor((14 - d.month) / 12)
  const y = d.year + 4800 - a
  const m = d.month + 12 * a - 3
  let n = d.day + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4)
  n += d.calendar === 'julian' ? -32083 : -Math.floor(y / 100) + Math.floor(y / 400) - 32045
  return n + (d.hour - 12) / 24
}

export function fromJulianDay(jd: number, calendar: Calendar = 'gregorian'): GameDate {
  const whole = Math.floor(jd + 0.5)
  const hour = (jd + 0.5 - whole) * 24
  let b = 0
  let c = whole + 32082
  if (calendar === 'gregorian') {
    const a = whole + 32044
    b = Math.floor((4 * a + 3) / 146097)
    c = a - Math.floor((146097 * b) / 4)
  }
  const d = Math.floor((4 * c + 3) / 1461)
  const e = c - Math.floor((1461 * d) / 4)
  const m = Math.floor((5 * e + 2) / 153)
  return {
    year: 100 * b + d - 4800 + Math.floor(m / 10),
    month: m + 3 - 12 * Math.floor(m / 10),
    day: e - Math.floor((153 * m + 2) / 5) + 1,
    hour,
    calendar,
  }
}

/** The same moment written in another calendar. England's January 1 in 1700 was already January 11 in France. */
export const toCalendar = (d: GameDate, calendar: Calendar): GameDate => fromJulianDay(toJulianDay(d), calendar)

/** Move a date by any number of hours. */
export const addHours = (d: GameDate, hours: number): GameDate => fromJulianDay(toJulianDay(d) + hours / 24, d.calendar)

/**
 * How far through the seasons a date is, 0..1 from the start of January. Always
 * uses the Gregorian year, so midwinter stays midwinter in every century.
 */
export function yearFraction(d: GameDate): number {
  const jd = toJulianDay(d)
  const { year } = fromJulianDay(jd)
  const start = toJulianDay({ year, month: 1, day: 1, hour: 0 })
  const end = toJulianDay({ year: year + 1, month: 1, day: 1, hour: 0 })
  return (jd - start) / (end - start)
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const formatYear = (year: number) => (year > 0 ? `${year}` : `${1 - year} BC`)
export const formatDate = (d: GameDate) => `${d.day} ${MONTHS[d.month - 1]} ${formatYear(d.year)}`
