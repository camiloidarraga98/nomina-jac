import { workingDays } from './payroll-workdays'
import {
  benefitDays,
  benefitLine,
  benefitNames,
  benefitsIssue,
  benefitWindow,
  bogotaDay,
  leaveLedger,
  validDay,
  vacationBalance,
  type BenefitKind
} from './payroll-benefits'
import { calculate, periodLabel, type Employee, type PayrollState, type Period, type Hours } from './payroll'
import {
  cycleDays,
  eligibleTransport,
  salaryRowFor,
  vacationContributionBasis,
  type VacationContributionBasis,
  vacationIssue,
  vacationPay,
  vacationWindow,
  vacationOverlap,
  vacationDates,
  vacationDatesLabel
} from './payroll-vacation'

export const benefitsPath = '/nomina/prestaciones'
export const vacationPath = '/nomina/vacaciones'
const esc = (v: unknown) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (k) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[k]!
  )
const cash = (n: number) =>
  new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 2 }).format(n)
const day = (s: string) =>
  validDay(s)
    ? new Intl.DateTimeFormat('es-CO', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC'
      }).format(new Date(s + 'T12:00Z'))
    : '—'
const option = (id: string, label: string, selected: string) =>
  `<option value="${esc(id)}"${selected === id ? ' selected' : ''}>${esc(label)}</option>`
const hidden = (key: string, value: unknown) =>
  `<input type="hidden" name="${esc(key)}" value="${esc(value)}">`
const field = (label: string, input: string) => `<label>${esc(label)}${input}</label>`
const num = (name: string, value: number | string, max: number, step = '1', min = 0) =>
  `<input name="${esc(name)}" type="number" min="${min}" max="${max}" step="${step}" value="${esc(value)}" required>`
const dateInput = (name: string, value: string, min?: string, max?: string) =>
  `<input name="${name}" type="date" value="${esc(value)}"${min ? ' min="' + esc(min) + '"' : ''}${max ? ' max="' + esc(max) + '"' : ''} required>`
const select = (name: string, items: string) => `<select name="${name}">${items}</select>`
const metric = (label: string, value: string) =>
  `<div><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`
const urlFor = (employee = '', period = '', year = '') => {
  const q = new URLSearchParams()
  if (employee) q.set('empleado', employee)
  if (period) q.set('periodo', period)
  if (year) q.set('anio', year)
  return benefitsPath + (q.size ? '?' + q : '')
}
const headers = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Robots-Tag': 'noindex, nofollow',
  'Content-Security-Policy':
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'self'; base-uri 'none'"
}
const css = `*{box-sizing:border-box}body{margin:0;background:#f4f7fa;color:#18384a;font:15px/1.48 system-ui,sans-serif}nav{background:#113447;color:white;padding:14px max(20px,calc((100vw - 1180px)/2));display:flex;align-items:center;gap:22px;flex-wrap:wrap}nav a{color:white}nav b{font-size:22px}main{max-width:1220px;padding:27px 20px 60px;margin:auto}h1,h2,h3,p{margin:0 0 12px}h1{font-size:clamp(25px,4vw,35px);letter-spacing:-.035em}h2{font-size:21px}h3,summary{font-size:16px}a{color:#00699d;text-underline-offset:3px}section,.card{background:white;border:1px solid #d6e2e9;border-radius:12px;padding:20px;margin:14px 0}article{padding:12px 0}.metrics,.fields,.row,.tabs{display:flex;gap:14px;flex-wrap:wrap;align-items:end}.metrics{background:#eff6f9;padding:14px;border-radius:8px}.metrics div{flex:1;min-width:140px}.metrics span,small{display:block;color:#536b78}.metrics strong{font-size:20px}.fields>label,.picker label{flex:1;min-width:min(180px,100%)}label{display:block;font-weight:550}input,select,button{font:inherit}input,select{display:block;width:100%;margin-top:4px;border:1px solid #9eb5c3;border-radius:6px;padding:9px;color:inherit;background:white}input[type=checkbox]{width:auto;display:inline;margin-right:8px}button,.action{display:inline-block;cursor:pointer;background:#066e9e;color:white;border:0;padding:10px 16px;border-radius:7px;font-weight:600;text-decoration:none}button.secondary{background:#e8f1f6;color:#164c68}form>button,form>.check{margin-top:12px}details{margin:14px 0}summary{cursor:pointer;color:#125c7d;font-weight:600}details[open]>summary{margin-bottom:12px}.table-wrap{overflow:auto}table{width:100%;border-collapse:collapse}td,th{padding:10px;text-align:left;border-bottom:1px solid #e0e9ed}th{color:#4c6473;font-size:13px}td.num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}.ok,.error,.hint{padding:11px 14px;border-radius:7px}.ok{background:#e0f5ea;color:#126345}.error{background:#ffece5;color:#88341d}.hint{background:#f2f6f8}.tabs{margin:14px 0}h2:target,section:target{scroll-margin:12px} @media(max-width:620px){main{padding:16px 10px}section,.card{padding:14px}.fields>label{min-width:130px}td,th{padding:8px}.metrics div{min-width:110px}.picker,.picker label{width:100%}}`
const vacationStyle = `main{max-width:850px;padding:18px}body{background:white}fieldset{border:0;border-top:1px solid #d6e2e9;margin:18px 0;padding:14px 0 0}legend{padding:0 8px 0 0;font-weight:650}.modes,.days{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 15px}.modes label{border:1px solid #bfd1dd;border-radius:8px;padding:8px 12px}.modes label:has(:checked){background:#e9f4fa;border-color:#0576a6}.modes input{display:inline;width:auto;margin:0 6px 0 0}.days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr))}.cal-day{position:relative;text-align:center;cursor:pointer}.cal-day input{position:absolute;width:1px;height:1px;opacity:0}.cal-day span{display:block;border:1px solid #bbcdd6;border-radius:7px;padding:4px}.cal-day input:checked+span{color:#fff;background:#09688e;border-color:#09688e}.cal-day input:checked+span small{color:white}.cal-day input:focus-visible+span{outline:3px solid #0c537b;outline-offset:2px}.count{color:#27536b}input[readonly]{background:#f1f5f7}main>form>p{margin-top:8px}.fields{align-items:start}.fields+ p{margin-top:14px}`
function page(content: string, status = 200, quick = false) {
  if (quick) return new Response(
    `<!doctype html><html lang="es-CO"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Liquidar con vacaciones · JAC</title><style>${css}${vacationStyle}</style><script defer src="/assets/jac-vacaciones-corte-v1.js"></script></head><body><main>${content}</main></body></html>`,
    {status, headers:{...headers,'Content-Security-Policy':headers['Content-Security-Policy'] + "; script-src 'self'"}}
  )
  return new Response(
    `<!doctype html><html lang="es-CO"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Prestaciones y vacaciones · JAC</title><style>${css}</style></head><body><nav><b>JAC</b><a href="/personal">Personal</a><a href="/quincena/horas">Horas y salarios</a><a href="/quincena/liquidacion">Liquidación</a></nav><main><h1>Prestaciones y vacaciones</h1>${content}</main></body></html>`,
    { status, headers }
  )
}
type Screen = {
  state: PayrollState
  employee: Employee
  period?: Period
  version: number
  today: string
  year: string
  quick?: boolean
}
function screenUrl(s: Screen) {
  const url = urlFor(s.employee.id, s.period?.id, s.year)
  return s.quick ? url.replace(benefitsPath, vacationPath) : url
}
function post(s: Screen, action: string, body: string) {
  return `<form method="post" action="${esc(screenUrl(s))}">${hidden('action', action)}${hidden('version', s.version)}${body}</form>`
}
function contract(s: Screen) {
  const e = s.employee,
    p = e.benefits,
    b = vacationBalance(s.state, e, s.today)
  const years = p && b ? b.earned / 15 : 0
  const form = post(
    s,
    'contract',
    `<div class="fields">${field('Inicio del contrato', dateInput('start', p?.start || '', '1900-01-01', s.today))}${field('Fecha del saldo inicial', dateInput('openingDate', p?.openingDate || '', '1900-01-01', s.today))}${field('Días hábiles ya disfrutados al abrir la ficha', num('openingUsed', p?.openingUsed ?? '', 3000))}${field('Fin del contrato (opcional)', `<input name="endContract" type="date" value="${esc(p?.end)}">`)}${field('Jornada para contar vacaciones', select('workweek', option('custom', 'Confirmar días hábiles manualmente', p?.workweek || 'custom') + option('monFri', 'Lunes a viernes', p?.workweek || 'custom') + option('monSat', 'Lunes a sábado', p?.workweek || 'custom')))}${field('Régimen salarial', select('regime', option('ordinary', 'Salario ordinario', p?.regime || 'ordinary') + option('integral', 'Salario integral', p?.regime || 'ordinary')))}</div><small>Elige una apertura anterior o igual al primer descanso que registrarás en JAC. Registra los días ya disfrutados antes de esa apertura. Escribe 0 si todo el derecho causado seguía disponible. Los cortes de JAC se descuentan por separado.</small><button>Guardar ficha laboral</button>`
  )
  const summary =
    b && p
      ? `<small>Contrato desde el ${day(p.start)} · ${years} ${years === 1 ? 'año cumplido' : 'años cumplidos'}</small><div class="metrics">${metric('Días hábiles disponibles', String(b.available))}${metric('Días causados', String(b.earned))}${metric('Días utilizados', String(b.used))}${metric(p.end && p.end < b.next ? 'Fin del contrato' : 'Próximos 15 días', day(p.end && p.end < b.next ? p.end : b.next))}</div>${b.reserved ? `<p>${b.reserved} días programados para una fecha posterior.</p>` : ''}`
      : ''
  const records = leaveLedger(s.state, e)
  return `<section id="ficha"><h2>${esc(e.name)}</h2>${summary}${p && !e.active && !p.end ? '<p class="hint">El empleado figura inactivo. Si el contrato terminó, registra la fecha de terminación para detener la causación.</p>' : ''}${p ? `<details><summary>Editar contrato y saldo inicial</summary>${form}</details>` : form}
 ${records.length ? `<details><summary>Historial de vacaciones (${records.length})</summary><div class="table-wrap"><table><thead><tr><th>Disfrute</th><th>Corte</th><th>Días hábiles</th><th>Días de pago</th></tr></thead><tbody>${records.map((r) => `<tr><td>${r.leave.dates ? esc(vacationDatesLabel(r.leave)) : day(r.leave.start) + ' – ' + day(r.leave.end)}</td><td>${esc(periodLabel(s.state.periods.find((x) => x.id === r.period)!))} · ${r.closed ? 'Cerrado' : 'Abierto'}</td><td>${r.leave.businessDays}</td><td>${r.leave.paidDays}</td></tr>`).join('')}</tbody></table></div></details>` : ''}</section>`
}
function periodPicker(s: Screen) {
  const options = s.state.periods
    .slice()
    .sort((a, b) => b.start.localeCompare(a.start))
    .map((p) =>
      option(
        p.id,
        periodLabel(p) + ' · ' + (p.status === 'cerrada' ? 'Cerrada' : 'Abierta'),
        s.period?.id || ''
      )
    )
    .join('')
  return `<form class="row" method="get" action="${benefitsPath}#vacaciones">${hidden('empleado', s.employee.id)}${hidden('anio', s.year)}${field('Quincena', select('periodo', options))}<button class="secondary">Ver corte</button></form>`
}
function formVal(f: FormData | undefined, key: string, otherwise: string | number) {
  return f?.get(key)?.toString() ?? otherwise
}
function leaveForm(s: Screen, form?: FormData) {
  const { employee, period } = s
  if (!period)
    return '<section id="vacaciones"><h2>Vacaciones de la quincena</h2><p>Crea un corte en Nómina para registrar el disfrute.</p></section>'
  const historical = period.calculationBase?.employees.find((e) => e.id === employee.id) ?? employee
  const h = period.hours.find((h) => h.employeeId === employee.id),
    old = h?.vacationLeave,
    range = vacationWindow(historical, period)
  const picker = periodPicker(s),
    intro = `<section id="vacaciones"><h2>Vacaciones de la quincena</h2>${picker}`
  if (
    !employee.benefits ||
    period.status === 'cerrada' ||
    !historical.active ||
    historical.deleted ||
    period.excludedEmployees.includes(employee.id) ||
    (historical.cycle === 'mensual' &&
      historical.monthlyHalf !== (Number(period.start.slice(-2)) <= 15 ? 1 : 2))
  )
    return (
      intro +
      `<p class="hint">${!employee.benefits ? 'Guarda primero la ficha laboral.' : period.status === 'cerrada' ? 'Este corte ya está cerrado.' : 'El empleado no se liquida en este corte.'}</p></section>`
    )
  if (old?.dates) return intro + `<p>${h!.days} días ordinarios · ${old.paidDays} de vacaciones. ${esc(vacationDatesLabel(old))}</p><a class="action" href="${esc(screenUrl({...s,quick:true}))}">Editar la distribución de la quincena</a></section>`
  const f = (k: string, v: string | number) => formVal(form, k, v),
    eligible = eligibleTransport(historical, period)
  const body = `<p>En este corte se pagan hasta ${cycleDays(historical)} días. Confirma los días hábiles de descanso según la jornada y los festivos del empleado.</p><div class="fields">
 ${field('Desde (tramo de este corte)', dateInput('start', String(f('start', old && old.start > range.start ? old.start : range.start)), range.start, range.end))}
 ${field('Hasta', dateInput('end', String(f('end', old && old.end < range.end ? old.end : range.end)), range.start, range.end))}
 ${field('Días remunerados (vacío = según fechas)', `<input name="paidDays" type="number" min="1" max="${cycleDays(historical)}" value="${esc(f('paidDays', old?.paidDays ?? ''))}">`)}
 ${employee.benefits.workweek && employee.benefits.workweek !== 'custom' ? '<small>Los días hábiles se calculan con la jornada del contrato y los festivos nacionales.</small>' : field('Días hábiles a descontar', num('businessDays', f('businessDays', old?.businessDays ?? ''), 31))}
 ${field('Días ordinarios (vacío = resto del corte)', `<input name="ordinary" type="number" min="0" max="${cycleDays(historical)}" value="${esc(f('ordinary', old ? (h?.days ?? '') : ''))}">`)}
 ${field('Días con derecho a transporte (vacío = ordinarios)', `<input name="transportDays" type="number" min="0" max="${eligible ? cycleDays(historical) : 0}" value="${esc(f('transportDays', old?.transportDays ?? (eligible ? '' : 0)))}">`)}
 ${field('Tipo de salario', select('basis', option('fixed', 'Fijo', String(f('basis', old?.basis ?? 'fixed'))) + option('variable', 'Variable', String(f('basis', old?.basis ?? 'fixed')))))}
 ${field('Base mensual al iniciar el disfrute (COP)', num('monthlyBase', f('monthlyBase', old?.monthlyBase ?? historical.salary), 1e12, '0.01', 0.01))}
 </div><small>Para salario variable ingresa el promedio ordinario del año anterior al inicio. Excluye horas extras y remuneración por trabajo en descansos obligatorios.</small>
 ${!old && h?.vacations ? `<label class="check"><input type="checkbox" name="replaceManual" value="yes" required${form?.get('replaceManual') === 'yes' ? ' checked' : ''}>Sustituir el valor manual anterior de ${cash(h.vacations)} por este desglose.</label>` : ''}<button>Previsualizar quincena</button>`
  return (
    intro +
    post(s, 'preview', body) +
    (old
      ? post(
          s,
          'remove',
          '<label class="check"><input type="checkbox" name="confirm" value="yes" required>Retirar estos días y devolverlos al saldo.</label><button class="secondary">Retirar disfrute de este corte</button>'
        )
      : '') +
    '</section>'
  )
}
function vacationScreen(s: Screen, form?: FormData) {
  const { employee, period } = s
  if (!period) return '<p>Selecciona un corte de nómina.</p>'
  const e = period.calculationBase?.employees.find(p => p.id === employee.id) ?? employee
  const range = vacationWindow(e, period), dates = vacationDates(range.start, range.end)
  const hours = period.hours.find(h => h.employeeId === e.id), old = hours?.vacationLeave
  const cycle = cycleDays(e), registered = hours ? hours.days + (old?.paidDays ?? 0) : cycle
  const selected = new Set(form ? form.getAll('rest').map(String) : old?.dates ?? (old ? vacationDates(old.start, old.end) : []))
  const full = form ? form.get('mode') === 'full' : old?.paidDays === cycle && selected.size === dates.length
  const units = full || form?.get('budget') === 'cycle' ? cycle : Math.min(cycle, registered)
  const paid = formVal(form,'paidDays',old?.paidDays ?? 0)
  const get = (key: string, def: string | number) => formVal(form,key,def)
  const formSchedule = String(get('workweek', employee.benefits?.workweek ?? 'custom'))
  const counts = dates.map(date => {
    const dateObject = new Date(date + 'T12:00Z')
    const label = new Intl.DateTimeFormat('es-CO',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'}).format(dateObject)
    const weekday = new Intl.DateTimeFormat('es-CO',{weekday:'short',timeZone:'UTC'}).format(dateObject)
    return `<label class="cal-day"><input type="checkbox" name="rest" value="${date}" aria-label="${esc(label)}" data-mon-fri="${workingDays(date,date,'monFri')}" data-mon-sat="${workingDays(date,date,'monSat')}"${selected.has(date) ? ' checked' : ''}><span><small>${esc(weekday)}</small>${Number(date.slice(-2))}</span></label>`
  }).join('')
  const contractFields = employee.benefits ? '' : `<fieldset><legend>Datos del contrato</legend><p>Completa estos datos una vez para abrir el saldo de vacaciones.</p><div class="fields">
    ${field('Inicio del contrato',dateInput('contractStart',String(get('contractStart','')),'1900-01-01',s.today))}
    ${field('Fecha del saldo inicial',dateInput('openingDate',String(get('openingDate',range.start < s.today ? range.start : s.today)),'1900-01-01',s.today))}
    ${field('Días hábiles ya utilizados antes de esa fecha',num('openingUsed',get('openingUsed',''),3000))}
    ${field('Jornada habitual',select('workweek',option('custom','Confirmar días hábiles manualmente',formSchedule)+option('monFri','Lunes a viernes',formSchedule)+option('monSat','Lunes a sábado',formSchedule)))}
    ${field('Régimen salarial',select('regime',option('ordinary','Salario ordinario',String(get('regime','ordinary')))+option('integral','Salario integral',String(get('regime','ordinary')))))}</div></fieldset>`
  const hasTransport = eligibleTransport(e,period)
  const restOptions = Array.from({length:cycle+1},(_,i)=>option(String(i),String(i),String(paid))).join('')
  const ordinary = get('ordinary', Math.min(cycle, hours?.days ?? cycle))
  const formBody = `<p><strong>${esc(e.name)}</strong> · ${esc(periodLabel(period))}</p>${contractFields}
    <fieldset data-days data-cycle="${cycle}" data-registered="${Math.min(cycle,registered)}" data-schedule="${esc(formSchedule)}" data-transport="${hasTransport}"><legend>Distribución del corte</legend>
    <div class="modes"><label><input type="radio" name="mode" value="partial"${full ? '' : ' checked'}>Descanso parcial</label>
    <label><input type="radio" name="mode" value="full"${full ? ' checked' : ''}>Todo el corte (${cycle} días)</label></div>
    ${registered < cycle ? field('Días a distribuir',select('budget',option('registered','Conservar los '+registered+' días ya liquidados',units===cycle?'cycle':'registered')+option('cycle','Distribuir los '+cycle+' días del corte',units===cycle?'cycle':'registered'))) : ''}
    ${registered > cycle ? `<p>La novedad anterior tiene ${registered} días. Revisa el ajuste al corte de ${cycle} días antes de guardar.</p>` : ''}
    <div class="fields">${field('Días de vacaciones pagados',select('paidDays',restOptions))}${field('Días laborados',num('ordinary',ordinary,units,'any'))}</div>
    <p>Marca las fechas de descanso. Las demás fechas quedan como ordinarias en este reparto.</p><div class="days">${counts}</div>
    <p class="count" role="status" data-count></p></fieldset>
    <div class="fields">${field('Días hábiles a descontar del saldo',num('businessDays',get('businessDays',old?.businessDays ?? ''),31))}
    ${field('Días con auxilio de transporte',num('transportDays',get('transportDays',old?.transportDays ?? (hasTransport ? ordinary : 0)),hasTransport ? cycle : 0))}</div>
    <details${get('basis',old?.basis ?? 'fixed') === 'variable' ? ' open' : ''}><summary>Base salarial de las vacaciones</summary><div class="fields">
    ${field('Tipo de salario',select('basis',option('fixed','Fijo',String(get('basis',old?.basis ?? 'fixed')))+option('variable','Variable',String(get('basis',old?.basis ?? 'fixed')))))}
    ${field('Base mensual de vacaciones (COP)',num('monthlyBase',get('monthlyBase',old?.monthlyBase ?? e.salary),1e12,'0.01',0.01))}</div><small>Para salario variable ingresa el promedio ordinario del año anterior al disfrute.</small></details>
    ${!old && hours?.vacations ? `<label><input type="checkbox" name="replaceManual" value="yes" required${form?.get('replaceManual') === 'yes' ? ' checked' : ''}>Sustituir el valor manual anterior de ${cash(hours.vacations)}.</label>` : ''}
    <button>Previsualizar quincena</button>`
  return post(s,'preview',formBody) + (old ? `<details><summary>Retirar vacaciones de este corte</summary>${post(s,'remove','<label><input type="checkbox" name="confirm" value="yes" required>Devolver estos días al saldo y restablecer los días ordinarios.</label><button class="secondary">Retirar vacaciones</button>')}</details>` : '')
}
function accruals(s: Screen) {
  const { employee: e, year: y, today } = s,
    p = e.benefits
  if (!p) return ''
  if (p.regime === 'integral')
    return '<section><h2>Prestaciones</h2><p>El salario integral incorpora prima, cesantías e intereses. La ficha lleva el disfrute de vacaciones.</p></section>'
  const keys = [y + '-S1', y + '-S2', y].filter((k) => {
    const w = benefitWindow(k)
    return w.start <= today && w.end >= p.start && (!p.end || w.start <= p.end)
  })
  const entries = keys.flatMap((key) =>
    (key.includes('-') ? (['prima'] as const) : (['cesantias', 'intereses'] as const)).map((kind) =>
      benefitLine(e, kind, key, today, s.state)
    )
  )
  const years = Array.from({ length: Number(today.slice(0, 4)) - Number(p.start.slice(0, 4)) + 1 }, (_, i) =>
    String(Number(today.slice(0, 4)) - i)
  )
  const yearPicker = `<form class="row" method="get" action="${benefitsPath}#prestaciones">${hidden('empleado', e.id)}${s.period ? hidden('periodo', s.period.id) : ''}${field('Año de causación', select('anio', years.map((v) => option(v, v, y)).join('')))}<button class="secondary">Ver año</button></form>`
  const periods = keys.map((k) => option(k, k, '')).join(''),
    payments = p.payments
      .filter((a) => a.period.slice(0, 4) === y)
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date))
  const rows = entries
    .map((row) => {
      const status =
        row.accrued === null
          ? 'Por conciliar'
          : !row.confirmed
            ? 'Estimación'
            : row.pending === 0
              ? 'Saldado'
              : row.pending! < 0
                ? 'Anticipo a favor'
                : row.due < today
                  ? 'Pendiente vencido'
                  : 'Saldo por pagar'
      return `<tr><td>${benefitNames[row.kind]}<small>${esc(row.key)}</small></td><td>${row.days}</td><td class="num">${row.accrued === null ? '—' : cash(row.accrued)}</td><td class="num">${cash(row.paid)}</td><td class="num">${row.pending === null ? '—' : cash(row.pending)}<small>${status}</small></td><td>${day(row.due)}</td></tr>`
    })
    .join('')
  const forms = keys
    .map((key) => {
      const w = benefitWindow(key),
        end = [w.end, today, p.end || today].sort()[0],
        base = p.bases.find((b) => b.period === key),
        regular = entries.find((line) => line.key === key)!.monthly
      return `<details><summary>Conciliar base de ${esc(key)}</summary>${post(s, 'base', hidden('key', key) + hidden('through', end) + '<div class="fields">' + field('Base mensual computable confirmada (COP)', num('monthly', base?.monthly ?? regular, 1e12, '0.01', 0.01)) + field('Días legalmente descontables', num('excluded', base?.excludedDays ?? 0, benefitDays(w.start > p.start ? w.start : p.start, end))) + '</div><small>Incluye el auxilio de transporte causado cuando corresponda. Para prima usa el promedio del semestre. Para cesantías, usa el último salario si estuvo fijo durante los tres últimos meses, o el promedio del último año o tiempo servido si fue menor. Los días de vacaciones remuneradas cuentan como servicio.</small><label class="check"><input type="checkbox" name="confirm" value="yes" required>Revisé la base, los días y el historial de pagos hasta ' + day(end) + '.</label><button>Confirmar base</button>')}</details>`
    })
    .join('')
  const payInput = post(
    s,
    'payment',
    hidden('id', crypto.randomUUID()) +
      `<div class="fields">${field('Concepto y período', select('kindKey', entries.map((r) => option(r.kind + '|' + r.key, benefitNames[r.kind] + ' · ' + r.key, '')).join('')))}${field('Fecha efectiva', dateInput('date', today, p.start, today))}${field('Valor pagado o consignado (COP)', num('amount', '', 1e12, '0.01', 0.01))}${field('Referencia del comprobante', '<input name="reference" maxlength="180" required>')}</div><button>Registrar pago o consignación</button>`
  )
  return `<section id="prestaciones"><h2>Prestaciones por pagar</h2>${yearPicker}<p><small>Régimen anual de cesantías e intereses · COP al ${day(today)}. La estimación usa el salario registrado y el auxilio ajustado por los cortes con vacaciones ya transcurridos. Concilia la base del período y registra los pagos anteriores para establecer el saldo.</small></p><div class="table-wrap"><table><thead><tr><th>Concepto</th><th>Días</th><th>Causado</th><th>Pagado o consignado</th><th>Saldo</th><th>Vencimiento ordinario</th></tr></thead><tbody>${rows}</tbody></table></div>${forms}
 ${periods ? `<details><summary>Registrar pago o consignación</summary>${payInput}</details>` : ''}
 <h3>Pagos registrados</h3>${payments.length ? `<div class="table-wrap"><table><tbody>${payments.map((a) => `<tr><td>${day(a.date)}</td><td>${benefitNames[a.kind]} · ${esc(a.period)}</td><td>${esc(a.reference)}</td><td class="num">${cash(a.amount)}</td></tr>`).join('')}</tbody></table></div>` : '<small>Sin pagos registrados para el año seleccionado.</small>'}</section>`
}
function fieldNum(f: FormData, k: string, min: number, max: number, integer = false) {
  const raw = String(f.get(k) ?? '').trim(),
    v = Number(raw)
  if (
    !raw ||
    !Number.isFinite(v) ||
    v < min ||
    v > max ||
    (integer && !Number.isInteger(v)) ||
    (!integer && Math.abs(v * 100 - Math.round(v * 100)) > 0.0001)
  )
    throw Error(
      'Revisa el valor de ' +
        ({
          openingUsed: 'días disfrutados',
          paidDays: 'días de vacaciones',
          businessDays: 'días hábiles',
          monthlyBase: 'base mensual',
          ordinary: 'días ordinarios',
          transportDays: 'días con transporte'
        }[k] ?? k) +
        '.'
    )
  return v
}
function readDate(f: FormData, k: string) {
  const v = String(f.get(k) || '')
  if (!validDay(v)) throw Error('Indica una fecha válida.')
  return v
}
function prepare(s: Screen, f: FormData) {
  let contribution: VacationContributionBasis | undefined
  if (s.quick) {
    if (!['preview', 'saveLeave', 'remove'].includes(String(f.get('action')))) throw Error('Acción de quincena inválida.')
    if (!s.employee.benefits && f.get('action') !== 'remove') {
      const profile = new FormData()
      for (const key of ['workweek','regime','openingDate','openingUsed']) profile.set(key,String(f.get(key) ?? ''))
      profile.set('action','contract')
      profile.set('start',String(f.get('contractStart') ?? ''))
      prepare({...s,quick:false},profile)
    }
  }
  const action = f.get('action'),
    employee = s.employee,
    p = employee.benefits,
    period = s.period
  if (action === 'contract') {
    const regime = f.get('regime')
    if (regime !== 'ordinary' && regime !== 'integral') throw Error('Selecciona el régimen salarial.')
    const workweek = f.get('workweek') || 'custom'
    if (workweek !== 'custom' && workweek !== 'monFri' && workweek !== 'monSat')
      throw Error('Selecciona la jornada del contrato.')
    employee.benefits = {
      workweek,
      start: readDate(f, 'start'),
      ...(f.get('endContract') ? { end: readDate(f, 'endContract') } : {}),
      openingDate: readDate(f, 'openingDate'),
      openingUsed: fieldNum(f, 'openingUsed', 0, 3000, true),
      regime,
      bases: p?.bases ?? [],
      payments: p?.payments ?? []
    }
  } else {
    if (!p) throw Error('Guarda primero la ficha laboral.')
    if (action === 'base') {
      if (f.get('confirm') !== 'yes') throw Error('Confirma la revisión de la base.')
      const key = String(f.get('key')),
        w = benefitWindow(key),
        through = readDate(f, 'through')
      if (through !== [w.end, s.today, p.end || s.today].sort()[0])
        throw Error('Actualiza el corte de la base.')
      p.bases = [
        ...p.bases.filter((b) => b.period !== key),
        {
          period: key,
          through,
          monthly: fieldNum(f, 'monthly', 0.01, 1e12),
          excludedDays: fieldNum(f, 'excluded', 0, 360, true)
        }
      ]
    } else if (action === 'payment') {
      const [kind, key] = String(f.get('kindKey')).split('|'),
        id = String(f.get('id') || ''),
        reference = String(f.get('reference') || '').trim()
      if (!Object.hasOwn(benefitNames, kind) || !id || id.length > 80 || !reference || reference.length > 180)
        throw Error('Indica el concepto y la referencia del comprobante.')
      benefitWindow(key)
      const payment = {
        kind: kind as BenefitKind,
        period: key,
        id,
        date: readDate(f, 'date'),
        amount: fieldNum(f, 'amount', 0.01, 1e12),
        reference
      }
      if (
        p.payments.some(
          (a) =>
            a.id === id ||
            (a.kind === kind &&
              a.period === key &&
              a.reference === reference &&
              a.amount === payment.amount &&
              a.date === payment.date)
        )
      )
        throw Error('Este pago ya está registrado.')
      p.payments.push(payment)
    } else {
      if (action !== 'saveLeave' && action !== 'preview' && action !== 'remove')
        throw Error('Acción inválida.')
      if (!period || period.status === 'cerrada') throw Error('Selecciona una quincena abierta.')
      const e = period.calculationBase?.employees.find((a) => a.id === employee.id) ?? employee
      const h: Hours = period.hours.find((a) => a.employeeId === employee.id) ?? {
        employeeId: employee.id,
        counts: Array(7).fill(0),
        days: cycleDays(e),
        vacations: 0,
        note: ''
      }
      if (action === 'remove') {
        if (!h.vacationLeave || f.get('confirm') !== 'yes') throw Error('Confirma el retiro del disfrute.')
        h.days += h.vacationLeave.paidDays
        h.vacationLeave = null
        h.vacations = 0
      } else {
        if (!h.vacationLeave && h.vacations && f.get('replaceManual') !== 'yes')
          throw Error('Confirma la sustitución del valor manual anterior.')
        const range = vacationWindow(e,period), all = vacationDates(range.start,range.end)
        const full = s.quick && f.get('mode') === 'full'
        if (s.quick && !full && f.get('mode') !== 'partial') throw Error('Selecciona el tipo de descanso.')
        const dates = s.quick ? (full ? all : f.getAll('rest').map(String).sort()) : undefined
        if (dates && (!dates.length || new Set(dates).size !== dates.length || dates.some(d => !all.includes(d))))
          throw Error('Marca las fechas de vacaciones dentro de este corte.')
        if (!s.quick && h.vacationLeave?.dates) throw Error('Edita las fechas de descanso desde la liquidación de nómina.')
        const from = dates ? dates[0] : readDate(f, 'start'), until = dates ? dates[dates.length-1] : readDate(f, 'end')
        const wholeCut = from === range.start && until === range.end
        const paidDays = full ? cycleDays(e) : f.get('paidDays')
          ? fieldNum(f, 'paidDays', 1, cycleDays(e), true)
          : wholeCut
            ? cycleDays(e)
            : Math.min(cycleDays(e), vacationOverlap(from, until, range))
        const recordedDays = h.days + (h.vacationLeave?.paidDays ?? 0)
        const budget = s.quick ? (full || f.get('budget') === 'cycle' ? cycleDays(e) : Math.min(recordedDays, cycleDays(e))) : recordedDays
        const remaining = budget - paidDays
        const ordinary = full ? 0 : f.get('ordinary') ? fieldNum(f, 'ordinary', 0, cycleDays(e), !s.quick) : remaining
        if (s.quick && (remaining < 0 || ordinary !== remaining)) throw Error('Distribuye exactamente los días liquidables entre trabajo y vacaciones.')
        if (dates && !full) {
          const maxPaid = Math.min(cycleDays(e), dates.length)
          const febEnd = until === range.end && until.slice(5,7) === '02'
          if (paidDays < maxPaid || (paidDays !== maxPaid && !febEnd))
            throw Error('El número de días pagados debe corresponder a las fechas de descanso que marcaste.')
        }
        const basis = f.get('basis')
        if (basis !== 'fixed' && basis !== 'variable') throw Error('Selecciona el tipo de salario.')
        contribution = vacationContributionBasis(s.state.periods, period, e, from)
        h.vacationLeave = {
          start: from,
          end: until,
          ...(dates ? {dates} : {}),
          paidDays,
          businessDays:
            dates && p.workweek && p.workweek !== 'custom'
              ? dates.reduce((n, date) => n + workingDays(date,date,p.workweek!)!,0)
              : workingDays(from, until, p.workweek ?? 'custom') ?? fieldNum(f, 'businessDays', 0, 31, true),
          transportDays: full ? 0 : f.get('transportDays')
            ? fieldNum(f, 'transportDays', 0, 30, true)
            : eligibleTransport(e, period)
              ? ordinary
              : 0,
          basis,
          monthlyBase: fieldNum(f, 'monthlyBase', 0.01, 1e12),
          previousIbc: contribution.monthly
        }
        const window = vacationWindow(e, period)
        if (h.vacationLeave.start < window.start || h.vacationLeave.end > window.end)
          throw Error('Registra solo el tramo de este corte. Continúa el disfrute en el corte siguiente.')
        h.days = ordinary
        h.vacations = vacationPay(h.vacationLeave)
        const problem = vacationIssue(h, e, period)
        if (problem) throw Error(problem)
        if (!period.hours.includes(h)) period.hours.push(h)
      }
    }
  }
  const issue = benefitsIssue(s.state, s.today)
  if (issue) throw Error(issue)
  return contribution
}
function contributionDetail(basis?: VacationContributionBasis) {
  if (!basis || basis.source === 'exempt') return ''
  const source = {
    saved: 'Base mensual que se guardó para el disfrute',
    previousPayroll: 'Base mensual calculada con la nómina cerrada del mes anterior',
    salary: 'Base mensual calculada con el salario y el porcentaje de aportes del corte'
  }[basis.source]
  return `<details><summary>Detalle de aportes</summary><p>${source} · ${cash(basis.monthly)}</p></details>`
}
function preview(s: Screen, f: FormData, contribution?: VacationContributionBasis) {
  const row = salaryRowFor(calculate(s.state, s.period!).rows, s.employee.id)!
  const recorded = s.period!.hours.find(h => h.employeeId === s.employee.id)!
  const fields = Array.from(f.entries())
    .filter(([k]) => k !== 'action' && k !== 'version' && k !== 'previousIbc')
    .map(([k, v]) => hidden(k, v))
    .join('')
  return `<section><h2>Revisa la quincena de ${esc(s.employee.name)}</h2><p>${esc(periodLabel(s.period!))} · Borrador</p><p>${recorded.days} días laborados · ${recorded.vacationLeave!.paidDays} días de vacaciones pagados</p>${s.quick ? '<p>Descanso · ' + esc(vacationDatesLabel(recorded.vacationLeave!)) + '</p>' : ''}<p>${recorded.vacationLeave!.businessDays} días hábiles a descontar del saldo.</p>${s.quick && !recorded.vacationLeave!.transportDays ? '<p>Auxilio de transporte del corte · $0 (0 días)</p>' : ''}<div class="table-wrap"><table><thead><tr><th>Concepto</th><th>Cantidad</th><th>Valor</th></tr></thead><tbody>${row.items.map((item) => `<tr><td>${esc(item.concept)}</td><td>${item.quantity}</td><td class="num">${item.kind === 'deduccion' ? '−' : ''}${cash(item.amount)}</td></tr>`).join('')}</tbody></table></div><p><strong>Neto del corte · ${cash(row.net)}</strong></p>${contributionDetail(contribution)}${post(s, 'saveLeave', fields + '<button>Guardar vacaciones en la quincena</button>')}${s.quick ? post(s,'edit',fields+'<button class="secondary">Ajustar días</button>') : `<a href="${esc(screenUrl(s))}#vacaciones">Volver a la ficha</a>`}</section>`
}
export async function payrollBenefitsHttp(req: Request, dispatch: (request: Request) => Promise<Response>) {
  const url = new URL(req.url), quick = url.pathname === vacationPath
  const render = (body: string, status = 200) => page(body,status,quick)
  if (req.method !== 'GET' && req.method !== 'POST')
    return new Response(null, { status: 405, headers: { Allow: 'GET, POST' } })
  if (
    req.method === 'POST' &&
    (req.headers.get('origin') !== url.origin ||
      !(req.headers.get('content-type') || '').startsWith('application/x-www-form-urlencoded'))
  )
    return render('<p class="error">Origen o formulario inválido.</p>', 403)
  const api = (payload?: unknown) => {
    const h = new Headers({ host: url.host })
    for (const k of ['cookie']) {
      const v = req.headers.get(k)
      if (v) h.set(k, v)
    }
    if (payload) {
      h.set('origin', url.origin)
      h.set('content-type', 'application/json')
    }
    return dispatch(
      new Request(new URL('/api/payroll', url), {
        method: payload ? 'POST' : 'GET',
        headers: h,
        body: payload ? JSON.stringify(payload) : undefined
      })
    )
  }
  const response = await api()
  if (!response.ok)
    return render(
      `<p>${response.status === 401 ? 'Inicia sesión en JAC para abrir la ficha laboral.' : response.status === 403 ? 'Tu cuenta requiere acceso a Nómina.' : 'No se pudo cargar la nómina.'}</p><a href="/">Ir a JAC</a>`,
      response.status
    )
  const { data: state, version } = (await response.json()) as { data: PayrollState; version: number }
  const periods = state.periods.slice().sort((a,b) => b.start.localeCompare(a.start))
  const today = bogotaDay(), id = url.searchParams.get('periodo')
  const period = id ? periods.find(p => p.id === id) :
    periods.find(p => p.status === 'abierta' && p.start <= today && p.end >= today) ?? periods.find(p => p.status === 'abierta') ?? periods[0]
  if ((id || quick) && !period) return render('<p>Este corte no está disponible.</p>',404)
  if (quick && !id) return render('<p>Abre la liquidación desde la quincena que deseas editar.</p>',400)
  if (quick && period!.status === 'cerrada') return render('<p>Esta quincena está cerrada.</p>',409)
  const people = state.employees.filter(e => {
    if (!quick) return !e.deleted && (e.salary > 0 || e.benefits)
    const frozen = period!.calculationBase?.employees
    const person = frozen ? frozen.find(a => a.id === e.id) : e
    return person && person.active && !person.deleted && person.salary > 0 && !period!.excludedEmployees.includes(e.id) &&
      (person.cycle !== 'mensual' || person.monthlyHalf === (Number(period!.start.slice(-2)) <= 15 ? 1 : 2))
  }).sort((a,b) => a.name.localeCompare(b.name,'es'))
  if (!people.length) return render('<p>No hay dependientes con salario para esta selección.</p>')
  const requested = url.searchParams.get('empleado'), name = url.searchParams.get('nombre')
  const matches = name ? people.filter(e => e.name === name) : []
  if (!requested && (quick || name) && matches.length !== 1) {
    if (req.method !== 'GET') return render('<p>Selecciona un empleado para editar el corte.</p>',400)
    return render(`<form class="picker" method="get" action="${quick ? vacationPath : benefitsPath}">${period ? hidden('periodo',period.id) : ''}
      ${quick ? '<p>'+esc(periodLabel(period!))+'</p>' : ''}${field('Dependiente',select('empleado', '<option value="">Selecciona un empleado</option>'+people.map(e=>option(e.id,e.name + (people.some(a=>a.id!==e.id&&a.name===e.name) ? ' · '+(e.document||e.id) : ''),'')).join('')))}<button>${quick ? 'Distribuir días' : 'Abrir ficha'}</button></form>`)
  }
  const employee = requested ? people.find(e=>e.id===requested) : matches[0] ?? people[0]
  if (!employee) return render('<p>Este dependiente no está disponible en el corte.</p>',404)
  const requestedYear = url.searchParams.get('anio') || '',
    year =
      /^\d{4}$/.test(requestedYear) &&
      requestedYear >= (employee.benefits?.start || today).slice(0, 4) &&
      requestedYear <= today.slice(0, 4)
        ? requestedYear
        : today.slice(0, 4)
  const s: Screen = { state, employee, period, version, today, year, quick }
  if (req.method === 'POST') {
    if (Number(req.headers.get('content-length') || 0) > 16384)
      return render('<p>Formulario demasiado grande.</p>', 413)
    const raw = await req.text()
    if (raw.length > 16384) return render('<p>Formulario demasiado grande.</p>', 413)
    const f = new FormData()
    for (const [k, v] of new URLSearchParams(raw)) f.append(k, v)
    const back = `<a href="${esc(screenUrl(s))}">Volver a los datos del corte</a>`
    if (!f.has('version') || String(version) !== f.get('version'))
      return render(
        '<p>La ficha o la nómina cambió en otro dispositivo. Revisa los datos antes de guardar.</p>' + back,
        409
      )
    if (quick && f.get('action') === 'edit') return render(vacationScreen(s,f))
    const draft: Screen = {...s, state: structuredClone(state)}
    draft.employee = draft.state.employees.find(e => e.id === employee.id)!
    draft.period = draft.state.periods.find(p => p.id === period?.id)
    try {
      const contribution = prepare(draft, f)
      if (f.get('action') === 'preview') return render(preview(draft, f, contribution))
    } catch (e) {
      return render('<p class="error" role="alert">' + esc((e as Error).message) + '</p>' + (quick ? vacationScreen(s,f) : back), 400)
    }
    const saved = await api({ action: 'save', data: draft.state, version })
    if (!saved.ok) {
      const error = (await saved.json().catch(() => ({}))) as { error?: string }
      return render(
        '<p class="error">' + esc(error.error || 'No se pudo guardar la ficha.') + '</p>' + back,
        saved.status
      )
    }
    if (quick) return render('<p class="ok" role="status" data-vacation-saved>Distribución guardada en la quincena de ' + esc(employee.name) + '.</p>')
    return new Response(null, {
      status: 303,
      headers: {
        Location: urlFor(employee.id, period?.id, year) + '&guardado=1',
        'Cache-Control': 'no-store'
      }
    })
  }
  if (quick) return render(vacationScreen(s))
  const picker = `<form class="row picker" action="${benefitsPath}">${period ? hidden('periodo', period.id) : ''}${field('Dependiente', select('empleado', people.map((e) => option(e.id, e.name + (e.active ? '' : ' · Inactivo'), employee.id)).join('')))}<button class="secondary">Abrir ficha</button></form>`
  return render(
    picker +
      (url.searchParams.get('guardado') === '1'
        ? '<p role="status" class="ok">Cambios guardados en Nómina.</p>'
        : '') +
      contract(s) +
      leaveForm(s) +
      accruals(s)
  )
}
