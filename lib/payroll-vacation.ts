import type { Employee, Hours, Period, Item } from './payroll'

export type VacationLeave = {
  start: string
  end: string
  dates?: string[]
  paidDays: number
  businessDays: number
  transportDays: number
  basis: 'fixed' | 'variable'
  monthlyBase: number
  previousIbc: number
}

const cents = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
export const vacationPay = (leave: VacationLeave) => cents((leave.monthlyBase * leave.paidDays) / 30)
export const cycleDays = (employee: Pick<Employee, 'cycle'>) => (employee.cycle === 'mensual' ? 30 : 15)

export function vacationWindow(employee: Pick<Employee, 'cycle'>, period: Pick<Period, 'start' | 'end'>) {
  if (employee.cycle !== 'mensual') return { start: period.start, end: period.end }
  const month = period.start.slice(0, 7)
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0))
  return { start: month + '-01', end: last.toISOString().slice(0, 10) }
}

export function vacationOverlap(start: string, end: string, window: { start: string; end: string }) {
  const first = start > window.start ? start : window.start,
    last = end < window.end ? end : window.end
  if (!start || !end || first > last) return 0
  return Math.round((Date.parse(last + 'T12:00:00Z') - Date.parse(first + 'T12:00:00Z')) / 86400000) + 1
}

export function vacationDates(start: string, end: string): string[] {
  const first = Date.parse(start + 'T12:00Z'), last = Date.parse(end + 'T12:00Z')
  const length = Math.round((last - first) / 86400000) + 1
  if (!Number.isInteger(length) || length < 1 || length > 31) return []
  return Array.from({ length }, (_, i) => new Date(first + i * 86400000).toISOString().slice(0, 10))
}

// Group only consecutive dates so that a payslip never reports workdays as rest days.
export function vacationDatesLabel(leave: VacationLeave) {
  if (!leave.dates) return leave.start + ' – ' + leave.end
  const parts: string[] = []
  let start = leave.dates[0], previous = start
  for (const date of leave.dates.slice(1)) {
    if (Date.parse(date) - Date.parse(previous) !== 86400000) {
      parts.push(start === previous ? start : start + ' – ' + previous)
      start = date
    }
    previous = date
  }
  parts.push(start === previous ? start : start + ' – ' + previous)
  return parts.join(', ')
}

export function eligibleTransport(
  employee: Pick<Employee, 'salary' | 'transport'>,
  period: Pick<Period, 'start'>
) {
  // Decreto 1470/2025 (2026). Other years use the allowance configured in Personal.
  return employee.transport > 0 && (period.start.slice(0, 4) !== '2026' || employee.salary <= 2 * 1750905)
}

export function vacationIssue(h: Hours, employee: Employee | undefined, period: Period): string | null {
  const v = h.vacationLeave
  if (!v) return null
  if (
    !employee ||
    employee.salary <= 0 ||
    !employee.active ||
    employee.deleted ||
    period.excludedEmployees.includes(h.employeeId)
  )
    return 'Selecciona un empleado asalariado incluido en este corte.'
  if (employee.cycle === 'mensual' && employee.monthlyHalf !== (Number(period.start.slice(-2)) <= 15 ? 1 : 2))
    return 'Registra las vacaciones en el corte de pago mensual de esta persona.'
  const window = vacationWindow(employee, period)
  const span = vacationOverlap(v.start, v.end, window)
  if (!span || v.start < window.start || v.end > window.end)
    return 'Las fechas de vacaciones deben coincidir con este corte de pago.'
  if (
    !Number.isInteger(v.paidDays) ||
    v.paidDays < 1 ||
    h.days < 0 ||
    h.days + v.paidDays > cycleDays(employee)
  )
    return 'Los días ordinarios y de vacaciones deben caber en el corte.'
  // February can have fewer calendar dates than the 15/30 payroll units of a full cut.
  const adjustment =
    window.end.endsWith('-28') || window.end.endsWith('-29')
      ? v.end >= window.end && window.end.slice(5, 7) === '02'
        ? 30 - Number(window.end.slice(-2))
        : 0
      : 0
  if (v.dates) {
    const dates = new Set(v.dates)
    const ordered = vacationDates(v.start, v.end).filter(date => dates.has(date))
    if (!ordered.length || ordered[0] !== v.start || ordered.at(-1) !== v.end ||
        ordered.length !== v.dates.length || ordered.some((date, i) => date !== v.dates![i]))
      return 'Selecciona fechas de vacaciones distintas dentro del corte.'
  }
  const selected = v.dates?.length ?? span
  if (v.dates && v.paidDays < Math.min(selected, cycleDays(employee)))
    return 'Los días pagados deben cubrir todas las fechas de descanso seleccionadas.'
  if (v.paidDays > selected + adjustment)
    return 'Los días de vacaciones pagados superan el tramo registrado en este corte.'
  if (
    !Number.isInteger(v.businessDays) ||
    v.businessDays < 0 ||
    v.businessDays > selected ||
    v.businessDays > v.paidDays
  )
    return 'Revisa los días hábiles según la jornada y los festivos del tramo.'
  if (
    !Number.isInteger(v.transportDays) ||
    v.transportDays < 0 ||
    v.transportDays > h.days ||
    (!eligibleTransport(employee, period) && v.transportDays > 0)
  )
    return 'El auxilio solo aplica a días con derecho a transporte fuera de las vacaciones.'
  if (!(v.monthlyBase > 0)) return 'Indica la base mensual de vacaciones.'
  if ((employee.health || employee.pension) && !(v.previousIbc > 0))
    return 'Indica el último IBC mensual reportado antes del disfrute.'
  if (h.vacations !== vacationPay(v)) return 'Actualiza las vacaciones por días antes de guardar el valor.'
  return null
}

export function vacationItem(h: Hours): Item {
  const v = h.vacationLeave
  if (!v)
    return { concept: 'Vacaciones', quantity: 1, rate: h.vacations, amount: h.vacations, kind: 'ingreso' }
  return {
    concept: 'Vacaciones disfrutadas',
    quantity: v.paidDays,
    rate: cents(v.monthlyBase / 30),
    amount: vacationPay(v),
    kind: 'ingreso',
    reference: vacationDatesLabel(v) + ' · ' + v.businessDays + ' hábiles en este corte'
  }
}

export function payrollContributionBase(earnings: number, fraction: number, leave?: VacationLeave | null) {
  if (!leave) return cents(earnings * fraction)
  return cents((earnings - vacationPay(leave)) * fraction + (leave.previousIbc * leave.paidDays) / 30)
}

// A payroll slip needs the employment conditions at closure. The live ledger remains on the ficha.
export function payrollSlipEmployees(employees: Employee[]): Employee[] {
  return structuredClone(employees.map(({ benefits, ...conditions }) => conditions))
}
