# Conectar un chatbot a JAC App

Entra con tu cuenta administradora a [Conexiones para asistentes](https://jhonalexcastano.com/integraciones/asistentes). Crea una conexión por chatbot, elige sus áreas de lectura o **Todas las áreas actuales** y selecciona la vigencia. Desde esa página puedes revocar cada conexión por separado.

## Un cliente MCP

Usa la URL `https://jhonalexcastano.com/mcp` y el transporte **Streamable HTTP**.

- **Clave API.** Si el cliente admite autenticación Bearer, selecciona **Clave API** en JAC. Copia el valor que aparece al crear la conexión al campo privado del cliente. Si pide encabezados, el nombre es `Authorization` y el valor es `Bearer ` seguido de la clave.
- **OAuth.** Copia la URL de retorno del cliente. En JAC selecciona **OAuth con PKCE**, registra esa URL exacta e introduce el ID emitido en la configuración OAuth del cliente. Usa un cliente público, con autenticación `none` y PKCE `S256`. Al conectar, inicia sesión en JAC y confirma las áreas. Cada nueva autorización sustituye los tokens anteriores de esa conexión.

El servidor publica el documento de recurso protegido en `/.well-known/oauth-protected-resource/mcp` y el de autorización en `/.well-known/oauth-authorization-server`. El cliente se registra desde JAC. El token de acceso de OAuth dura hasta una hora. El cliente puede renovarlo dentro de la vigencia de la conexión y debe conservar el nuevo token de renovación.

Si el chatbot hace las solicitudes directamente desde el navegador, registra su origen HTTPS en **Acceso directo desde un navegador**. Para OAuth se propone el origen de la URL de retorno. Cada conexión admite 120 consultas por minuto.

## Una plataforma con API o acciones personalizadas

Importa el [esquema OpenAPI 3.1](https://jhonalexcastano.com/api/asistentes/v1/openapi.json) y configura autenticación HTTP Bearer con la clave de esa conexión.

Por ejemplo, en una integración propia que almacene la clave en su gestor de secretos, esta consulta de conciliación busca por referencia o factura y limita la respuesta a cinco movimientos.

```sh
curl --get 'https://jhonalexcastano.com/api/asistentes/v1/abonos' \
  --header "Authorization: Bearer $JAC_API_TOKEN" \
  --data-urlencode 'q=FACTURA-DE-EJEMPLO' \
  --data-urlencode 'limit=5'
```

Los resultados están en `datos`. Cuando `next_offset` es un número, úsalo como `offset` con los mismos filtros para pedir la página siguiente. Cada página contiene hasta 50 registros. Una lista vacía indica que la consulta se completó y no hubo coincidencias. Un error de la fuente se informa por separado.

## Consultas disponibles

| Área | Qué puedes consultar |
| --- | --- |
| Shows | Evento, empresario, municipio, venta, saldo y detalle de los abonos comerciales |
| Conciliación | Abonos importados y de ahorros, referencia, factura, recibo, estado y evento vinculado |
| Empresarios | Directorio y contacto comercial |
| Contratos | Empresa, fecha, precio y vínculo al evento |
| Prospectos | Festival, municipio, etapa y seguimiento |
| Agenda | Eventos del mes seleccionado en el calendario conectado de JAC |
| Asistencia | Marcaciones corregidas y estado actual de la jornada por empleado |
| Nómina | Directorio de personal, quincenas y liquidaciones de períodos cerrados |
| Itinerarios | Publicaciones y revisiones |
| Pases | Metadatos de los pases vigentes asignados al administrador que concede acceso |
| Alertas | Avisos generales dirigidos a esa cuenta |
| Gastos | Gastos de viaje, importes y estado de revisión |
| Fotografía | Catálogo de carpetas y archivos de la colección activa |
| Música | Títulos y secciones de las pistas publicadas |

Los importes se expresan en COP. La conciliación bancaria y la cartera comercial corresponden a dos registros de un mismo negocio y sumarlos puede duplicar un pago. El conector entrega datos de consulta. Las operaciones de edición y los archivos privados, incluidos los retratos de marcación, se gestionan dentro de JAC.
