import type { Employee, PayrollState } from './payroll'
import { cycleDays, eligibleTransport, vacationWindow } from './payroll-vacation'
import type { Workweek } from './payroll-workdays'

export type BenefitKind = 'prima' | 'cesantias' | 'intereses'
export type BenefitBasis = { period: string; through: string; monthly: number; excludedDays: number }
export type BenefitPayment = {
  id: string
  kind: BenefitKind
  period: string
  date: string
  amount: number
  reference: string
}
export type BenefitProfile = {
  start: string
  end?: string
  workweek?: Workweek
  openingDate: string
  openingUsed: number
  regime: 'ordinary' | 'integral'
  bases: BenefitBasis[]
  payments: BenefitPayment[]
}
export const benefitNames: Record<BenefitKind, string> = {
  prima: 'Prima de servicios',
  cesantias: 'Cesantías',
  intereses: 'Intereses de cesantías'
}
export const benefitCents = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100
export function bogotaDay(now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Bogota' }).format(now)
}
export const validDay = (s: string) =>
  /^\d{4}-\d\d-\d\d$/.test(s) &&
  Number.isFinite(Date.parse(s + 'T12:00Z')) &&
  new Date(s + 'T12:00Z').toISOString().slice(0, 10) === s
function lastOfMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}
export function anniversary(start: string, year: number) {
  const month = Number(start.slice(5, 7)),
    day = Math.min(Number(start.slice(-2)), lastOfMonth(year, month))
  return [String(year), start.slice(5, 7), String(day).padStart(2, '0')].join('-')
}
function yearsEarned(start: string, date: string) {
  const year = Number(date.slice(0, 4))
  return Math.max(0, year - Number(start.slice(0, 4)) - (anniversary(start, year) > date ? 1 : 0))
}
export function leaveLedger(state: PayrollState, employee: Employee) {
  return state.periods
    .flatMap((period) => {
      const h = period.hours.find((row) => row.employeeId === employee.id),
        v = h?.vacationLeave
      if (!v) return []
      return [{ period: period.id, from: v.start, leave: v, closed: period.status === 'cerrada' }]
    })
    .sort((a, b) => a.from.localeCompare(b.from))
}
export function vacationBalance(state: PayrollState, employee: Employee, asOf: string) {
  const profile = employee.benefits
  if (!profile) return null
  const years = yearsEarned(profile.start, profile.end && profile.end < asOf ? profile.end : asOf),
    next = anniversary(profile.start, Number(profile.start.slice(0, 4)) + years + 1)
  const recorded = leaveLedger(state, employee)
  const used =
    (asOf >= profile.openingDate ? profile.openingUsed : 0) +
    recorded.filter((r) => r.from <= asOf).reduce((n, r) => n + r.leave.businessDays, 0)
  return {
    earned: years * 15,
    used,
    available: years * 15 - used,
    next,
    reserved: recorded.filter((r) => r.from > asOf).reduce((n, r) => n + r.leave.businessDays, 0)
  }
}
// Commercial payroll months have 30 units, including a complete February.
// Difference of boundaries is additive even for two halves or a start on the 31st.
export function benefitDays(start: string, end: string) {
  if (start > end) return 0
  const ordinal = (s: string, isEnd: boolean) => {
    const year = Number(s.slice(0, 4)),
      month = Number(s.slice(5, 7)),
      day = Number(s.slice(-2))
    return (
      year * 360 +
      (month - 1) * 30 +
      (isEnd && day === lastOfMonth(year, month) ? 30 : Math.min(day, 30)) -
      (isEnd ? 0 : 1)
    )
  }
  return Math.max(0, ordinal(end, true) - ordinal(start, false))
}
export function benefitWindow(key: string) {
  if (!/^(19|20)\d{2}(-S[12])?$/.test(key)) throw Error('Selecciona un período de prestaciones válido.')
  const y = key.slice(0, 4)
  return {
    start: y + (key.endsWith('S2') ? '-07-01' : '-01-01'),
    end: y + (key.endsWith('S1') ? '-06-30' : '-12-31')
  }
}
function estimatedBenefitBase(
  employee: Employee,
  start: string,
  end: string,
  days: number,
  state?: PayrollState
) {
  const transport = eligibleTransport(employee, { start: end }) ? employee.transport : 0
  let adjustment = 0
  for (const period of state?.periods ?? []) {
    const h = period.hours.find((h) => h.employeeId === employee.id)
    if (!h?.vacationLeave) continue
    const historical =
      (period.calculationBase?.employees ?? period.snapshot?.employees)?.find((e) => e.id === employee.id) ??
      employee
    const range = vacationWindow(historical, period)
    if (range.start < start || range.end > end) continue
    const allowance = eligibleTransport(historical, period) ? historical.transport : 0
    adjustment += (transport * cycleDays(historical) - allowance * h.vacationLeave.transportDays) / 30
  }
  return benefitCents(employee.salary + Math.max(0, transport - (days > 0 ? (adjustment * 30) / days : 0)))
}
export function benefitLine(
  employee: Employee,
  kind: BenefitKind,
  key: string,
  asOf: string,
  state?: PayrollState
) {
  const profile = employee.benefits!,
    window = benefitWindow(key)
  const start = profile.start > window.start ? profile.start : window.start,
    end = [asOf, profile.end || asOf, window.end].sort()[0]
  const base = profile.bases.find((b) => b.period === key && b.through <= asOf)
  const confirmed = !!base && base.through === end
  const days = Math.max(0, benefitDays(start, end) - (base?.excludedDays || 0))
  const monthly = base?.monthly ?? estimatedBenefitBase(employee, start, end, days, state)
  const principal = benefitCents((monthly * days) / 360),
    gross = kind === 'intereses' ? benefitCents((principal * 0.12 * days) / 360) : principal
  const paid = benefitCents(
    profile.payments
      .filter((p) => p.kind === kind && p.period === key && p.date <= asOf)
      .reduce((sum, p) => sum + p.amount, 0)
  )
  const following = String(Number(key.slice(0, 4)) + 1)
  const ordinaryDue =
    kind === 'prima'
      ? key.slice(0, 4) + (key.endsWith('S1') ? '-06-30' : '-12-20')
      : following + (kind === 'cesantias' ? '-02-14' : '-01-31')
  const due = profile.end && profile.end < ordinaryDue ? profile.end : ordinaryDue
  // A historic period must be reconciled against its own salary and payment history.
  const accrued =
    profile.regime === 'integral'
      ? 0
      : end < start
        ? 0
        : !confirmed && (window.end < asOf || (!!profile.end && profile.end < asOf))
          ? null
          : gross
  return {
    key,
    kind,
    start,
    end,
    days,
    monthly,
    confirmed,
    accrued,
    paid,
    pending: accrued === null ? null : benefitCents(accrued - paid),
    due
  }
}
export function benefitsIssue(state: PayrollState, asOf = bogotaDay()): string | null {
  for (const employee of state.employees) {
    const p = employee.benefits,
      entries = leaveLedger(state, employee)
    if (!p) {
      if (entries.length) return 'Registra la fecha de inicio del contrato antes de liquidar vacaciones.'
      continue
    }
    if (
      !validDay(p.start) ||
      !validDay(p.openingDate) ||
      p.start > p.openingDate ||
      p.openingDate > asOf ||
      p.start < '1900-01-01'
    )
      return 'Revisa las fechas de inicio del contrato y del saldo inicial.'
    if (p.end && (!validDay(p.end) || p.end < p.start || p.openingDate > p.end))
      return 'Revisa la terminación del contrato y la fecha del saldo inicial.'
    if (p.openingUsed > yearsEarned(p.start, p.openingDate) * 15)
      return 'El disfrute anterior supera las vacaciones causadas a la fecha de apertura.'
    let used = p.openingUsed
    for (const r of entries) {
      if (p.end && r.leave.end > p.end) return 'El disfrute excede la fecha de terminación del contrato.'
      if (r.from < p.openingDate)
        return 'El disfrute del corte es anterior a la apertura de la ficha. Revisa su saldo inicial.'
      if (!yearsEarned(p.start, r.from))
        return 'Las vacaciones se habilitan en el primer aniversario del contrato.'
      used += r.leave.businessDays
      if (used > yearsEarned(p.start, r.from) * 15)
        return 'Los días hábiles superan el saldo disponible al inicio del disfrute.'
    }
    if (
      new Set(p.bases.map((b) => b.period)).size !== p.bases.length ||
      new Set(p.payments.map((b) => b.id)).size !== p.payments.length
    )
      return 'Hay registros de prestaciones duplicados.'
    for (const b of p.bases) {
      const w = benefitWindow(b.period),
        first = w.start > p.start ? w.start : p.start
      if (
        b.through < first ||
        b.through > w.end ||
        (!!p.end && b.through > p.end) ||
        b.through > asOf ||
        b.excludedDays > benefitDays(first, b.through)
      )
        return 'La base y los días descontables deben corresponder al período causado.'
    }
    for (const payment of p.payments) {
      const w = benefitWindow(payment.period)
      if (
        (payment.kind === 'prima') !== payment.period.includes('-S') ||
        w.end < p.start ||
        (!!p.end && w.start > p.end) ||
        payment.date < p.start ||
        payment.date < w.start ||
        payment.date > asOf
      )
        return 'Verifica el período y la fecha efectiva del pago o consignación.'
    }
    if (p.regime === 'integral' && (p.bases.length || p.payments.length))
      return 'Revisa el historial ordinario antes de cambiar el régimen salarial.'
  }
  return null
}
