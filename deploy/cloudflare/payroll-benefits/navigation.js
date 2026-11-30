// Older JAC application bundles can navigate to the same server-rendered ficha.
const panelPath = '/nomina/prestaciones'
function link(label, employee, period, anchor = '') {
  const url = new URL(panelPath, location.origin)
  if (employee) url.searchParams.set('nombre', employee)
  if (period) url.searchParams.set('periodo', period)
  url.hash = anchor
  const element = document.createElement('a')
  element.setAttribute('data-benefits-link', '')
  element.href = url.href
  element.textContent = label
  return element
}
function activePeriod() {
  const tab = document.querySelector('.section-tabs a[href*="periodo="]')
  return new URLSearchParams(location.search).get('periodo') || (tab && new URL(tab.href).searchParams.get('periodo'))
}
function vacationButton(name, period) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'btn primary'
  button.dataset.vacationLink = 'true'
  button.textContent = 'Liquidar con vacaciones'
  button.addEventListener('click', () => {
    if (document.querySelector('dialog[data-vacation-dialog]')) return
    const id = activePeriod() || period
    if (!id) return
    const dialog = document.createElement('dialog')
    dialog.dataset.vacationDialog = 'true'
    dialog.setAttribute('aria-label', 'Liquidar con vacaciones')
    dialog.style.cssText = 'position:fixed;inset:0;margin:auto;width:min(880px,96vw);max-height:94dvh;padding:16px;border:1px solid #c4d7e4;border-radius:12px;color:#16384c;background:white;box-shadow:0 16px 70px #132f4350'
    const heading = document.createElement('header')
    heading.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:0 4px 8px'
    const title = document.createElement('h2')
    title.textContent = 'Liquidar con vacaciones'
    const close = document.createElement('button')
    close.type = 'button'; close.className = 'btn outline'; close.textContent = 'Cerrar'
    close.onclick = () => dialog.close()
    heading.append(title, close)
    const frame = document.createElement('iframe')
    const url = new URL('/nomina/vacaciones', location.origin)
    url.searchParams.set('periodo',id)
    if (name) url.searchParams.set('nombre',name)
    frame.title = 'Distribución de días de la quincena'
    frame.style.cssText = 'display:block;width:100%;height:min(72dvh,740px);border:0'
    frame.src = url.href
    dialog.append(heading, frame)
    const parent = button.closest('.payroll-dialog') || document.body
    parent.append(dialog)
    function saved(event) {
      if (event.origin !== location.origin || event.source !== frame.contentWindow || event.data?.type !== 'jac:vacaciones-guardadas') return
      dialog.close()
      const address = new URL(location.href)
      address.searchParams.set('periodo',id)
      location.replace(address.href)
    }
    window.addEventListener('message',saved)
    dialog.addEventListener('close',() => { window.removeEventListener('message',saved); dialog.remove(); button.focus() },{once:true})
    dialog.showModal()
  })
  return button
}
function refresh() {
  const path = location.pathname.replace(/\/$/, '') || '/'
  const period = activePeriod()
  const closed = !!document.querySelector('.payroll-closed-heading')
  for (const title of document.querySelectorAll('.panel-title')) {
    const label = title.querySelector('h2')?.textContent?.trim() || ''
    if (
      !(path === '/personal' && label.endsWith(' personas activas')) &&
      !['Horas y salarios', 'Liquidación por persona'].includes(label)
    )
      continue
    if (period && !closed && path !== '/personal' && !title.querySelector('[data-vacation-link]') &&
        !document.querySelector('[data-payroll-vacation-ui]')) title.append(vacationButton(null,period))
    const open = title.querySelector('[data-vacation-link="true"]')
    if (open) open.disabled = closed || /pendientes|Guardando/i.test(document.querySelector('.save-state')?.textContent || '')
    if (title.querySelector('[data-benefits-link]')) continue
    const a = link('Prestaciones y vacaciones', null, period)
    a.className = 'btn outline'
    title.append(a)
  }
  if (path === '/personal') {
    for (const cell of document.querySelectorAll('.person-actions')) {
      const row = cell.closest('tr')
      if (
        !row ||
        cell.querySelector('[data-benefits-link]') ||
        !/^\s*\$/.test(row.cells[3]?.textContent || '') ||
        row.cells[3].textContent.includes('/ quincena')
      )
        continue
      const name = row.cells[0]?.querySelector('strong')?.textContent
      if (name) cell.prepend(link('Ficha laboral', name))
    }
  }
  const editor = document.querySelector('.payroll-dialog form')
  const detail = document.querySelector('.payroll-dialog .detail')
  if (period && !closed && detail && !detail.querySelector('[data-vacation-link]') && !document.querySelector('[data-payroll-vacation-ui]') &&
      Array.from(detail.querySelectorAll('td')).some(c => /^Salario \(/.test(c.textContent))) {
    const heading = detail.querySelector('h3')
    if (heading) heading.after(vacationButton(heading.textContent,period))
  }
  if (!editor || editor.querySelector('[data-benefits-link], [data-vacation-link]')) return
  const section = Array.from(editor.querySelectorAll('h3')).find(
    (h) => h.textContent === 'Nómina de dependientes'
  )
  if (section) {
    const name = editor.querySelector('input[aria-label="Nombre completo"]')?.value
    if (name) section.after(link('Ficha de contrato y prestaciones', name))
  } else if (editor.textContent.includes('Días a liquidar') && editor.querySelector('h3')) {
    const heading = editor.querySelector('h3')
    if (period) {
      const open = vacationButton(heading.textContent,period)
      heading.after(open)
      editor.addEventListener('input',() => {open.disabled=true;open.title='Guarda primero las novedades en edición.'},{once:true})
    }
  }
}
new MutationObserver(refresh).observe(document.body, { childList: true, subtree: true })
refresh()
