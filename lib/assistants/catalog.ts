import { hasAccountingIdentification } from '../reconciliation-status';

export const cancellationScope = 'cancelar_eventos';
export const scopeLabels = {
  [cancellationScope]: 'Cancelar eventos del CRM',
  shows: 'Shows y cartera comercial', abonos: 'Conciliación bancaria',
  empresarios: 'Empresarios', contratos: 'Contratos', prospectos: 'Prospectos',
  agenda: 'Agenda de Google Calendar', asistencia: 'Asistencia del equipo',
  nomina: 'Nómina y cierres', itinerarios: 'Itinerarios', pases: 'Mis pases de abordar',
  alertas: 'Mis alertas', gastos: 'Gastos de viaje', fotografia: 'Fotografía y video', musica: 'Música',
} as const;
export type Scope = keyof typeof scopeLabels;
export const scopes = Object.keys(scopeLabels) as Scope[];
export const readScopes = scopes.filter(scope=>scope!==cancellationScope);
export type Row = Record<string, unknown>;
export type Resource = {
  scope: Scope; title: string; description: string;
  // The projection is also the complete set of fields visible to a connector.
  sql?: string; search: string[]; date?: string; order: string;
  amount?: string; show?: string; shape?: (row: Row) => Row;
};
const amounts = "s.sale_cents/100.0 AS venta_cop,s.paid_cents/100.0 AS abonado_cop,(s.sale_cents-s.paid_cents)/100.0 AS saldo_cop";
const visibleShow = "s.source_state NOT IN ('deleted','deleting')";
const markTime = 'COALESCE(v.occurred_at,r.occurred_at)';
const markMovement = 'COALESCE(v.movement,r.movement)';
const reviewedMarks = `FROM jac_attendance_records r JOIN jac_attendance_people p ON p.id=r.employee
  LEFT JOIN jac_attendance_reviews v ON v.record=r.id AND v.revision=(SELECT MAX(revision) FROM jac_attendance_reviews WHERE record=r.id)`;
const bookingTitle = "COALESCE(NULLIF(s.title,''),json_extract(m.data,'$.name'))";
const mediaFolder = 'application/vnd.google-apps.folder';

export const resources: Record<string, Resource> = {
  shows: {
    scope: 'shows', title: 'Shows y saldos', description: 'Cartera del CRM por evento, con venta, abonos comerciales y saldo en pesos colombianos.',
    sql: `SELECT s.id,s.title AS evento,s.municipality AS municipio,s.show_date AS fecha,
      COALESCE(NULLIF(s.entrepreneur,''),c.name) AS empresario,s.contact_id AS empresario_id,s.status AS estado,${amounts}
      FROM jac_crm_shows s LEFT JOIN jac_crm_contacts c ON c.id=s.contact_id WHERE ${visibleShow}`,
    search: ['evento','municipio','empresario','estado'], date: 'fecha', order: 'fecha DESC,id', show: 'id',
  },
  pagos_show: {
    scope:'shows',title:'Abonos comerciales por show',description:'Pagos vigentes registrados en la cartera del CRM, por evento y fecha. Para consultar el extracto bancario usa jac_abonos.',
    sql:`SELECT p.id,p.show_id AS evento_id,s.title AS evento,p.payment_date AS fecha,p.amount_cents/100.0 AS valor_cop
      FROM jac_crm_payments p JOIN jac_crm_shows s ON s.id=p.show_id WHERE p.status='recorded' AND ${visibleShow}`,
    search:['evento','evento_id'],date:'fecha',amount:'valor_cop',show:'evento_id',order:'fecha DESC,id',
  },
  abonos: {
    scope: 'abonos', title: 'Abonos de conciliación', description: 'Movimientos bancarios importados y abonos de ahorros registrados manualmente. Incluye valor, referencia, factura, evento y estado contable.',
    sql: `SELECT p.id,p.original->>'$.date' AS fecha,p.original->>'$.amount' AS valor_cop,
      p.original->>'$.reference' AS referencia,p.original->>'$.thirdParty' AS tercero,p.original->>'$.receipt' AS recibo,
      p.original->>'$.invoice' AS factura,p.annotation->>'$.showId' AS evento_id,${bookingTitle} AS evento,
      COALESCE(NULLIF(p.annotation->>'$.entrepreneur',''),s.entrepreneur,m.data->>'$.entrepreneur') AS empresario,
      COALESCE(p.annotation->>'$.status','pending') AS estado,p.import_id='manual_savings' AS ahorros,
      EXISTS(SELECT 1 FROM jac_reconciliation_attachments a WHERE a.payment_id=p.id AND a.state='ready') AS con_soporte
      FROM jac_reconciliation_payments p LEFT JOIN jac_reconciliation_shows m ON m.id=p.annotation->>'$.showId'
      LEFT JOIN jac_crm_shows s ON s.id=p.annotation->>'$.showId' AND ${visibleShow}`,
    search: ['referencia','tercero','recibo','factura','evento','empresario','evento_id'], date: 'fecha', amount: 'valor_cop', show: 'evento_id', order: 'fecha DESC,id',
    shape: row => {
      const accounting = row.estado !== 'review' && hasAccountingIdentification({thirdParty:String(row.tercero ?? ''),invoice:String(row.factura ?? '')});
      return {...row, ahorros:!!row.ahorros, con_soporte:!!row.con_soporte, identificado:accounting || row.estado==='identified',
        listo_para_contabilidad:accounting || (row.estado==='identified' && !!row.con_soporte)};
    },
  },
  empresarios: {
    scope: 'empresarios', title: 'Empresarios', description: 'Directorio comercial de empresarios, empresa, ciudad y medios de contacto.',
    sql: 'SELECT id,name AS nombre,company AS empresa,city AS ciudad,phone AS telefono,email AS correo FROM jac_crm_contacts',
    search: ['nombre','empresa','ciudad','correo'], order: 'nombre COLLATE NOCASE,id',
  },
  contratos: {
    scope: 'contratos', title: 'Contratos', description: 'Contratos archivados con empresa, municipio, fecha, precio en COP y evento vinculado.',
    sql: `SELECT id,company AS empresa,municipality AS municipio,event_date AS fecha,price AS precio_cop,show_id AS evento_id FROM jac_crm_contracts WHERE state='ready'`,
    search: ['empresa','municipio','evento_id'], date:'fecha', show:'evento_id', order:'fecha DESC,id',
  },
  prospectos: {
    scope:'prospectos',title:'Prospectos comerciales',description:'Festivales en prospección, municipio, período proyectado, etapa y próximo seguimiento.',
    sql:`SELECT id,year AS anio,municipality AS municipio,department AS departamento,festival,period AS periodo,projected_date AS fecha,stage AS etapa,next_follow_up AS proximo_seguimiento FROM jac_crm_prospects`,
    search:['municipio','departamento','festival','etapa','anio'],date:'fecha',order:'anio DESC,municipio COLLATE NOCASE,id',
  },
  agenda: {
    scope:'agenda',title:'Agenda del mes',description:'Eventos del calendario conectado a JAC para un mes de Colombia. Incluye horarios, lugar y eventos de todo el día.',
    search:['evento','lugar'],date:'fecha',order:'inicio,id',
  },
  marcaciones: {
    scope:'asistencia',title:'Marcaciones de asistencia',description:'Entradas y salidas con las correcciones de supervisión aplicadas. Fecha local de Colombia e instante ISO.',
    sql:`SELECT r.id,p.name AS empleado,COALESCE(p.removed_code,p.code) AS codigo,r.employee AS empleado_id,
      ${markMovement} AS movimiento,${markTime} AS instante,date(${markTime},'-5 hours') AS fecha,
      COALESCE(v.revision,0) AS revision ${reviewedMarks}`,
    search:['empleado','codigo','empleado_id','movimiento'],date:'fecha',order:'instante DESC,id',
  },
  presencia: {
    scope:'asistencia',title:'Quién está laborando',description:'Estado actual por empleado activo y hora de inicio de su jornada abierta. Los ingresos consecutivos cuentan como una sola entrada.',
    sql:`WITH orden AS (
      SELECT r.employee,r.id,r.received_at,${markTime} AS instante,${markMovement} AS movimiento,
      lag(${markMovement}) OVER(PARTITION BY r.employee ORDER BY ${markTime},r.received_at,r.id) AS anterior
      ${reviewedMarks} WHERE ${markTime}<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
    ), cambios AS (SELECT *,row_number() OVER(PARTITION BY employee ORDER BY instante DESC,received_at DESC,id DESC) AS pos
      FROM orden WHERE anterior IS NOT movimiento)
    SELECT p.id,p.name AS empleado,p.code AS codigo,CASE WHEN c.movimiento='entry' THEN 'laborando' ELSE 'fuera' END AS estado,
      CASE WHEN c.movimiento='entry' THEN c.instante END AS entrada FROM jac_attendance_people p
      LEFT JOIN cambios c ON c.employee=p.id AND c.pos=1 WHERE p.active=1 AND p.removed_code IS NULL`,
    search:['empleado','codigo','estado'],order:'empleado COLLATE NOCASE,id',
  },
  quincenas: {
    scope:'nomina',title:'Quincenas de nómina',description:'Períodos de nómina, estado, número de shows y totales en COP de los cierres guardados.',
    sql:`SELECT id,start AS fecha,data->>'$.end' AS fin,data->>'$.status' AS estado,json_array_length(data,'$.shows') AS cantidad_shows,
      data->>'$.snapshot.total' AS total_cierre_cop FROM payroll_periods`,
    search:['estado','fin'],date:'fecha',order:'fecha DESC,id',
  },
  personal: {
    scope:'nomina',title:'Personal de nómina',description:'Directorio del personal registrado en nómina, con cargo, categoría y estado.',
    sql:`SELECT e.value->>'$.id' AS id,e.value->>'$.name' AS nombre,e.value->>'$.role' AS cargo,
      e.value->>'$.category' AS categoria,CASE WHEN e.value->>'$.active'=1 THEN 'activo' ELSE 'inactivo' END AS estado
      FROM payroll_state p JOIN json_each(p.data,'$.employees') e WHERE p.id='jac' AND COALESCE(e.value->>'$.deleted',0)=0`,
    search:['nombre','cargo','categoria','estado'],order:'nombre COLLATE NOCASE,id',
  },
  liquidaciones: {
    scope:'nomina',title:'Liquidaciones cerradas',description:'Liquidación por empleado en cada quincena cerrada. Incluye bruto, deducciones, reembolsos y neto en COP.',
    sql:`SELECT p.id||'/'||(r.value->>'$.employeeId') AS id,p.id AS quincena_id,p.start AS fecha,p.data->>'$.end' AS fin,
      r.value->>'$.name' AS empleado,r.value->>'$.gross' AS bruto_cop,r.value->>'$.deductions' AS deducciones_cop,
      r.value->>'$.reimbursements' AS reembolsos_cop,r.value->>'$.net' AS neto_cop
      FROM payroll_periods p JOIN json_each(p.data,'$.snapshot.rows') r WHERE p.data->>'$.status'='cerrada'`,
    search:['empleado','quincena_id'],date:'fecha',order:'fecha DESC,id',
  },
  itinerarios: {
    scope:'itinerarios',title:'Itinerarios',description:'Itinerarios publicados, fecha de publicación y revisión vigente.',
    sql:`SELECT n.id,n.title AS titulo,date(n.created_at,'-5 hours') AS fecha,n.revision FROM jac_notices n
      WHERE n.kind='itinerary' AND NOT EXISTS(SELECT 1 FROM jac_deleted_itineraries d WHERE d.id=n.id)`,
    search:['titulo'],date:'fecha',order:'fecha DESC,id',
  },
  pases: {
    scope:'pases',title:'Mis pases de abordar',description:'Metadatos de los pases vigentes asignados a la persona que autorizó esta conexión.',
    sql:`SELECT n.id,n.title AS titulo,n.travel_date AS fecha FROM jac_notices n JOIN jac_notice_recipients a ON a.notice_id=n.id
      WHERE n.kind='boarding_pass' AND a.user_id=(SELECT user_id FROM grant_owner)
      AND n.travel_date>=date('now','-5 hours') AND NOT EXISTS(SELECT 1 FROM jac_deleted_alerts d WHERE d.id=n.id)`,
    search:['titulo'],date:'fecha',order:'fecha,id',
  },
  alertas: {
    scope:'alertas',title:'Mis alertas',description:'Alertas generales dirigidas al administrador que autorizó esta conexión. Las marcaciones se consultan en Asistencia.',
    sql:`SELECT n.id,n.title AS titulo,substr(n.body,1,1200) AS mensaje,date(n.created_at,'-5 hours') AS fecha
      FROM jac_notices n JOIN jac_notice_recipients a ON a.notice_id=n.id WHERE n.kind='alert'
      AND a.user_id=(SELECT user_id FROM grant_owner) AND COALESCE(n.source,'') NOT GLOB 'attendance:*'
      AND NOT EXISTS(SELECT 1 FROM jac_deleted_alerts d WHERE d.id=n.id)`,
    search:['titulo','mensaje'],date:'fecha',order:'fecha DESC,id',
  },
  gastos: {
    scope:'gastos',title:'Gastos de viaje',description:'Gastos reportados con persona, concepto, valor en COP, fecha y estado de revisión.',
    sql:`SELECT e.id,u.name AS persona,e.concept AS concepto,e.amount AS valor_cop,e.expense_date AS fecha,e.status AS estado
      FROM jac_travel_expenses e JOIN payroll_users u ON u.id=e.user_id`,
    search:['persona','concepto','estado'],date:'fecha',amount:'valor_cop',order:'fecha DESC,id',
  },
  fotografia: {
    scope:'fotografia',title:'Catálogo de fotografía y video',description:'Nombres, carpetas y tipos de archivos publicados en la colección activa de JAC.',
    sql:`WITH RECURSIVE galeria(id,nivel) AS (SELECT 'jac_r2_root',0 UNION ALL SELECT e.id,g.nivel+1
      FROM jac_media_r2_entries e JOIN galeria g ON e.parent_id=g.id
      WHERE g.nivel<23 AND e.mime_type='${mediaFolder}' AND NOT EXISTS(SELECT 1 FROM jac_media_operations d WHERE d.id='r2-delete:'||e.id))
      SELECT e.id,e.parent_id AS carpeta_id,e.name AS nombre,e.mime_type AS tipo,date(e.created_at,'-5 hours') AS fecha
      FROM jac_media_r2_entries e JOIN galeria g ON e.parent_id=g.id JOIN jac_media_r2_connection c ON c.id='jac' AND c.enabled=1
      WHERE NOT EXISTS(SELECT 1 FROM jac_media_operations d WHERE d.id='r2-delete:'||e.id)
      AND (e.mime_type='${mediaFolder}' OR EXISTS(SELECT 1 FROM jac_media_operations u WHERE u.kind='r2-upload' AND u.status='ready'
        AND u.connection_version=c.version AND u.drive_id=e.id AND u.parent_id=e.parent_id AND u.offset=u.size AND u.size=e.size
        AND u.mime_type=e.mime_type AND u.payload_hash=e.payload_hash AND e.id='r2_'||lower(u.id) AND e.object_key='originals/'||lower(u.id)))`,
    search:['nombre','carpeta_id','tipo'],date:'fecha',order:'fecha DESC,id',
  },
  musica: {
    scope:'musica',title:'Biblioteca musical',description:'Pistas publicadas en la biblioteca de JAC, sección y fecha de carga.',
    sql:`SELECT id,title AS titulo,section AS seccion,date(created_at,'-5 hours') AS fecha FROM jac_music_tracks WHERE status='ready'`,
    search:['titulo','seccion'],date:'fecha',order:'fecha DESC,id',
  },
};
