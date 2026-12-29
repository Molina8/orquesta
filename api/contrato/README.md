# El contrato entre el motor y las apps

Un ejemplo JSON por cada respuesta y mensaje que usan las apps nativas. La **forma** es la real; los **datos son inventados** (el repositorio es público: nada de conversaciones, rutas ni nombres de verdad).

| Archivo | De dónde sale |
|---|---|
| `version.json`, `version-sin-entrar.json` | `GET /api/version`, con y sin haber entrado |
| `dispositivos-crear.json` | `POST /api/dispositivos` con `{ "password", "nombre" }` |
| `dispositivos.json` | `GET /api/dispositivos` (y lo que responde `DELETE /api/dispositivos/:id`) |
| `sesion.json` | `POST /api/sessions` |
| `sesiones-items.json` | `GET /api/sessions/:id/items?antes=<id>` |
| `sesiones-tarea.json` | `GET /api/sessions/:id/tarea?id=<tarea>&max=<caracteres>`: una tarea en segundo plano |
| `modelos.json`, `agentes.json` | `GET /api/models`, `GET /api/agentes` |
| `batutas.json`, `batutas-chat.json` | `GET /api/batutas`, `POST /api/batutas/:id/chat` |
| `traslados.json` | `GET /api/traslados`: qué proyectos hay y por dónde van, para llevar lo que falte a otra máquina |
| `traslados-carpeta.json` | `POST /api/traslados/carpeta` con `{ "ruta" }`: elige dónde van los proyectos y lleva ahí los que hizo o copió Orquesta; en `quedan`, los que no ha podido mover todavía |
| `traslados-paquete.json` | `POST /api/traslados` con `{ "proyecto" }` o `{ "sesion" }`, y lo que falta en el otro lado en `tiene` |
| `traslados-recibir.json` | `POST /api/traslados/:id/recibir`: con `sesion`, su identificador en vez de `como` |
| `error.json`, `ok.json` | Cualquier error, y las acciones que no devuelven nada |
| `ws/*.json` | Mensajes que manda `/ws`. `ws/state.json` es también `GET /api/state` (sin `t`), y el `update` de `ws/update.json`, `GET /api/actualizaciones` |

Se comprueban en los dos lados, así que si alguien cambia la forma falla un test:

- `server/test/contrato.test.ts`: el motor de verdad da todo lo que dice el ejemplo, con el mismo tipo. Que mande cosas de más no es un fallo: las apps ignoran lo que no conocen.
- `apple/Paquetes/OrquestaKit/Tests`: la app sabe leer cada ejemplo.

`apple/herramientas/motor-falso.mjs` sirve estos mismos archivos para probar las pantallas sin agentes.

El número de `contrato` (`CONTRATO` en `server/src/dispositivos.ts`) solo sube si algo deja de ser compatible con las apps ya instaladas.
