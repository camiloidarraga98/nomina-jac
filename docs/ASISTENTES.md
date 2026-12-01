# Conectar un chatbot a JAC App

## Conectar usando solo la URL

1. En tu chatbot, agrega un **servidor MCP remoto**. Pega `https://jhonalexcastano.com/mcp`. Si te pregunta por el transporte, elige **Streamable HTTP**, y para la autenticación elige **OAuth**.
2. Pulsa **Conectar**. Se abrirá JAC. Inicia sesión con tu cuenta administradora si te lo pide.
3. Comprueba el dominio al que regresará la autorización, elige las áreas de lectura y la vigencia, y pulsa **Autorizar**. Volverás al chatbot y podrás consultar los datos autorizados.

Este recorrido funciona en clientes que admiten el registro automático de OAuth. Cada administrador puede revisar o revocar sus conexiones desde [Conexiones para asistentes](https://jhonalexcastano.com/integraciones/asistentes). La revocación también impide renovar el acceso.

## Si el chatbot pide credenciales manuales

En JAC, abre **Conexiones para asistentes → Configuración manual para API u OAuth**. Crea una conexión para ese chatbot y selecciona sus áreas y vigencia.

- **Clave API.** Si el cliente admite autenticación Bearer, selecciona **Clave API** en JAC. Copia el valor que aparece al crear la conexión al campo privado del cliente. Si pide encabezados, el nombre es `Authorization` y el valor es `Bearer ` seguido de la clave.
- **OAuth.** Copia la URL de retorno del cliente. En JAC selecciona **OAuth con PKCE**, registra esa URL exacta e introduce el ID emitido en la configuración OAuth del cliente. Usa un cliente público, con autenticación `none` y PKCE `S256`. Al conectar, inicia sesión en JAC y confirma las áreas. Cada nueva autorización sustituye los tokens anteriores de esa conexión.

El servidor publica el documento de recurso protegido en `/.well-known/oauth-protected-resource/mcp` y el de autorización en `/.well-known/oauth-authorization-server`. Este último anuncia el endpoint de registro dinámico (RFC 7591). El intercambio del código usa PKCE S256 tanto en clientes públicos como confidenciales. El token de acceso dura hasta una hora. Los clientes registrados con renovación pueden rotar su token dentro del plazo aprobado. Una nueva autorización de la misma conexión sustituye los tokens anteriores.

Si el chatbot hace las solicitudes directamente desde el navegador, registra su origen HTTPS en **Acceso directo desde un navegador**. Para OAuth se propone el origen de la URL de retorno. Cada conexión admite 120 consultas por minuto.

## Cancelar un evento desde el chatbot

Al conectar o volver a autorizar el MCP, selecciona **Shows y cartera comercial** para buscar el evento y activa **Acciones → Cancelar eventos del CRM**. Si usas una clave manual, selecciona esta acción al crear la conexión. La opción **Todas las áreas actuales** concede los permisos de lectura.

Por ejemplo, escribe «Quiero cancelar el show de [municipio] del [fecha]. Muéstrame el evento antes de confirmar». El chatbot consulta `jac_shows`, presenta el nombre y la fecha con `jac_preparar_cancelacion` y espera tu confirmación antes de ejecutar `jac_cancelar_evento`. Si la ficha cambia o pasan cinco minutos, vuelve a mostrarte los datos actuales. JAC registra el administrador y la conexión que hicieron la cancelación.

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

Los importes se expresan en COP. La conciliación bancaria y la cartera comercial corresponden a dos registros de un mismo negocio y sumarlos puede duplicar un pago. El conector permite consultas y ofrece la cancelación de eventos con autorización específica. Los archivos privados, incluidos los retratos de marcación, se gestionan dentro de JAC.
