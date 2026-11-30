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
function refresh() {
  const path = location.pathname.replace(/\/$/, '') || '/'
  const period = new URLSearchParams(location.search).get('periodo')
  for (const title of document.querySelectorAll('.panel-title')) {
    if (title.querySelector('[data-benefits-link]')) continue
    const label = title.querySelector('h2')?.textContent?.trim() || ''
    if (
      !(path === '/personal' && label.endsWith(' personas activas')) &&
      !['Horas y salarios', 'Liquidación por persona'].includes(label)
    )
      continue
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
  if (!editor || editor.querySelector('[data-benefits-link]')) return
  const section = Array.from(editor.querySelectorAll('h3')).find(
    (h) => h.textContent === 'Nómina de dependientes'
  )
  if (section) {
    const name = editor.querySelector('input[aria-label="Nombre completo"]')?.value
    if (name) section.after(link('Ficha de contrato y prestaciones', name))
  } else if (editor.textContent.includes('Días a liquidar') && editor.querySelector('h3')) {
    const heading = editor.querySelector('h3')
    heading.after(link('Liquidar vacaciones por días', heading.textContent, period, 'vacaciones'))
  }
}
new MutationObserver(refresh).observe(document.body, { childList: true, subtree: true })
refresh()
