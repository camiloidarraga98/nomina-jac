// The server recalculates the submitted split and checks the contract balance before saving it.
(() => {
  if (document.querySelector('[data-vacation-saved]') && window.parent !== window)
    window.parent.postMessage({ type: 'jac:vacaciones-guardadas' }, location.origin)
  const grid = document.querySelector('[data-days]')
  if (!grid) return
  const form = grid.closest('form'), input = name => form.elements.namedItem(name)
  const days = Array.from(grid.querySelectorAll('input[name=rest]'))
  const paid = input('paidDays'), ordinary = input('ordinary'), business = input('businessDays')
  const transport = input('transportDays'), budget = input('budget'), cycle = Number(grid.dataset.cycle)
  const units = () => !budget || budget.value === 'cycle' || full.checked ? cycle : Number(grid.dataset.registered)
  const full = input('mode')[1], count = grid.querySelector('[data-count]')
  const selected = () => days.filter(d => d.checked)
  let partialDates, partialPaid, partialTransport, partialBusiness, partialBudget
  function render(adjustTransport = false) {
    const picked = selected(), schedule = input('workweek')?.value ?? grid.dataset.schedule
    const automated = schedule !== 'custom'
    ordinary.max = units()
    for (const option of paid.options) option.disabled = Number(option.value) > units()
    business.readOnly = automated
    if (!automated && adjustTransport) business.value = ''
    if (automated) business.value = String(picked.reduce((n, d) => n + Number(schedule === 'monSat' ? d.dataset.monSat : d.dataset.monFri), 0))
    business.max = Math.min(picked.length, Number(paid.value))
    if (adjustTransport) transport.value = grid.dataset.transport === 'true' ? ordinary.value : 0
    transport.max = grid.dataset.transport === 'true' ? ordinary.value : 0
    transport.readOnly = grid.dataset.transport !== 'true' || Number(ordinary.value) === 0
    count.textContent = picked.length + (picked.length === 1 ? ' fecha de descanso' : ' fechas de descanso') +
      ' · ' + ordinary.value + ' días laborados · ' + paid.value + ' días de vacaciones pagados'
    if (picked.length && paid.value === '') count.textContent += '. Ajusta las fechas o elige distribuir el corte completo.'
    // A full commercial cut always pays 15 (or 30), including February and months ending on the 31st.
    if (full.checked) {
      paid.setAttribute('aria-disabled','true')
      ordinary.readOnly = true
    } else {
      paid.removeAttribute('aria-disabled')
      ordinary.readOnly = false
    }
  }
  function distribute(n) {
    if (!Number.isInteger(n) || n < 0 || n > units()) return
    if (n !== cycle) full.checked = false
    if (!full.checked) input('mode')[0].checked = true
    const calendarCount = n === cycle ? days.length : Math.min(n, days.length)
    const previous = selected()
    const next = new Set(previous.slice(0,calendarCount))
    for (const d of days) { if (next.size >= calendarCount) break; next.add(d) }
    for (const d of days) d.checked = next.has(d)
    paid.value = String(n); ordinary.value = String(units() - n)
    render(true)
  }
  for (const radio of input('mode')) radio.addEventListener('change',() => {
    if (full.checked) {
      partialDates = selected().map(d => d.value); partialPaid = paid.value
      partialTransport = transport.value; partialBusiness = business.value; partialBudget = budget?.value
      if (budget) budget.value = 'cycle'
      distribute(cycle)
    } else {
      if (budget) budget.value = partialBudget ?? 'registered'
      for (const d of days) d.checked = partialDates?.includes(d.value) ?? false
      paid.value = partialPaid ?? '0'; ordinary.value = String(units() - Number(paid.value))
      transport.value = partialTransport ?? (grid.dataset.transport === 'true' ? ordinary.value : '0')
      business.value = partialBusiness ?? ''
      render()
    }
  })
  for (const d of days) d.addEventListener('change',() => {
    const n = selected().length
    input('mode')[0].checked = true
    const payable = n === days.length ? cycle : Math.min(cycle,n)
    paid.value = payable <= units() ? String(payable) : ''
    ordinary.value = String(Math.max(0, units()-payable))
    render(true)
  })
  paid.addEventListener('change',() => distribute(Number(paid.value)))
  ordinary.addEventListener('change',() => { if (ordinary.value !== '') distribute(units() - Number(ordinary.value)) })
  budget?.addEventListener('change',() => {
    input('mode')[0].checked = true
    distribute(Math.min(Number(paid.value), Math.floor(units())))
  })
  input('workweek')?.addEventListener('change',() => render())
  render()
})()
