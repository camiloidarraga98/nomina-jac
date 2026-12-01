// Only match literal interface copy in compiled JSX, never API values or user content.
const discard = [
  'Contactos, contratos y cuentas por show.',
  'Los PDF generados se guardan aquí para volver a consultarlos.',
  'De la primera propuesta a la próxima conversación.',
  'Elige qué quieres configurar.',
  'Organiza las fotos y los videos de un show o día de trabajo.',
  'Elige la carpeta del evento y agrega todos sus archivos.',
  'Publica un aviso con archivos, sin necesidad de Slack.',
  'Tu música, lista para el equipo.',
  'Administra los shows, las novedades y la nómina de tu equipo.',
  'Acceso exclusivo para las cuentas autorizadas por el administrador.'
];
const shorter = [
  ['Aquí aparecerán los contratos que generes a partir de ahora.', 'Sin contratos generados.'],
  ['El precio, los abonos y sus comprobantes son solo para Camilo y jac. No se envían a Calendar.', 'Solo se guardan en el CRM.'],
  ['Datos privados del CRM', 'Precio y abonos'],
  ['Crea la primera ficha para reutilizar sus datos al registrar shows.', 'Sin empresarios registrados.'],
  ['Tu equipo, al día.', 'Resumen de pagos'],
  ['Total general de la quincena.', 'Total a pagar']
];
const quoted = '["\x60]';
const jsx = '\\(0,\\s*[\\w$]+\\.jsx\\)\\(';
const escape = value => value.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
function paragraph(text, element = '(?:' + quoted + 'p' + quoted + '|[\\w$]+)') {
  return new RegExp(jsx + element + ',\\s*\\{\\s*(?:className:\\s*' + quoted + '[\\w -]+' + quoted + ',\\s*)?children:\\s*' +
    quoted + escape(text) + quoted + '\\s*\\}\\)', 'g');
}
export function cleanCopy(source) {
  for (const text of discard) source = source.replace(paragraph(text), 'null');
  for (const [from, to] of shorter) source = source.replace(new RegExp('(children:\\s*' + quoted + ')' + escape(from) + '(?=' + quoted + ')', 'g'), '$1' + to);
  for (const cls of ['media-upload-dialog','media-folder-dialog','music-upload-dialog']) {
    source = source.replace(new RegExp('(className:\\s*' + quoted + cls + quoted + ',)'), '"aria-describedby":void 0,$1');
  }
  source = source.replace(new RegExp('(className:\\s*' + quoted + 'payroll-dialog' + quoted + ',\\s*children:\\s*\\[\\s*(?:(?:/\\* @__PURE__ \\*/ )?' + jsx + ')[\\w$]+,\\s*\\{\\s*children:\\s*' + quoted + 'Crear alerta o itinerario' + quoted + ')'), '"aria-describedby":void 0,$1');
  source = source.replace(paragraph('JAC MUSIC', quoted + 'p' + quoted), match => match.includes('workspace-label') ? 'null' : match);
  source = source.replace(paragraph('RESUMEN DE PAGOS', quoted + 'p' + quoted), 'null');
  if (source.includes('Cada pago,')) {
    const landingTitle = /\(0,\s*([\w$]+)\.jsxs\)\("h1",\s*\{\s*children:\s*\[\s*"Cada pago,",\s*(?:\/\* @__PURE__ \*\/\s*)?\(0,\s*[\w$]+\.jsx\)\("br",\s*\{\}\),\s*"en su lugar\."\s*\]\s*\}\)/;
    if (landingTitle.test(source)) source = source.replace(landingTitle, '(0,$1.jsx)("h1",{children:"Nómina y equipo"})').replace(paragraph('NÓMINA Y EQUIPO', quoted+'p'+quoted), 'null');
  }
  if (source.includes('LIQUIDACIÓN QUINCENAL') && source.includes('Shows, novedades y pagos del equipo.')) {
    const tag = jsx + quoted + 'p' + quoted + ',\\s*\\{\\s*className:\\s*';
    const end = '\\s*\\}\\)';
    const eyebrow = new RegExp(tag + quoted + 'eyebrow' + quoted + ',\\s*children:\\s*[\\w$]+\\s*===\\s*' + quoted + 'quincena' + quoted + '\\s*\\?\\s*' + quoted + 'LIQUIDACIÓN QUINCENAL' + quoted + '\\s*:\\s*' + quoted + 'JAC MUSIC ESTUDIOS' + quoted + end);
    const intro = new RegExp(tag + quoted + 'muted' + quoted + ',\\s*children:\\s*[\\w$]+\\s*===\\s*' + quoted + 'musica' + quoted + '\\s*\\?\\s*' + quoted + 'Tu biblioteca de audios,[^{}]{0,3500}?' + quoted + 'Shows, novedades y pagos del equipo\\.' + quoted + end);
    source = source.replace(eyebrow, 'null').replace(intro, 'null');
  }
  return source;
}
