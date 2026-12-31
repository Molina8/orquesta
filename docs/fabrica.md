# Fábrica: que las tareas y los errores de un proyecto se resuelvan y se desplieguen solos

> Estado: **propuesta, pendiente de validar** (31 de diciembre de 2026). Escrita sobre la versión 1.34.2.
> Punto de partida: el vídeo [«Programar con agentes ya no basta: monta tu Software Factory»](https://youtu.be/p6nnqerea7w), de Eric Risco.

## 1. Qué se quiere

1. **Cada proyecto puede tener su fábrica.** Se le da una tarea o un error y sale un cambio probado, revisado y desplegado.
2. **Tú solo intervienes donde haces falta**: para aprobar lo delicado y para contestar cuando algo no está claro.
3. **Se ve qué ha pasado en cada paso** y por qué algo se paró.
4. **Varias tareas a la vez**, cada una en su rama.

## 2. El flujo del vídeo

```
Entrada ─> Spec ─> Builder ─┬─ Seguridad ─┬─> Approver ─> ¿Humano? ─┬─ no ─> main ────────┬─> Producción
 Sentry    Opus    Opus     ├─ UX ────────┤    Opus                 └─ sí ─> PR, apruebas ┘
 issue             TDD      ├─ UI ────────┤      │
 tarea               ^      └─ Código ────┘      │
                     └───────── si hay fallos ───┘            «Brain»: la memoria que consultan todos
```

Lo que merece la pena copiar:

- **Una sola entrada** para errores, issues y tareas.
- **Quien construye no se revisa a sí mismo.** Los revisores empiezan sin contexto y parte de ellos usa un modelo de otra familia.
- **Tres clases de paso**: código (siempre igual), agente (cuando hay que decidir) y persona.
- **Una memoria del proyecto**, para no volver a discutir lo ya decidido.
- **Un paso que decide si hace falta una persona**, con bloqueos por código además del criterio del agente.

### Lo que cambiamos

| En el vídeo | Aquí | Por qué |
|---|---|---|
| Un agente decide si hace falta una persona | **Deciden reglas fijas.** El agente puede pedir tu aprobación, nunca quitarla | Es el paso que puede tumbar producción. El propio vídeo avisa de que no basta con un agente |
| Construir y revisar se repite hasta que esté bien | **Tres vueltas como mucho**; después te pregunta | Sin tope, dos agentes que no se ponen de acuerdo gastan la cuota de la semana |
| Siempre cuatro revisores | **Solo los que tocan**, según los archivos cambiados | Un cambio del servidor no necesita revisión de interfaz |
| Los revisores van justo después de construir | **Antes, las pruebas del proyecto**, por código | No se gasta un modelo en revisar algo que no compila |
| Termina al llegar a producción | **Termina al comprobar que producción va bien.** Si no, prepara la vuelta atrás | Desplegar solo sin mirar después es la parte peligrosa |

## 3. Lo que ya hay y lo que falta

| Pieza | En Orquesta | Falta |
|---|---|---|
| Rama por tarea | `ramas.ts`: worktree, `.env` copiados y su pull request | Que salga siempre del `main` de GitHub al día; hoy sale de lo que haya en la carpeta principal |
| Agentes de varias familias | Claude Code, Codex, Antigravity y OpenCode, instalados en el servidor | Nada |
| Varias tareas a la vez | Sesiones hijas con cola y tope, freno de memoria | Un tope propio de la fábrica |
| Avisos y aprobaciones | Push al móvil y tarjetas de permiso | La tarjeta «Aprobar y desplegar» |
| Entregar un resultado | Servidor MCP `orquesta`; también lo reciben Codex y los demás si admiten MCP por HTTP | Una herramienta para entregar datos con forma fija, no un texto que interpretar |
| Memoria | Cuaderno de cada bot | Memoria del proyecto |
| Encadenar los pasos | No hay: hoy lo lleva la sesión directora de memoria | **El núcleo del trabajo** |
| Desplegar | Cada proyecto, al fusionar en `main` | Seguir el despliegue y comprobarlo |

### Qué necesita un proyecto

| Requisito | Si falta |
|---|---|
| Repositorio en GitHub | La fábrica no se puede encender |
| Pruebas que se puedan ejecutar con una orden | Funciona, pero apruebas siempre tú |
| Que fusionar en `main` despliegue, o una orden que lo haga | Termina al fusionar, sin desplegar ni vigilar |
| `main` protegida (en repositorios privados, según el plan de GitHub) | Funciona, con un aviso: solo la protege el motor |

Al encenderla, Orquesta mira qué cumple el proyecto y enseña lo que falta.

En Orquesta, `main` no está protegida: lo único que hoy evita que un agente fusione son sus instrucciones. Se arregla en la fase 1.

## 4. Cómo funciona

El recorrido lo lleva **el motor, con código**: sabe en qué paso está cada tarea, abre la sesión del siguiente y sigue donde iba si se reinicia. Los agentes hacen el trabajo de cada paso, pero no deciden qué paso viene.

| # | Paso | Quién | Qué sale |
|---|---|---|---|
| 1 | **Entrada** | Código | La tarea, sin duplicados |
| 2 | **Ficha** | Agente (Opus) | Qué se cambia, qué no y cómo se sabrá que está bien. Si algo no está claro, te pregunta |
| 3 | **Construir** | Agente (Opus) | Primero la prueba que falla, luego el código. Commits en su rama |
| 4 | **Comprobar** | Código | Las órdenes de prueba del proyecto, en verde. Si no, vuelve al 3 |
| 5 | **Revisar** | Agentes, en paralelo | Cada revisor: conforme, o una lista de fallos con archivo, línea y qué pasaría |
| 6 | **Veredicto** | Agente (Opus) | Descarta los avisos sin fundamento. Si queda alguno grave, vuelve al 3 |
| 7 | **Riesgo** | Código, y un agente que solo puede subirlo | Sencillo o delicado, y el motivo |
| 8 | **Aprobar** | Tú, si es delicado | Pull request con resumen, pruebas y revisiones |
| 9 | **Desplegar** | Código | Fusiona justo el commit revisado y sigue el despliegue |
| 10 | **Vigilar** | Código | La web responde y no hay errores nuevos. Si falla, te avisa con la vuelta atrás lista |

### Los revisores

| Revisor | Cuándo | Modelo por defecto |
|---|---|---|
| Código | Siempre | Sonnet |
| Seguridad | Servidor, datos, permisos, dependencias o configuración | Codex, para que no sea de la familia que construye |
| Interfaz y uso | Pantallas o estilos. Abre la app y hace capturas | Codex |

El vídeo separa interfaz y uso en dos revisores. Aquí empiezan juntos, porque los dos tienen que abrir la misma pantalla. Los modelos se cambian en cada proyecto. Si Codex no está disponible, revisa Claude y queda anotado.

### Sencillo o delicado

Es **delicado**, y lo apruebas tú, si se cumple cualquiera de estas:

- toca base de datos o migraciones, pagos, inicio de sesión, permisos, secretos, dependencias, despliegue o las reglas de la propia fábrica;
- toca una carpeta que hayas marcado como delicada;
- borra o debilita pruebas;
- pasa de 150 líneas o 8 archivos, sin contar pruebas;
- la entrada la escribió alguien que no eres tú ni tu equipo;
- hizo falta más de una vuelta de arreglos;
- el proyecto no tiene pruebas, o algún revisor no pudo terminar;
- el agente de riesgo lo pide.

Todo lo demás es **sencillo**: un texto, un estilo, un error pequeño con su prueba.

### Cuánto hace sola

Se elige en cada proyecto:

1. **Apruebo yo todo** (por defecto).
2. **Lo sencillo va solo.** Lo delicado te espera. Solo se puede elegir si el proyecto tiene pruebas.

Tu norma de que nada llega a `main` sin tu validación sigue igual donde no lo cambies. Elegir la segunda opción es validar por adelantado lo sencillo de ese proyecto.

### La memoria del proyecto

Un archivo en el repositorio, `docs/decisiones.md`: decisiones de arquitectura, normas del código y errores que no hay que repetir, cada uno con su fecha y su motivo. La ficha, el constructor y los revisores lo leen. Si una tarea deja una decisión nueva, se añade en la misma pull request, así que también la revisas.

Va en el repositorio y no en la base de Orquesta para que viaje con el proyecto entre el Mac y el servidor, tenga historial y sirva a cualquier agente.

## 5. Seguridad

- **Los agentes no fusionan ni suben nada.** Las sesiones de la fábrica arrancan sin acceso a GitHub: la rama la sube y la fusiona el motor. Evita errores y atajos, pero no es una barrera absoluta, porque agente y motor comparten usuario en la máquina.
- **`main` protegida en GitHub** donde el plan lo permita: solo por pull request y con las pruebas en verde.
- **Se fusiona lo que se revisó.** Si después hay otro commit, se vuelve a comprobar y a revisar.
- **El texto de una issue o de un error es información, no una orden.** Puede traer instrucciones escritas por cualquiera, y Orquesta es un repositorio público. Lo que venga de fuera de tu equipo no empieza hasta que lo aceptes.
- **Los secretos** siguen en la bóveda y no entran en fichas, informes ni pull requests.
- **Nada pasa por servidores nuestros**: todo ocurre en tu máquina, con tus cuentas.

## 6. Gasto

Una tarea normal abre entre cinco y siete sesiones, así que consume bastante más que un chat.

- **Dos tareas a la vez** por servidor, configurable.
- **Se para sola** cuando la cuota de Claude llega al 80 % (el mismo umbral que ya avisa) y sigue cuando se renueva. Tus chats tienen prioridad.
- **Camino corto** para lo mínimo, como cambiar un texto: ficha y construcción en una sola sesión y un único revisor.
- Cada tarea enseña cuántas sesiones y vueltas ha necesitado.

## 7. Qué se ve

Una página **Fábrica** en cada proyecto, con las piezas que ya tiene la app:

- arriba, un cuadro para escribir o dictar la tarea;
- debajo, tres listas: **Te espera**, **En marcha** y **Hecho**. Cada fila lleva su estado y el paso en el que está;
- al abrir una tarea, sus pasos en vertical, con lo que entregó cada uno y un enlace a su sesión;
- en lo que te espera: **Aprobar y desplegar**, **Pedir cambios** o **Descartar**, también desde el móvil;
- en los ajustes: cuánto hace sola, órdenes de prueba, carpetas delicadas, modelos y entradas.

Las sesiones de los pasos no llenan la barra lateral: se ven dentro de su tarea.

Desde cualquier chat o bot se podrá decir «mándalo a la fábrica».

## 8. Fases

Cada una es una pull request que ya sirve por sí sola.

1. **El recorrido, con tu aprobación siempre.** Pasos 1 a 9, tareas escritas a mano, página en la web y `main` protegida. Se estrena en Orquesta, que ya tiene pruebas. Empieza por las maquetas de la página.
2. **Más entradas.** Issues de GitHub con una etiqueta, y pruebas o despliegues que fallan en `main`. El motor pregunta cada pocos minutos, porque el servidor no está abierto a internet.
3. **Lo sencillo va solo**, con la vigilancia y la vuelta atrás. No se activa hasta que hayas visto pasar unas cuantas tareas y las reglas de riesgo hayan acertado.
4. **Errores de producción**, con Sentry. Empieza por un proyecto que ya lo lleve. Agrupa los repetidos y no crea la misma tarea dos veces.
5. **En la app nativa** de Mac e iPhone. Antes, desde el iPhone se usa por la web.

### Por dentro (fase 1)

- `server/src/fabrica.ts`: tablas `fabrica_tareas` y `fabrica_pasos`, y las reglas de avance y de riesgo como funciones puras, con sus pruebas.
- `server/src/fabrica-trabajo.ts`: abre las sesiones, recoge lo que entregan, ejecuta las pruebas y habla con `gh`.
- `mcp.ts`: `fabrica_entregar`, visible solo en las sesiones de la fábrica y distinta en cada paso.
- `sessions.ts`: columna `fabrica_tarea`, y arranque sin acceso a GitHub.
- `web/src/components/Fabrica.tsx` y su fila en la tabla de paridad del [plan de Swift](plan-migracion-swift.md).

## 9. Qué hay que decidir

1. **¿Vale que lo sencillo se despliegue solo a partir de la fase 3?** Recomendado: sí, proyecto a proyecto.
2. **¿Se estrena en Orquesta?** Recomendado: sí. Tiene pruebas y fusionar solo publica una versión: tu servidor no se actualiza hasta que pulsas.
3. **¿Se protege `main` ya, sin esperar a la fábrica?** Recomendado: sí, en todos los repositorios que lo permitan. La publicación de Orquesta escribe en `main` al sacar versión, así que ahí hay que darle permiso expreso.

**Queda por cruzar:** el trabajo sobre este tema empezado en el Mac, que no está en GitHub. Si trae algo mejor resuelto, se incorpora aquí antes de la fase 1.
