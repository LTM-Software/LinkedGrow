# Observaciones para OpenOutbound

Para probar ambos forks juntos, usá la [guía de Docker del fork de OpenOutbound](https://github.com/LTM-Software/openoutbound/blob/integration/local-sdr/docs/guides/linkedgrow.md). El agente de prueba está pausado y las cuentas están desconectadas.

## Contrato de lectura

`GET /api/internal/observations` solo funciona en la edición autohospedada. Requiere el encabezado `Authorization: Bearer <token>`. La app lee estas variables al arrancar.

| Variable | Valor |
| --- | --- |
| `SDR_EXPORT_TOKEN` | 32 bytes aleatorios en 64 caracteres hexadecimales minúsculos. Se puede generar con `openssl rand -hex 32`. |
| `SDR_WORKSPACE_ID` | Identificador del espacio autorizado. |
| `SDR_AGENT_ID` | Identificador del agente en modo de observación de ese espacio. |

El cliente no puede seleccionar otro agente ni otro espacio. Los filtros de espacio se aplican tanto a los prospectos como al agente. La respuesta tiene `version: 1`, `items` y `more`. Cada elemento incluye los datos del contacto, el puntaje, la evidencia y el estado de exclusión. No incluye contraseñas, mensajes privados ni sesiones del navegador. Se marca `blocked` si LinkedGrow rechazó o excluyó al contacto o si ya salió de las etapas `found` y `queued`.

Pedí de 1 a 200 filas con `limit` (100 por defecto). Cuando `more` sea verdadero, usá el `updated` del último elemento en segundos UTC como `after` y su `id` como segundo parámetro. El orden ascendente por ambos campos conserva los empates. Al comenzar otro recorrido, volvé al inicio para detectar bajas y cambios del mismo segundo. La ruta no ofrece una instantánea transaccional entre páginas.

Los errores devuelven 400 con parámetros inválidos, 401 con una credencial incorrecta, 404 si la ruta está deshabilitada, 409 si el agente no cumple el alcance, 429 al superar el límite local y 500 si falla la base. No publiques la ruta en internet. Tratá el token como una credencial de lectura de datos personales y usá una red privada.

La imagen de fixtures contiene las altas sintéticas y se construye con el destino `local-fixtures` de `docker/Dockerfile.app`. Solo acepta el nombre de base del proyecto de demostración. La aplicación normal no ejecuta esas altas.
