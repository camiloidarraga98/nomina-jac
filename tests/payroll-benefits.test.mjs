import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'
const built = await build({
  stdin: {
    contents:
      "export {vacationContributionBasis} from './lib/payroll-vacation';export * from './lib/payroll-workdays';export * from './lib/payroll-benefits';export * from './lib/payroll-benefits-page';export * from './lib/payroll-schema';export * from './lib/payroll-policy';export * from './lib/payroll';export * from './lib/payroll-seed';",
    resolveDir: process.cwd()
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false
})
const {
  vacationContributionBasis,
  workingDays,
  benefitDays,
  benefitLine,
  bogotaDay,
  vacationBalance,
  benefitsIssue,
  payrollBenefitsHttp,
  calculate,
  newPeriod,
  closeIssues,
  validateSave,
  stateSchema,
  initialPayroll
} = await import(
  'data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].contents).toString('base64')
)
function fixture() {
  const s = initialPayroll(),
    e = {
      ...s.employees.find((e) => e.salary > 0),
      id: 'persona-demo',
      name: 'Dependiente de prueba',
      salary: 1750905,
      transport: 249095,
      active: true,
      cycle: 'quincenal',
      health: true,
      pension: true,
      contributionBase: 1,
      nonSalary: 0,
      fixedService: 0,
      incomeTax: 0,
      solidarity: 0
    }
  e.benefits = {
    start: '2024-02-29',
    openingDate: '2025-02-28',
    openingUsed: 0,
    regime: 'ordinary',
    bases: [],
    payments: []
  }
  const p = newPeriod('2025-03-01', '2025-03-15')
  s.periods = [p]
  s.employees = [e]
  return { s, e, p }
}
function leave(id, options = {}) {
  const v = {
    start: '2025-03-01',
    end: '2025-03-08',
    paidDays: 8,
    businessDays: 7,
    transportDays: 7,
    basis: 'fixed',
    monthlyBase: 1750905,
    previousIbc: 1750905,
    ...options
  }
  return {
    employeeId: id,
    counts: Array(7).fill(0),
    days: 15 - v.paidDays,
    vacations: Math.round(((v.monthlyBase * v.paidDays) / 30) * 100) / 100,
    vacationLeave: v,
    note: ''
  }
}
test('aniversarios de contrato, apertura, reservas y saldo sin duplicar revisiones', () => {
  const { s, e, p } = fixture()
  assert.equal(vacationBalance(s, e, '2025-02-27').available, 0)
  assert.equal(vacationBalance(s, e, '2025-02-28').available, 15)
  p.hours = [leave(e.id)]
  assert.equal(vacationBalance(s, e, '2025-02-28').reserved, 7)
  assert.equal(vacationBalance(s, e, '2025-03-31').available, 8)
  p.revisions = [{ employees: [e] }]
  assert.equal(vacationBalance(s, e, '2026-02-28').available, 23)
  e.benefits.openingUsed = 8
  assert.equal(vacationBalance(s, e, '2025-03-31').available, 0)
  assert.equal(vacationBalance(s, e, '2026-02-28').available, 15)
  e.benefits.openingUsed = 9
  assert.match(benefitsIssue(s), /saldo disponible/)
})
test('7 días ordinarios, vacaciones sin doble pago, auxilio devengado e IBC del período anterior', () => {
  const { s, e, p } = fixture()
  p.hours = [leave(e.id)]
  const rows = calculate(s, p).rows[0],
    amount = (key) => rows.items.find((i) => i.concept.startsWith(key)).amount
  assert.equal(amount('Salario'), 408544.5)
  assert.equal(amount('Vacaciones'), 466908)
  assert.equal(amount('Auxilio'), 58122.17)
  assert.equal(rows.net, 863538.47)
  assert.ok(stateSchema.safeParse(s).success)
  assert.deepEqual(closeIssues(s, p), [])
  p.hours = [leave(e.id, { basis: 'variable', monthlyBase: 2250000, previousIbc: 3000000, transportDays: 4 })]
  const variable = calculate(s, p).rows[0]
  assert.equal(variable.items.find((i) => i.concept === 'EPS (4%)').amount, 48341.78)
  const old = structuredClone(s)
  delete s.periods[0].hours[0].vacationLeave
  assert.match(validateSave(old, s, 'demo'), /conservar las vacaciones/)
})
test('quincena completa, mensual, cortes cerrados y valor manual anterior', () => {
  const { s, p, e } = fixture()
  p.hours = [leave(e.id, { end: p.end, paidDays: 15, businessDays: 10, transportDays: 0 })]
  let row = calculate(s, p).rows[0]
  assert.equal(row.gross, 875452.5)
  assert.ok(!row.items.some((i) => i.concept === 'Auxilio de transporte'))
  e.cycle = 'mensual'
  e.monthlyHalf = 1
  p.hours[0].days = 15
  assert.ok(stateSchema.safeParse(s).success)
  const old = { ...p.hours[0], days: 15, vacations: 9000 }
  delete old.vacationLeave
  p.hours = [old]
  row = calculate(s, p).rows[0]
  assert.equal(row.items.find((i) => i.concept === 'Vacaciones').amount, 9000)
  p.snapshot = { ...calculate(s, p), employees: [structuredClone(e)] }
  p.status = 'cerrada'
  e.salary = 999
  assert.deepEqual(calculate(s, p), p.snapshot)
})
test('prestaciones proporcionales, año comercial, pagos y conciliación histórica', () => {
  const { e, s } = fixture(),
    p = e.benefits
  p.start = '2025-01-01'
  p.openingDate = p.start
  assert.equal(benefitDays('2024-01-01', '2024-12-31'), 360)
  assert.equal(benefitDays('2025-02-01', '2025-02-28'), 30)
  assert.equal(benefitLine(e, 'prima', '2025-S1', '2025-06-30').accrued, 1000000)
  assert.equal(benefitLine(e, 'cesantias', '2025', '2025-06-30').accrued, 1000000)
  assert.equal(benefitLine(e, 'intereses', '2025', '2025-06-30').accrued, 60000)
  assert.equal(benefitLine(e, 'prima', '2025-S1', '2026-06-30').pending, null)
  p.bases = [{ period: '2025-S1', through: '2025-06-30', monthly: 2000000, excludedDays: 0 }]
  p.payments = [
    {
      id: 'receipt-01',
      kind: 'prima',
      period: '2025-S1',
      date: '2025-06-30',
      amount: 400000,
      reference: 'Transferencia demo'
    }
  ]
  assert.equal(benefitLine(e, 'prima', '2025-S1', '2026-06-30').pending, 600000)
  const old = structuredClone(s)
  p.payments = []
  assert.match(validateSave(old, s, 'demo'), /registros de pago/)
  p.bases = []
  p.end = '2025-06-30'
  assert.equal(benefitLine(e, 'intereses', '2025', '2025-06-30').days, 180)
  assert.equal(vacationBalance(s, e, '2026-12-31').earned, 0)
  p.regime = 'integral'
  assert.equal(benefitLine(e, 'prima', '2025-S1', '2025-06-30').accrued, 0)
})
test('los cambios de régimen, el disponible y la ficha sobreviven clientes anteriores', () => {
  const { s, e, p } = fixture(),
    orig = structuredClone(s)
  delete e.benefits
  assert.match(validateSave(orig, s, 'demo'), /ficha laboral/)
  p.hours = [leave(e.id)]
  assert.equal(stateSchema.safeParse(s).success, false)
  e.benefits = orig.employees[0].benefits
  p.hours = [leave(e.id, { previousIbc: 0 })]
  assert.equal(stateSchema.safeParse(s).success, false)
  p.hours = [leave(e.id, { transportDays: 8 })]
  assert.equal(stateSchema.safeParse(s).success, false)
  p.hours = [leave(e.id, { paidDays: 1, businessDays: 7 })]
  assert.equal(stateSchema.safeParse(s).success, false)
  p.hours = [leave(e.id, { start: '2025-02-25' })]
  assert.equal(stateSchema.safeParse(s).success, false)
})
test('ficha HTTP, revisión sin escritura, guardado, retiro, pago y control de versión', async () => {
  const { s, e, p } = fixture()
  let data = structuredClone(s),
    version = 1,
    writes = 0
  const origin = 'https://jac.example',
    url = origin + '/nomina/prestaciones?empleado=' + e.id + '&periodo=' + p.id
  const dispatch = async (req) => {
    assert.equal(new URL(req.url).pathname, '/api/payroll')
    if (!req.headers.get('cookie')) return Response.json({}, { status: 401 })
    if (req.method === 'POST') {
      const body = await req.json()
      assert.equal(req.headers.get('origin'), origin)
      assert.equal(body.version, version)
      assert.ok(stateSchema.safeParse(body.data).success)
      data = body.data
      version++
      writes++
    }
    return Response.json({ data, version })
  }
  const call = (fields, custom = {}) =>
    payrollBenefitsHttp(
      new Request(
        url,
        fields
          ? {
              method: 'POST',
              headers: { cookie: 'jac_session=demo', origin, ...custom },
              body: new URLSearchParams({ version: String(version), ...fields })
            }
          : { headers: { cookie: 'jac_session=demo' } }
      ),
      dispatch
    )
  const form = {
    start: p.start,
    end: '2025-03-08',
    paidDays: '8',
    businessDays: '7',
    monthlyBase: '1750905',
    basis: 'fixed',
    transportDays: ''
  }
  const fichaHtml = await (await call()).text()
  assert.match(fichaHtml, /Dependiente de prueba/)
  assert.doesNotMatch(fichaHtml, /name="previousIbc"/)
  assert.equal((await payrollBenefitsHttp(new Request(url), dispatch)).status, 401)
  assert.equal((await call({ action: 'preview', ...form }, { origin: 'https://other.invalid' })).status, 403)
  assert.match(
    await (await call({ action: 'preview', ...form, paidDays: '' })).text(),
    /Guardar vacaciones en la quincena/
  )
  assert.equal(writes, 0)
  assert.equal((await call({ action: 'saveLeave', ...form })).status, 303)
  assert.equal(data.periods[0].hours[0].days, 7)
  assert.equal(data.periods[0].hours[0].vacationLeave.previousIbc, e.salary)
  assert.equal((await call({ action: 'saveLeave', ...form, version: '1' })).status, 409)
  assert.equal((await call({ action: 'remove', confirm: 'yes' })).status, 303)
  assert.equal(data.periods[0].hours[0].days, 15)
  const payment = {
    action: 'payment',
    id: 'x',
    kindKey: 'prima|2025-S1',
    date: '2025-06-30',
    amount: '125000',
    reference: 'Pago <A>'
  }
  assert.equal((await call(payment)).status, 303)
  assert.equal((await call(payment)).status, 400)
  assert.equal(writes, 3)
  assert.match(bogotaDay(new Date('2026-12-01T01:00:00Z')), /2026-11-30/)
})
test('la estimación de prima usa el auxilio devengado en la quincena con vacaciones', () => {
  const { e, s, p } = fixture()
  e.benefits.start = '2025-03-01'
  p.hours = [leave(e.id)]
  const row = benefitLine(e, 'prima', '2025-S1', '2025-03-15', s)
  assert.equal(row.accrued, Math.round((((1750905 * 15) / 30 + (249095 * 7) / 30) / 12) * 100) / 100)
})

test('jornadas de cinco y seis días, festivos trasladados y Semana Santa', () => {
  assert.equal(workingDays('2026-03-30', '2026-04-05', 'monFri'), 3)
  assert.equal(workingDays('2026-03-30', '2026-04-05', 'monSat'), 4)
  assert.equal(workingDays('2026-11-16', '2026-11-22', 'monFri'), 4)
  assert.equal(workingDays('2026-11-16', '2026-11-22', 'custom'), null)
})

test('quincena con vacaciones desde nómina: selección discontinua, corte comercial completo y versiones', async () => {
  const {s, e, p} = fixture()
  e.benefits.workweek = 'monFri'
  const origin = 'https://jac.example', url = origin + '/nomina/vacaciones?periodo=' + p.id
  let state = s, version = 1
  const dispatch = async req => {
    if (req.method === 'POST') {
      const b = await req.json()
      assert.equal(b.version,version)
      assert.equal(stateSchema.safeParse(b.data).success,true)
      state=b.data
      version++
    }
    return Response.json({data:state,version})
  }
  const call = async (fields, employee = e.id) => {
    const body = new URLSearchParams()
    if (fields) for (const [key,value] of Object.entries({version,...fields})) {
      for (const v of Array.isArray(value) ? value : [value]) body.append(key,String(v))
    }
    return payrollBenefitsHttp(new Request(url + (employee ? '&empleado='+employee : ''), fields ?
      {method:'POST',headers:{origin},body} : undefined),dispatch)
  }
  assert.match(await (await call(null,'')).text(),/Distribuir días/)
  const dates = ['01','03','04','05','07','10','12','15'].map(d=>'2025-03-'+d)
  const fields = {mode:'partial',rest:dates,monthlyBase:1750905,basis:'fixed',paidDays:8,ordinary:7,transportDays:7}
  assert.doesNotMatch(await (await call()).text(),/name="previousIbc"/)
  const preview = await (await call({...fields,action:'preview',previousIbc:'123456'})).text()
  assert.match(preview,/7 días laborados · 8 días de vacaciones pagados/)
  assert.match(preview,/Base mensual calculada con el salario y el porcentaje/)
  assert.doesNotMatch(preview,/name="previousIbc"/)
  assert.equal(version,1)
  assert.equal((await call({...fields,action:'saveLeave',rest:[...dates, dates[0]]})).status,400)
  assert.equal((await call({...fields,action:'saveLeave',ordinary:12})).status,400)
  assert.equal((await call({...fields,action:'saveLeave',rest:[...dates,'2025-04-01']})).status,400)
  assert.equal((await call({...fields,action:'saveLeave',previousIbc:'123456'})).status,200)
  let h=state.periods[0].hours[0]
  assert.equal(h.vacationLeave.previousIbc,1750905)
  assert.deepEqual(h.vacationLeave.dates,dates)
  assert.equal(h.vacationLeave.businessDays,6)
  assert.equal(h.vacations,466908)
  assert.equal((await call({...fields,action:'saveLeave',version:1})).status,409)
  const obsolete=structuredClone(state)
  delete obsolete.periods[0].hours[0].vacationLeave.dates
  assert.ok(validateSave(state,obsolete,'demo'))
  assert.equal((await call({...fields,mode:'full',action:'saveLeave'})).status,200)
  h=state.periods[0].hours[0]
  assert.deepEqual([h.days,h.vacationLeave.paidDays,h.vacationLeave.transportDays,h.vacationLeave.dates.length],[0,15,0,15])
  assert.equal((await call({action:'remove',confirm:'yes'})).status,200)
  assert.equal(state.periods[0].hours[0].days,15)
  for (const [start,end,count] of [['2025-02-16','2025-02-28',13],['2025-03-16','2025-03-31',16]]) {
    state.employees[0].benefits={...e.benefits,start:'2020-01-01',openingDate:'2021-01-01'}
    Object.assign(state.periods[0],{start,end})
    assert.equal((await call({...fields,mode:'full',action:'saveLeave'})).status,200)
    const leave=state.periods[0].hours[0].vacationLeave
    assert.deepEqual([leave.paidDays,leave.dates.length,leave.transportDays],[15,count,0])
    assert.equal((await call({action:'remove',confirm:'yes'})).status,200)
  }
  state.periods[0].hours[0].days=7
  Object.assign(state.periods[0],{start:'2025-03-01',end:'2025-03-15'})
  assert.equal((await call({...fields,action:'saveLeave'})).status,400)
  assert.equal((await call({...fields,budget:'cycle',action:'saveLeave'})).status,200)
  assert.equal(state.periods[0].hours[0].days,7)
  assert.equal(state.periods[0].hours[0].vacationLeave.paidDays,8)
  state.periods[0].status='cerrada'
  assert.equal((await call({...fields,action:'saveLeave'})).status,409)
})

test('base de vacaciones según la nómina cerrada del mes anterior y las condiciones del corte', () => {
  const {s, e, p} = fixture()
  Object.assign(e, {salary: 2000000, contributionBase: 0.75, category: 'administracion', fixedService: 500000, nonSalary: 250000})
  const first = newPeriod('2025-02-01', '2025-02-15'), last = newPeriod('2025-02-16', '2025-02-28')
  s.periods.push(first, last)
  first.movements = [{id:'prima-salarial', employeeId:e.id, concept:'Comisión salarial', kind:'salarial', quantity:1, amount:200000, note:''}]
  function close(period) {
    period.status = 'abierta'
    period.snapshot = {...calculate(s, period), employees:structuredClone(s.employees)}
    period.status = 'cerrada'
  }
  const reference = () => vacationContributionBasis(s.periods, p, e, p.start)
  close(first)
  assert.deepEqual(reference(), {monthly:1500000, source:'salary'})
  close(last)
  e.salary = 2800000
  assert.deepEqual(reference(), {monthly:1650000, source:'previousPayroll'})
  // A previous vacation contributes at its frozen IBC, even with a different contract percentage.
  const archived = first.snapshot.employees.find(person => person.id === e.id)
  e.salary = archived.salary
  first.movements = []
  first.hours = [leave(e.id, {start:first.start, end:'2025-02-08', monthlyBase:2000000, previousIbc:2400000})]
  close(first)
  assert.deepEqual(reference(), {monthly:1740000, source:'previousPayroll'})
  e.salary = 2800000
  // One closed fortnight, even with variable pay, cannot stand in for the full month.
  last.status = 'abierta'
  assert.deepEqual(reference(), {monthly:2100000, source:'salary'})
  // Monthly employees have a single 30-day payment. Older closed records can lack a snapshot.
  e.cycle = 'mensual'
  e.monthlyHalf = 2
  close(last)
  delete first.snapshot
  assert.deepEqual(reference(), {monthly:2100000, source:'previousPayroll'})
  last.hours = [{employeeId:e.id, counts:Array(7).fill(0), days:10, vacations:0, note:''}]
  close(last)
  assert.deepEqual(reference(), {monthly:2100000, source:'salary'})
  e.health = e.pension = false
  assert.deepEqual(reference(), {monthly:0, source:'exempt'})
})

test('editar y continuar vacaciones conserva la base, sin arrastrar la de otro empleado o mes', () => {
  const {s,e,p} = fixture()
  const feb = newPeriod('2025-02-16','2025-02-28'), second = newPeriod('2025-03-16','2025-03-31')
  feb.hours = [leave(e.id,{start:'2025-02-24',end:'2025-02-28',previousIbc:2100000})]
  p.hours = [leave(e.id,{start:p.start,end:'2025-03-08',previousIbc:2100000})]
  s.periods.push(feb,second)
  assert.deepEqual(vacationContributionBasis(s.periods,p,e,'2025-03-03'), {monthly:2100000, source:'saved'})
  assert.equal(vacationContributionBasis(s.periods,second,e,'2025-03-17').monthly, e.salary)
  p.hours[0].vacationLeave.start='2025-03-03'
  assert.deepEqual(vacationContributionBasis(s.periods,second,e,'2025-03-17'), {monthly:2100000, source:'saved'})
  p.hours=[]
  assert.deepEqual(vacationContributionBasis(s.periods,p,e,p.start), {monthly:2100000, source:'saved'})
  feb.hours[0].employeeId='otro'
  assert.deepEqual(vacationContributionBasis(s.periods,p,e,p.start), {monthly:e.salary, source:'salary'})
})
