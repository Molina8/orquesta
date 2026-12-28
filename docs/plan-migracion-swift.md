# Plan de migración de Orquesta a Swift nativo (macOS + iOS)

> Estado: **en marcha**. Describe cómo pasar Orquesta, hoy una web React (PWA) metida en una ventana Tauri, a apps **nativas en Swift** para **macOS e iOS**, sin perder ninguna función y aprovechando lo que da lo nativo. El código está en [`apple/`](../apple/README.md).
>
> Escrito para la versión 1.14.1 y **puesto al día con la 1.28.0** (22 de diciembre de 2026). La tabla de paridad (§4) lleva el estado de cada función: es la lista de lo que falta.

---

## 0. Resumen en un minuto

1. **Orquesta tiene dos mitades**, y no conviene migrarlas a la vez:
   - **El motor** (`server/`, unas 7 000 líneas de TypeScript): maneja tmux, Claude Code, los agentes ACP, git, la base de datos, el MCP, los avisos, la bóveda…
   - **La cara** (`web/` + `desktop/`, unas 6 800 líneas de React, 1 200 de CSS y 800 de Rust): lo que ves y tocas.
2. **Lo que pides (velocidad, diseño elegante, sensación nativa) está casi todo en la cara.** El motor no es lo que hace lenta la app: lo lento es el webview, el arranque de la PWA, el teclado de iOS en Safari y las limitaciones de la web en el iPhone (micro, avisos, segundo plano).
3. **El motor se queda en el mini PC Linux.** Es donde viven tus sesiones y no se muda. «Solo macOS e iOS» se refiere a las **apps** (lo que tocas); el motor sigue siendo un servicio en Linux al que las apps llegan por Tailscale, como hoy.
4. **Propuesta: migración por fases, siempre con la app actual funcionando al lado.**
   - **Fase 1-4: apps nativas SwiftUI** (iPhone y Mac, con iPad casi gratis) que hablan con el **motor del mini PC Linux**. Al terminar, tienes ya toda la experiencia nativa.
   - **Fase 5 (opcional): el Mac mini como segunda máquina.** El motor TypeScript se hace portable (Linux y macOS) para que el Mac mini pueda llevar su propia Orquesta, un servidor más de la lista de la app. El mini PC Linux no cambia.
   - **Fase 6 (con punto de decisión, probablemente no): reescribir el motor en Swift.** Tendría que funcionar en Linux, y eso le quita casi todas sus ventajas (§8). La recomendación es **mantener el motor en TypeScript**.
5. **Nada se apaga hasta que lo nuevo hace todo lo de antes.** Hay una tabla de paridad (§4) que se va marcando, y la web sigue servida por el motor hasta que la retires tú.
6. **Lo que se gana con lo nativo** (§5): permitir o denegar un permiso **desde el propio aviso**, actividad en vivo en la Isla Dinámica, widgets, Siri y Atajos, compartir desde cualquier app a una sesión, dictado con texto en vivo en el propio iPhone, Handoff entre iPhone y Mac, barra de menús en el Mac, varias ventanas, Quick Look, terminal nativa y un diseño con Liquid Glass.
7. **El Apple Developer Program** (99 €/año) hace falta para los avisos push nativos, TestFlight y repartir la app de Mac firmada. **Para desarrollar y usar la app no**: en el Mac basta con la firma local y en el iPhone, con tu Apple ID gratuito desde Xcode (caduca a los 7 días y se vuelve a instalar).
8. **Cada servidor es independiente** (decidido en la PR #30): la lista de servidores vive en tu dispositivo y la app se conecta **directamente** a cada uno. Ninguno hace de intermediario de otro.

---

## 1. Punto de partida: qué es Orquesta hoy

```
 iPhone (PWA en Safari)  ─┐
 Mac / Windows (Tauri) ───┼──  Tailscale (https)  ──►  Motor Node en el mini PC Linux (127.0.0.1:18110)
 Navegador ───────────────┘                               ├─ tmux + Claude Code (hooks, transcript, statusline)
                                                          ├─ Agentes ACP (Codex, Antigravity, OpenCode)
                                                          ├─ SQLite, bóveda cifrada, config
                                                          ├─ MCP para las sesiones (orquestación, secretos…)
                                                          ├─ Web Push (VAPID), monitor, rutinas, batutas
                                                          ├─ Puerta externa OAuth + MCP (agente personal)
                                                          └─ Vista previa web (puerto 18111)
 Cada servidor tiene su propio motor, con lo mismo. La app de escritorio (y las nativas) se conectan directamente a
 cada uno: por su dirección de Tailscale o, en el escritorio, por un túnel SSH con las claves de tu ordenador.
```

| Pieza | Dónde | Tamaño | Qué hace |
|---|---|---|---|
| Motor | `server/src/*.ts` | ~7 000 líneas, 41 archivos | API HTTP, 2 WebSocket (`/ws` en vivo, `/pty` terminal), tmux, ACP, MCP, SQLite, push, OAuth |
| Cara web | `web/src` | ~6 800 líneas + 1 200 de CSS | React 19 + Vite; PWA con service worker |
| Escritorio | `desktop/src-tauri` | ~800 líneas de Rust | Ventana Tauri 2: **lista de servidores propia, túneles SSH e instalación en un servidor vacío**, bandeja, atajo global `Ctrl+Alt+O`, menú, notificaciones, autoactualización |
| Tests | `server/test`, `web/test` | ~2 800 líneas | `node:test`, agente ACP falso |

### 1.1 Cómo habla la cara con el motor (el contrato)

Es lo más importante del plan: **las apps nativas solo necesitan hablar este mismo idioma.**

- **Acceso:** la web, con el formulario `POST /login` → cookie `orq` (HttpOnly). Las apps nativas, con `POST /api/dispositivos` → token propio, que va en `Authorization: Bearer` (§7). Sin una de las dos cosas, `/api/*` devuelve 401 y los WebSocket no se abren.
- **API REST** (`/api/...`), unas 80 rutas. Agrupadas:
  - *Estado:* `version`, `state`, `system`, `server`, `server/procesos`, `models`, `agentes`, `conectores`, `commands`, `ports`.
  - *Proyectos:* `projects` (crear/editar/borrar), `dirs`.
  - *Sesiones:* `sessions` (crear), `DELETE sessions/:id` (borrar de verdad), `sessions/:id/{items,mensajes,send,queue,stop,decide,kill,resume,archive,unarchive,seen,mode,model,rename,sort,pin,start,context,tarea,rama,cambiar,parent,convertir,descongelar}`, `adopt`.
  - *Archivos y git:* `tree`, `file`, `text`, `find`, `git`, `diff`, `upload`.
  - *Historial:* `history`, `search`, `transcript`, `timeline` (Partitura), `brief` (parte).
  - *Batutas (bots):* `batutas`, `batutas/:id/{chat,permisos,colocar,notas,skills}`, `batutas/tareas/...` (sus rutinas; `/lanzar`).
  - *Rutinas:* `recipes`, `recipes/:id/run`, `schedules`, `parte`.
  - *Máquina:* `limits`, `gestor` (gestor de memoria), `panic`, `brake`, `sleep-idle`, `avisos`, `actualizaciones`, `actualizaciones/instalar`.
  - *Cuentas y secretos:* `dispositivos` (los que entran con token), `proveedores/:id(/probar)`, `boveda`, `externo` (agente personal), `externo/decidir`, `externo/revocar`.
  - *Otros servidores:* `servidores` y `/srv/<id>/...` (reenvío por medio de este servidor). Solo lo usa la web en el móvil y en el navegador, que no pueden hacer otra cosa. **Las apps nativas no lo usan**: van directas a cada servidor.
  - *Avisos:* `push/key`, `push/subscribe`, `push/unsubscribe`, `push/test`.
  - *Voz:* `voz` (GET: disponible; POST: audio → texto con faster-whisper).
- **WebSocket `/ws`** (en vivo). Del motor llegan: `state`, `projects`, `sessions`, `snapshot`, `items`, `borrador`, `batutas`, `system`, `cuotas`, `gasto`, `update`, `notice`, `externo`, `pong`. La cara manda: `sub` (qué sesiones mirar), `view` (cuál está a la vista, para no avisar de lo que ya ves), `zona` (la zona horaria del dispositivo: es la de las rutinas), `ping`.
- **WebSocket `/pty`** (terminal): bytes en crudo; el tamaño va como `\u0000{"cols":..,"rows":..}`. Parámetros `session`, `project` o `login` (inicio de sesión de un agente).
- **Rutas internas** de los agentes (`/hooks/<token>`, `/mcp/<token>`, `/statusline/<token>`): no las usa la cara; no cambian.

### 1.2 Lo que hoy duele por ser web

Sacado del propio código:

- `web/src/micro.ts`: iOS **no recuerda el permiso de micro** en las apps de la pantalla de inicio; hay que dejar el micro abierto un minuto y se ve el punto naranja.
- `web/src/push.ts`: en el iPhone **solo hay avisos si la PWA está instalada**, y no se puede responder desde el aviso.
- `web/src/drafts.ts` y `outbox.ts`: borradores en `localStorage` y apaños con `pagehide`/`visibilitychange` para no perder lo escrito cuando iOS congela la página.
- Teclado, zonas seguras (`--safe-b`), gestos (`Swipe.tsx`) y scroll hechos a mano para que parezcan nativos.
- Tauri en el Mac: es un webview con menú; Ctrl+Alt+O, bandeja y badge son parches sobre la web.

---

## 2. Objetivos y reglas del juego

**Objetivos**

1. Apps **nativas** para **iPhone y Mac** (iPad incluido sin coste extra) con todas las funciones de hoy.
2. Más **rápidas** (arranque inmediato, chats largos fluidos, sin recargas) y más **bonitas** (diseño propio sobre SwiftUI y Liquid Glass).
3. Aprovechar lo que la web no puede: avisos con acciones, Isla Dinámica, widgets, Siri, compartir, Handoff, barra de menús.
4. **El motor sigue en el mini PC Linux**, sin interrupciones. Si se quiere, el Mac mini puede ser una segunda Orquesta (fase 5).

**Reglas** (las de siempre en este repositorio)

- **TDD**: primero el test que falla. En Swift, con *Swift Testing* (`@Test`, `#expect`).
- **Rama propia y pull request** por cada paso; a `main` solo lo que valides. Rama principal `main`.
- **Servidores independientes.** La app se conecta directamente a cada uno; nunca a uno por medio de otro.
- **Privacidad: sin servidor central.** Nada pasa por servidores nuestros; los avisos salen de *tu* máquina directamente a Apple.
- **Antigravity, solo por ACP** (o headless): el motor en Swift lo seguirá tratando igual, nunca por su terminal.
- **Paridad antes que apagar**: nada de lo de ahora se retira hasta que la tabla del §4 esté en verde.
- **Diseño sobre lo real**: el sistema de diseño parte de los colores, la tipografía (Jost para la marca) y los muñecos actuales, no de un estilo inventado. Desde la 1.27, el color solo dice estados: amarillo trabaja, azul te necesita, verde listo, rojo fallo. Lo demás va en grises: sin tarjetas de colores, halos, emojis ni títulos en mayúsculas.

---

## 3. Decisión de arquitectura

### 3.1 Opciones consideradas

| Opción | Qué es | A favor | En contra |
|---|---|---|---|
| **A. Solo la cara en Swift** | Apps SwiftUI contra el motor TypeScript actual | Riesgo bajo; todo lo visible mejora pronto; el motor ya está probado | El motor sigue en Node |
| **B. Todo en Swift de golpe** | Reescribir motor y cara a la vez | Un solo lenguaje desde el principio | Meses sin nada usable; dos fuentes de fallos a la vez; se pierde la red de seguridad |
| **C. Por fases: A, luego el motor portable, y el motor en Swift solo si compensa** | A + motor que también corre en macOS + reescritura opcional | Siempre hay algo funcionando; cada fase se puede parar y ya ha valido la pena | Durante un tiempo conviven TypeScript y Swift |

**Recomendación: C, con el motor en TypeScript en el mini PC Linux.** La ganancia que buscas (velocidad percibida y diseño) llega entera con la cara nativa. Como el motor tiene que seguir en Linux, reescribirlo en Swift pierde lo que lo hacía interesante (Llavero, `launchd`, métricas de macOS, una sola app en el Mac). Además, no haría que los agentes fueran más rápidos: ellos son el cuello de botella, no Node.

### 3.1 bis. Qué implica que el motor se quede en Linux

- **Para las apps, nada.** Hablan con el motor por HTTP y WebSocket a través de Tailscale, como la web de hoy. Les da igual en qué sistema corra.
- **Avisos nativos (APNs), Live Activities y acciones desde el aviso: funcionan igual.** El motor de Linux habla directamente con Apple por HTTP/2 con tu clave `.p8`; no hace falta ningún Mac en medio.
- **El dictado en el dispositivo** (iPhone/Mac) no depende del motor. El faster-whisper del mini PC se queda como alternativa.
- **No hay mudanza de datos**: `~/.orquesta`, los proyectos y las sesiones de tmux siguen donde están.
- **Las actualizaciones del motor** siguen igual (`git pull` + `systemctl --user restart`, botón «Actualizar ahora»).
- **El Mac mini no es imprescindible para usar Orquesta.** Sí lo es para *desarrollar* las apps (Xcode solo existe en macOS) y puede ser, si quieres, una segunda Orquesta.

### 3.2 Arquitectura final

```
┌───────────────────────────── Paquete Swift «OrquestaKit» (compartido) ─────────────────────────────┐
│ Modelos Codable (Proyecto, Sesión, Item, Pendiente, Batuta…) · Cliente API · Conexión en vivo (/ws) │
│ Terminal (/pty) · Borradores y bandeja de salida (offline) · Llavero · Sistema de diseño (OrquestaUI) │
└──────────────────────────────────────────────────────────────────────────────────────────────────────┘
        ▲                ▲                 ▲                 ▲                  ▲
   App iOS/iPadOS    App macOS        Widgets y         App Intents       Extensión de
   (SwiftUI)         (SwiftUI+AppKit)  Live Activities   (Siri, Atajos)    compartir / avisos

                 │  Tailscale (https / wss), directo a cada servidor
      ┌──────────┴───────────┬────────────────────────────┐
      ▼                      ▼                            ▼
 Motor TypeScript       Motor de otro            Opcional (fase 5): el Mac mini
 en el mini PC Linux    servidor Linux           con su propia Orquesta
 (systemd, como hoy)
```

La lista de servidores vive en el dispositivo (`Servidores.swift`) y la credencial de cada uno, en su Llavero. Los servidores no saben unos de otros.

- **Un proyecto Xcode** que genera **XcodeGen** desde `apple/project.yml` (el `.xcodeproj` no se guarda en el repositorio), con:
  - `OrquestaKit` (Swift Package local): todo lo que no es pantalla. Se prueba con `swift test` sin simulador.
  - `OrquestaUI` (Swift Package local): sistema de diseño (colores, tipografía, componentes, muñecos).
  - Destinos: `Orquesta-iOS` y `Orquesta-macOS` (hechos) y, en sus fases, `OrquestaWidgets`, `OrquestaShare` (extensión de compartir), `OrquestaNotificaciones` (extensión de servicio de avisos), `OrquestaIntents`.
  - Cliente y motor no comparten lenguaje, así que la sincronía se garantiza con los ejemplos del contrato probados en los dos lados (§7).
- **Mínimos: iOS 26 y macOS 26.** Dan Liquid Glass, `SpeechAnalyzer` (dictado en el dispositivo), Foundation Models (IA local de Apple) y lo último de SwiftUI. El Mac mini nuevo y tu iPhone ya los cumplen.
- **Swift 6** con concurrencia estricta: la conexión en vivo es un `actor`; el estado de pantalla, `@Observable` en el `MainActor`.

### 3.3 Estructura en el repositorio

```
apple/
  project.yml                  # XcodeGen
  Paquetes/OrquestaKit/        # modelos, API, /ws, /pty, offline, llavero
  Paquetes/OrquestaUI/         # diseño
  App/Compartido/              # pantallas comunes iOS/macOS
  App/iOS/  App/macOS/
  Extensiones/Widgets/ Share/ Avisos/ Intents/
  Tests/                       # Swift Testing + UI tests
api/
  contrato/                    # un ejemplo JSON por ruta y mensaje, con la forma real y datos inventados
server/  web/  desktop/        # lo de ahora, sin tocar hasta su fase
```

---

## 4. Inventario de funciones y su equivalente nativo (tabla de paridad)

Esta tabla es la lista de comprobación: **cada fila debe estar hecha** antes de dejar de usar la web. Columna «Fase» = cuándo se hace (§8). Columna «Estado»:

- **Hecho**: está en la app nativa y con pruebas, o visto en las capturas de la CI.
- **En marcha**: hay una parte; se dice qué falta.
- Pendiente: solo está en la web.

### 4.1 Acceso, servidores y estado general

| Hoy (web) | Archivo actual | En nativo | Fase | Estado |
|---|---|---|---|---|
| Login con contraseña y cookie | `login.html`, `config.ts` | Pantalla de alta del servidor (URL de Tailscale + contraseña) → **token por dispositivo** guardado en el **Llavero**; revocable desde Ajustes | 1 | Hecho |
| Dispositivos con acceso: ver cuáles hay, cuándo entraron por última vez y quitarles el acceso | — (nuevo, `dispositivos.ts`) | Ajustes › Dispositivos | 1 | Hecho |
| Tus servidores, cada uno por su cuenta (PR #30): la lista vive en el dispositivo, conexión directa por dirección o, en el escritorio, por SSH (instala Orquesta si el servidor está vacío) | `Servidores.tsx`, `desktop/src-tauri/src/{servidores,ssh}.rs` | Lista propia de la app, con el token de cada servidor en el Llavero. **Directa a cada uno, nunca por `/srv/<id>`**. Por SSH solo en el Mac (el iPhone no tiene `ssh`: allí, Tailscale) | 1 / 2 | **En marcha**: por dirección, hecho; falta por SSH en el Mac |
| Conexión en vivo con reconexión y `ping` | `store.ts` | `actor ConexionEnVivo` con `URLSessionWebSocketTask`, reconexión con espera creciente, reanudación al volver a primer plano y al cambiar de red (`NWPathMonitor`) | 1 | **En marcha**: reconecta sola y al volver a la app; falta reaccionar al cambio de red al instante |
| Zona horaria del dispositivo para las rutinas (PR #31) | `store.ts › sendZona`, `zona.ts` | Se manda al conectar y al cambiar de zona | 1 | **En marcha**: se manda al conectar; falta al cambiar de zona |
| Avisos en pantalla (toasts) y `notice` | `store.ts`, `ui.tsx` | Banners nativos dentro de la app | 1 | **En marcha**: solo los errores y los avisos del motor |
| Versión y «hay actualización» del motor | `Servidor.tsx › Version` | Ajustes › Acerca de, con botón «Actualizar ahora» del motor | 3 | Pendiente |

### 4.2 Proyectos y sesiones

| Hoy | Archivo | En nativo | Fase | Estado |
|---|---|---|---|---|
| Barra lateral en árbol (proyectos → sesiones → hijas), estados, color e icono | `Sidebar.tsx` | `NavigationSplitView` con `List` jerárquica (`OutlineGroup` en Mac), badges de estado animados | 1 | Hecho |
| Arrastrar para ordenar y mover sesiones de proyecto | `Sidebar.tsx` (`sort`) | `.draggable` / `.dropDestination` nativos | 2 | Pendiente |
| Fijar, renombrar, archivar, matar, reanudar, borrar | `Sidebar.tsx`, menús | Menús contextuales y *swipe actions* nativos | 1 | Hecho (con menús; sin gestos de deslizar) |
| Ordenar por manual, reciente o prioridad; ver por proyectos o por estado | `Sidebar.tsx` | Menú y control segmentado, como ahora | 1 | Hecho |
| Chats sueltos, sin proyecto, y «Convertir en proyecto…» (PR #28) | `App.tsx`, `projects.ts` | Grupo «Chats» al final de la lista y opción al crear una sesión | 1 | **En marcha**: crear y ver; falta convertir |
| Enlazar o soltar la directora a mano (PR #26) | `CambiarAgente.tsx`, `sessions/:id/parent` | Menú de la sesión | 2 | Pendiente |
| Sesión congelada por el gestor de memoria: verlo y «Descongelar» (PR #15) | `Composer.tsx` | Aviso sobre el composer | 1 | Hecho |
| Crear/editar proyecto (carpeta, icono, color) | `ProjectDialog.tsx` | Hoja nativa con explorador de carpetas del servidor (`/api/dirs`) | 1 | Pendiente |
| Nueva sesión (agente, proveedor, modelo, esfuerzo, modo, rama propia) | `App.tsx › NewSession` | Formulario nativo; en Mac, ventana o pestaña nueva | 1 | **En marcha**: proyecto, título, agente, modelo y razonamiento de Claude, permisos, adjuntos y encargo; falta el proveedor y el modelo de los demás agentes |
| Cambiar de agente en una sesión (relevo, previsualización, modo reciente/limpio) | `CambiarAgente.tsx` | Hoja nativa con la vista previa del relevo | 2 | Pendiente |
| Al cambiar de agente, las hijas siguen enlazadas y se puede migrarlas también (PR #26) | `CambiarAgente.tsx`, `traspaso.ts` | Casilla en la misma hoja | 2 | Pendiente |
| Sesiones en cola, cupo, «empezar ya» | `sessions.ts`, `Sidebar.tsx` | Igual | 1 | Hecho |
| Vista dividida (varias sesiones a la vez en escritorio) | `App.tsx › split` | En Mac: **varias ventanas** reales (`WindowGroup(for: Sesion.ID)`) y división dentro de una ventana; en iPad: Split View | 2 | **Hecho en el Mac**: las que quieras en la misma ventana, arrastrándolas de la lista a cualquier lado de un chat y tirando de los bordes, como en Visual Studio Code (la web sigue en cuatro). Faltan las ventanas sueltas y el iPad |
| Modo «código» / modo «bot» (batutas) | `Batutas.tsx › ModoSwitch` | En iPhone, `TabView` (Sesiones · Bots · Ajustes); en Mac, sección de la barra lateral | 2 | Hecho |

### 4.3 Chat

| Hoy | Archivo | En nativo | Fase | Estado |
|---|---|---|---|---|
| Chat limpio: tú, el agente, pasos plegados, eventos, hijas, informes, relevo, tareas en segundo plano | `Chat.tsx`, `util.ts` | Vista de chat propia: `ScrollView` + `LazyVStack` con identidades estables; si un chat muy largo no va fluido, `UICollectionView`/`NSCollectionView` por debajo. Agrupación de pasos en `OrquestaKit` (portada de `util.ts`, con sus tests) | 1 | Hecho |
| Carga por tramos (`snapshot`/`items`) y «mensajes anteriores» | `Chat.tsx › Anterior` | Igual, con precarga al acercarse al principio | 1 | **En marcha**: con un botón; falta la precarga al acercarse |
| Markdown con código, tablas, enlaces | `Markdown.tsx` (marked + DOMPurify) | Parser **swift-markdown** (de Apple) + render propio en SwiftUI; resaltado de código nativo. Sin HTML: no hace falta sanear | 1 | **En marcha**: falta colorear el código |
| Enlaces a archivos y a la vista previa | `enlaces.ts` | Abren el panel de archivos o la vista previa; los de internet, en Safari | 1 | **Hecho en el Mac**: los archivos y las webs del servidor se abren en su panel. En el iPhone, solo los de internet |
| Medios (imágenes, vídeo, PDF) | `Media.tsx` | Imagen con zoom, `VideoPlayer` (AVKit), PDFKit, **Quick Look** | 2 | **En marcha**: se ven las imágenes del chat; faltan zoom, vídeo y PDF |
| Minimapa de turnos | `Chat.tsx › MiniMap` | Barra de desplazamiento con marcas por turno | 3 | Pendiente |
| Barra de tareas (todo-list del agente) | `Chat.tsx › TaskBar` | Igual, más una **Live Activity** (§5) | 1 / 4 | Hecho |
| Indicador de contexto y uso de Claude | `ContextPop.tsx`, `StatusBar.tsx` | Indicador circular nativo; detalle en *popover* | 2 | **En marcha**: el uso y la máquina, en la barra de abajo del Mac, y el contexto de cada sesión en el cuadro de escribir; falta su detalle |
| Borrador que el agente está escribiendo (texto en vivo) | `Chat.tsx › Borrador` | Igual, con animación de aparición suave | 1 | **En marcha**: se ve en vivo; falta el desvelado palabra a palabra |
| Tareas en segundo plano: cuáles siguen y lo que llevan escrito (PR #3) | `Chat.tsx › TareasFondo` | Fila plegable con su salida | 2 | **En marcha**: se ven cuáles son; falta su salida |
| Relevo y conversación anterior tras cambiar de agente | `Chat.tsx › RelevoCard`, `Anterior` | Igual, plegados | 2 | Pendiente |
| Descargar y compartir los archivos que pasa un agente (PR #24) | `Media.tsx`, `descargar.ts` | `ShareLink` y Quick Look | 2 | Pendiente |

### 4.4 Escribir y enviar

| Hoy | Archivo | En nativo | Fase | Estado |
|---|---|---|---|---|
| Composer: texto, enviar ahora / a la cola / parar y enviar, atajos (Intro, Alt, Cmd) | `Composer.tsx` | `TextEditor` propio; en Mac, Intro / ⌥Intro / ⌘Intro; en iPhone, menú del botón de enviar | 1 | Hecho |
| Autocompletar `/órdenes` y `@archivos` | `Composer.tsx` (`/api/commands`, `/api/find`) | Sugerencias nativas sobre el teclado | 2 | Pendiente |
| Adjuntar archivos e imágenes | `Composer.tsx`, `/api/upload` | `PhotosPicker`, `fileImporter`, **arrastrar y soltar** y pegar imágenes; subida en segundo plano | 1 | **En marcha**: con el botón, pegando y arrastrando, en el chat y en la sesión nueva; falta que siga subiendo con la app cerrada |
| Borradores por sesión que sobreviven a todo | `drafts.ts` | Guardado local (SwiftData o archivo) al instante, sin trucos de `pagehide` | 1 | Hecho |
| Bandeja «Enviando…» | `outbox.ts` | Cola persistente: si no hay red, sale al volver (`URLSession` en segundo plano) | 1 | **En marcha**: se ve lo enviado; falta guardar lo escrito sin conexión para enviarlo al volver |
| Cambiar modelo, esfuerzo y modo de permisos | `Composer.tsx` | Menús nativos | 1 | Hecho |
| Modo «Auto» en los agentes ACP (Codex, Antigravity, OpenCode), que decide Orquesta (PR #20) | `util.ts › acpModes`, `acp.ts` | El mismo menú de permisos, con los modos que anuncia el agente más «Auto» | 1 | Hecho |
| Aviso si pegas una clave en el chat, para guardarla en la bóveda | `Composer.tsx`, `util.ts › extraerSecreto` | Igual | 2 | Pendiente |
| Dictado (micro → faster-whisper en el servidor) | `voice.ts`, `micro.ts`, `voz.ts`, `voz.py` | **Dictado en el propio dispositivo** con `SpeechAnalyzer`/`SpeechTranscriber`: texto en vivo mientras hablas, sin enviar audio a ningún sitio. Se mantiene la opción del servidor como alternativa | 2 | Pendiente |

### 4.5 Permisos, preguntas, planes y secretos

| Hoy | Archivo | En nativo | Fase | Estado |
|---|---|---|---|---|
| Tarjeta de permiso (permitir / denegar / siempre) | `Pending.tsx › PermissionCard` | Tarjeta nativa **y acciones en el propio aviso** (§5) | 1 / 3 | **En marcha**: en la app, hecho; falta en el aviso del sistema |
| Preguntas con opciones | `QuestionCard` | Igual | 1 | Hecho |
| Aprobar plan | `PlanCard` | Igual, con el plan en Markdown | 1 | Hecho |
| Pedir secreto (formulario seguro) | `SecretCard`, `boveda.ts` | `SecureField`; con autocompletar contraseñas del sistema y Face ID / Touch ID para confirmar | 1 | **En marcha**: formulario hecho; falta Face ID |
| Contestar desde el chat del bot lo que espera en sus rutinas y encargos, «Que trabaje sola» y «Cerrar las antiguas» (PR #32) | `Batutas.tsx › Atencion`, `batutas-util.ts` | Lo que espera sale encima del composer, de una en una | 1 | **En marcha**: contestar; faltan los otros dos botones |

### 4.6 Paneles de la sesión

| Hoy | Archivo | En nativo | Fase | Estado |
|---|---|---|---|---|
| Terminal (tmux de Claude o shell del proyecto), teclas extra en móvil | `Panels.tsx › TerminalPanel`, `terminal.ts` | **SwiftTerm** sobre el mismo WebSocket `/pty` (su `TerminalViewDelegate` manda lo que escribes y `feed(byteArray:)` pinta lo que llega). Fila de teclas extra (Esc, Tab, ⇧Tab, flechas, Ctrl) sobre el teclado del iPhone | 2 | **Hecho en el Mac** (SwiftTerm 1.10.1: las siguientes piden aprobar un complemento al compilar). Falta el iPhone, con sus teclas extra |
| Inicio de sesión de un agente en terminal | `/pty?login=` | Igual, con SwiftTerm | 2 | Pendiente |
| Cambios (git status, diff), barra de la rama (PR, borrar rama) | `ChangesPanel`, `RamaBar` | Vista de diff nativa (unificada en iPhone, lado a lado en Mac) | 2 | **Hecho en el Mac**: lista, diff unificado y barra de la rama. Falta el diff lado a lado y el iPhone |
| Archivos: árbol y visor | `FilesPanel` | `OutlineGroup` + visor con resaltado; Quick Look para medios | 2 | **Hecho en el Mac**: carpetas, texto, Markdown, imágenes y descargar; vídeo y PDF se abren en su app. Falta colorear el código, y el iPhone |
| Vista previa web del proyecto, con selector de elementos | `WebPanel`, `preview.ts`, `selector.ts` | `WKWebView` (aquí sí: es la web *de tu proyecto*), con el script del selector inyectado como `WKUserScript` | 2 | **Hecho en el Mac**, con el selector de elementos. Pide un motor igual de nuevo: la app entra en la vista previa con su token. Falta el iPhone |
| Inspector lateral | `Panels.tsx` | En Mac/iPad: `.inspector`; en iPhone: hoja | 1 | **Hecho en el Mac**, con el aspecto y los anchos de la web en vez de `.inspector`. Falta el iPhone |

### 4.7 Orquestación, historial y rutinas

| Hoy | Archivo | En nativo | Fase | Estado |
|---|---|---|---|---|
| Partitura (quién dirige a quién, línea de tiempo) | `Partitura.tsx`, `/api/timeline` | **Swift Charts** para la línea de tiempo y grafo dibujado con `Canvas` | 3 | Pendiente |
| Historial con búsqueda, archivadas, adoptar conversaciones | `Historial.tsx`, `/api/history`, `/api/search`, `/api/adopt` | Lista con `.searchable`; además se indexa en **Spotlight** | 2 | Pendiente |
| Recetas y tareas programadas | `Recetas.tsx`, `rutinas.ts` | Formularios nativos con selector de hora | 3 | Pendiente |
| Página «Rutinas»: las de todos los bots, con su próxima vez, pausarlas o lanzarlas, y las ya hechas (PR #31) | `Batutas.tsx`, `batutas-util.ts › rutinasProgramadas` | Sección propia en Bots | 3 | Pendiente |
| Parte de la mañana | `/api/brief`, `/api/parte` | Pantalla de resumen + **widget** + aviso a la hora elegida | 3 | Pendiente |
| Paleta de órdenes (⌘K) | `Palette.tsx` | En Mac: paleta propia **y** todo en la barra de menús con atajos (`CommandMenu`); en iPad con teclado: atajos; en iPhone: Spotlight y Atajos | 2 | Pendiente |

### 4.8 Batutas (bots)

| Hoy | Archivo | En nativo | Fase | Estado |
|---|---|---|---|---|
| Lista de batutas, ficha, ajustes (rol, forma, color, instrucciones, proyectos, agente, modelos, permisos) | `Batutas.tsx`, `batutas.ts` | Pantallas nativas | 3 | **En marcha**: lista y chat; faltan ficha y ajustes |
| Muñecos animados por estado (reposo, trabaja, necesita, listo, falla) | `munecos.ts`, CSS | Redibujados como `Shape` de SwiftUI con degradados; animaciones con `PhaseAnimator`/`KeyframeAnimator`; un toque de háptica al cambiar a «te necesita» | 3 | **En marcha**: dibujados con su pose en cada estado; faltan las animaciones |
| Cuaderno (notas), skills, tareas de la batuta, colocar en proyecto | `Batutas.tsx` | Igual | 3 | Pendiente |
| Circulito de estado de cada bot, que cuenta su chat, sus encargos y sus rutinas (PR #31) | `batutas-util.ts › puntoBatuta` | El mismo punto que en las sesiones | 1 | Hecho |
| Panel «Encargos y rutinas» del chat del bot, y sus hijas agrupadas por estado (PR #17 y #19) | `Batutas.tsx › EncargosPanel` | Inspector en el Mac, hoja en el iPhone | 2 | **Hecho en el Mac**. Faltan el botón de gestionar rutinas (no hay ficha del bot), la tira sobre el chat y el iPhone |
| Permisos del bot entero: preguntar, puede escribir o trabaja sola (PR #32) | `batutas/:id/permisos` | En su ficha | 3 | Pendiente |
| «No preguntar más: <bot> en Auto» en la tarjeta de permiso (PR #33, sin fusionar) | `Pending.tsx` | El mismo botón en la tarjeta | 1 | Pendiente |
| La lista de bots dice qué te espera (PR #33, sin fusionar) | `Batutas.tsx` | La segunda línea de cada bot, igual que la web | 1 | Pendiente: hoy sale lo primero que espera; revisar con la PR |
| El modo elegido en el chat del bot vale para todo él (PR #33, sin fusionar): cambiar el modo devuelve `{ ok, toda }` | `sessions.ts`, `Composer.tsx` | El menú de permisos lo dice cuando `toda` | 1 | Pendiente |
| Las rutinas solo avisan si algo no va bien (PR #25) | `batutas-trabajo.ts` | Lo decide el motor: llega solo con los avisos nativos | 3 | Pendiente |

### 4.9 Ajustes

| Sección actual | En nativo | Fase | Estado |
|---|---|---|---|
| General (tema, cómo enviar, hora del parte) | iOS: lista de ajustes; Mac: escena `Settings` (⌘,) | 1 | **En marcha**: tema y cómo enviar |
| Avisos (cuándo avisar) | Igual + permiso del sistema + prueba | 3 | Pendiente |
| Agentes y cuentas, proveedores (también Anthropic por API en OpenCode, PR #26), probar clave | Igual | 3 | Pendiente |
| Conectores (MCP y skills) | Igual | 3 | Pendiente |
| Bóveda | Igual, con Face ID para ver la lista | 3 | Pendiente |
| Agente personal (puerta externa, aprobar conexiones con código, revocar) | Igual; aprobar desde el aviso | 3 | Pendiente |
| Recursos y límites, freno en dos niveles (pausar nuevas y parar lo que está en curso, PR #14), parar todo, dormir inactivas | Igual | 3 | Pendiente |
| Monitor: CPU, RAM, disco y por sesión en 30 min, 2, 6, 12 y 24 h (PR #14) | **Swift Charts** | 3 | Pendiente |
| Monitor avanzado: dónde está la memoria y qué programas la gastan (PR #15) | Igual | 3 | Pendiente |
| Gestor de memoria: duerme, congela y descongela sesiones; modo prudente, equilibrado o firme (PR #15) | Igual | 3 | Pendiente |
| Uso de cada cuenta: Claude y Antigravity por ventanas (PR #20), y dólares gastados con claves de API (PR #27) | En la barra lateral del Mac y en Ajustes; además, widget | 1 / 4 | **En marcha**: en la barra de abajo del Mac y en Ajustes, con el gasto de las claves; falta el widget |
| Otras máquinas | Igual | 1 | Hecho |
| Acerca de / actualizar | Igual; la app se actualiza por TestFlight (iOS) o Sparkle (Mac) | 3 | Pendiente |

### 4.10 Lo que hacía la app de escritorio (Tauri)

| Hoy | En nativo (macOS) | Fase | Estado |
|---|---|---|---|
| Icono en la bandeja con Abrir/Salir | `MenuBarExtra` con el estado de las sesiones, las que te necesitan y acciones rápidas | 2 | Pendiente |
| Atajo global Ctrl+Alt+O | Atajo global configurable (paquete `KeyboardShortcuts` o `RegisterEventHotKey`) que abre una **ventana flotante de encargo rápido**, al estilo Spotlight | 2 | Pendiente |
| Cerrar = esconder (siguen los avisos) | Normal en Mac: la app sigue viva sin ventanas | 1 | Hecho |
| Badge en el Dock | `NSApp.dockTile.badgeLabel` | 1 | Pendiente |
| Recordar tamaño de ventana | Automático en SwiftUI | 1 | Hecho |
| Menú Edición | Automático | 1 | Hecho |
| Autoactualización firmada | **Sparkle 2** (firmas EdDSA, `appcast.xml` en las releases de GitHub) | 3 | Pendiente |
| Windows | **Se deja** (pediste solo macOS e iOS). La app Tauri sigue disponible mientras quieras | — | No se hace |

---

## 5. Lo que ganamos por ser nativos

Ordenado por lo que más se va a notar en el día a día.

1. **Responder desde el aviso.** Avisos con categorías y botones: «Permitir», «Denegar», «Responder…» (con texto o dictado) sin abrir la app. Lo de «te necesita» como aviso *Time Sensitive* para que pase el modo Concentración si tú quieres. Avisos agrupados por sesión (`threadIdentifier`).
2. **Live Activities e Isla Dinámica.** Mientras una sesión trabaja: nombre, paso actual y tareas hechas/pendientes en la pantalla bloqueada y en la Isla. El motor la actualiza por APNs aunque la app esté cerrada. En el Mac (macOS 26) se ven en la barra de menús.
3. **Dictado en el iPhone con texto en vivo** (`SpeechAnalyzer`): ves lo que dices mientras lo dices, el permiso de micro se pide una vez y no hay punto naranja colgado.
4. **Widgets**: sesiones que te esperan, uso de Claude (5 h / 7 días), estado del servidor, parte de la mañana. En la pantalla de inicio, en la de bloqueo y en el escritorio del Mac.
5. **Siri, Atajos y Spotlight** (`App Intents`): «Encarga a Orquesta en el proyecto X…», «¿Qué sesiones me necesitan?», «Para todo». Controles del Centro de Control («Parar todo», «Nueva sesión»). Sesiones e historial buscables desde Spotlight.
6. **Compartir con Orquesta** desde cualquier app: una captura, un enlace, un PDF o un texto llega a una sesión como adjunto (extensión de compartir).
7. **Handoff y continuidad**: empiezas en el iPhone y el Mac te ofrece la misma sesión en el Dock (`NSUserActivity`). Copiar en uno y pegar en el otro ya va solo.
8. **Mac de verdad**: varias ventanas, pestañas, barra de menús completa con atajos, `MenuBarExtra`, arrastrar archivos del Finder al chat, Quick Look, servicios del sistema, encargo rápido con atajo global.
9. **IA local de Apple (Foundation Models)**, opcional y sin salir del dispositivo: resumir un chat largo para el aviso, poner nombre a sesiones nuevas, resumir el parte. Encaja con la regla de privacidad.
10. **Fluidez**: arranque al instante con el último estado guardado (sin pantalla en blanco), animaciones a 120 Hz, gestos nativos, hápticos, teclado del sistema sin trucos.
11. **Seguridad**: token en el Llavero en vez de cookie; Face ID / Touch ID opcional para abrir la app o la bóveda.
12. **iPad gratis**: el mismo código da una app de iPad con barra lateral, inspector y teclado.

---

## 6. Diseño: más bonito y elegante

### 6.1 Sistema de diseño «OrquestaUI»

- **Colores**: los de ahora (`web/src/styles.css`), pasados a un catálogo de colores con variante clara y oscura: fondo `#0E1015` / `#FAFAF9`, texto, acento de Claude `#D97757`, estados `ok`, `err`, `att` (te necesita), `work`, `queue`. Se generan de un solo archivo (`api/diseño/colores.json`) para que web y Swift no diverjan mientras convivan.
- **Tipografía**: San Francisco del sistema para todo (con *Dynamic Type*, para que respete el tamaño de letra que elijas); **Jost** solo para la marca; SF Mono para el código.
- **Materiales**: **Liquid Glass** (`glassEffect`) en barras, la barra de pestañas del iPhone, el composer flotante y los menús; el contenido (chat) limpio debajo.
- **Iconos**: SF Symbols en vez de Lucide (se animan solos: `symbolEffect` para «trabajando», rebote al terminar). Los logotipos de agentes (LobeHub, MIT) se mantienen como imágenes vectoriales.
- **Muñecos** de las batutas: formas nativas con degradados, brillo y respiración en reposo; expresión distinta por estado.
- **Movimiento**: transiciones con `matchedGeometryEffect` (de la lista al chat), mensajes que aparecen con muelle suave, hápticos discretos (enviar, permiso concedido, error).
- **Accesibilidad**: VoiceOver con etiquetas en español, contraste revisado en los dos temas, reducir movimiento respetado.

### 6.2 Cómo se diseña

1. Capturas de la app actual en iPhone y Mac como punto de partida (regla de «maquetas sobre la app real»).
2. Maquetas de las 6 pantallas clave (barra lateral, chat, composer, permiso, paneles, batutas) directamente en **SwiftUI con `#Preview`** y datos de ejemplo de `api/contrato/`: lo que se aprueba ya es la app.
3. Revisión contigo en el iPhone real (TestFlight) antes de seguir con el resto.

### 6.3 Esqueleto de pantallas

- **iPhone**: `TabView` con Liquid Glass — *Sesiones* (lista → chat a pantalla completa; paneles como hojas), *Batutas*, *Más* (Partitura, Historial, Tareas programadas, Ajustes). Composer flotante sobre el teclado.
- **iPad y Mac**: `NavigationSplitView` de tres columnas — barra lateral (proyectos y sesiones) · chat · inspector (terminal, cambios, archivos, vista previa). En Mac, además, barra de herramientas unificada, ventanas por sesión y `MenuBarExtra`.

---

## 7. Cambios necesarios en el motor (pequeños y compatibles)

La web sigue funcionando con cada uno de ellos.

| Cambio | Para qué | Detalle |
|---|---|---|
| **Token por dispositivo** (hecho) | Las apps no usan cookies de formulario | `POST /api/dispositivos` (con la contraseña y el mismo límite de intentos que el login) devuelve un token largo y aleatorio; se acepta en `Authorization: Bearer`, también para abrir `/ws` y `/pty`. Se guarda en SQLite solo su hash, con nombre del dispositivo y último uso. `GET` los lista y `DELETE /api/dispositivos/:id` quita el acceso y corta sus conexiones. La cookie sigue para la web |
| **Versión del contrato** (hecho) | Que la app sepa con qué motor habla | `GET /api/version` → `{ contrato: 1 }` y, si has entrado, también `version`. La app avisa si el motor es demasiado viejo |
| **Avisos APNs** | Push nativo | Nuevo `apns.ts`: HTTP/2 directo a Apple con la clave `.p8` del Developer Program (JWT ES256, sin dependencias). Registro: `POST /api/push/apns` con el token del dispositivo. Mismos eventos que el Web Push de ahora (`attention`, `finished`, fallo, servidor, uso, externo), con `category`, `thread-id` y nivel de interrupción. La clave vive en `~/.orquesta/` (600) o en la bóveda |
| **Acciones desde el aviso** | Permitir/denegar sin abrir | El aviso lleva `sessionId` y `reqId`; la acción llama a `/api/sessions/:id/decide` desde la propia extensión con el token del Llavero (grupo compartido) |
| **Live Activities** | Isla Dinámica | El motor guarda el *push token* de cada actividad y manda actualizaciones `liveactivity` al cambiar de paso o de estado; la cierra al terminar |
| **Contrato con ejemplos** (hecho para lo que usa la app) | Que nada se rompa | Carpeta `api/contrato/` con un JSON por ruta y por mensaje de `/ws`: la forma es la real y los datos, inventados, porque el repositorio es público. Tests en TypeScript que comprueban que el motor sigue produciendo esa forma, y tests en Swift que comprueban que la app la lee. Si alguien cambia la forma, falla un test en los dos lados |

> **Ojo con la privacidad de los avisos.** Con APNs, el aviso sale de tu máquina directo a Apple con *tu* clave: no hay servidor nuestro en medio. Pero la clave va ligada a la cuenta de desarrollador que firma la app. Como Orquesta es pública en GitHub, quien la instale con su propia firma usará su propia clave; si algún día se publicara una app firmada por ti para otros, haría falta repensarlo (por ejemplo, avisos con el contenido cifrado de extremo a extremo). Para tu uso personal no hay problema.

---

## 8. Fases, con criterios para darlas por terminadas

Las semanas son orientativas, trabajando con agentes y con revisión tuya en cada PR. Cada fase acaba en una o varias PR con su etiqueta de versión.

### Fase 0 — Preparación (≈ 1 semana)

**Estado: hecha, salvo lo que necesita el Apple Developer Program**, que pasa a la fase 3 (avisos y publicación).
- Cuando toque: darse de alta en el **Apple Developer Program**; crear identificadores (`app`, grupo de app y de llavero compartidos), clave APNs `.p8`, clave de la API de App Store Connect (para subir a TestFlight desde CI).
- Mac mini: Xcode, cuenta de GitHub Actions *self-hosted* opcional (o los ejecutores macOS de GitHub).
- Crear `apple/` con XcodeGen, los dos paquetes vacíos y CI que compile y pase tests.
- Escribir los ejemplos del contrato (`api/contrato/`), con datos inventados, y comprobar en los tests que el motor real da esa misma forma.
- **Terminada cuando**: la CI compila la app para iPhone y Mac, y se abre en los dos desde Xcode.

### Fase 1 — Núcleo: leer y responder (≈ 4-5 semanas)

**Estado: en marcha.** Lo que falta son las filas de fase 1 que no están en «Hecho» (§4).
- Motor: token por dispositivo y `/api/version` (TDD, en TypeScript).
- `OrquestaKit`: modelos `Codable`, cliente API, `ConexionEnVivo` (`/ws`), lógica de agrupación del chat portada desde `util.ts` con sus tests, borradores y bandeja de salida.
- Pantallas: alta del servidor, barra lateral, chat completo, composer (sin dictado), tarjetas de permiso/pregunta/plan/secreto, nueva sesión, crear proyecto, ajustes básicos, otras máquinas.
- **Terminada cuando**: puedes pasar un día entero de trabajo normal desde el iPhone y el Mac **sin abrir la web** para chatear, aprobar y crear sesiones.

### Fase 2 — Herramientas de trabajo (≈ 4 semanas)
- Terminal (SwiftTerm), cambios/diff y rama, archivos, vista previa web, medios y Quick Look.
- Dictado en el dispositivo (`SpeechAnalyzer`) con la opción del servidor de reserva.
- Autocompletar `/` y `@`, adjuntar por arrastre/pegado, cambiar de agente, historial con búsqueda, paleta de órdenes y menús del Mac, varias ventanas, `MenuBarExtra`, atajo global.
- **Terminada cuando**: ninguna fila de §4.2-§4.6 y §4.10 depende ya de la web.

### Fase 3 — Todo lo demás + avisos nativos (≈ 3-4 semanas)
- Motor: APNs y acciones desde el aviso.
- Batutas con muñecos, Partitura, recetas y tareas programadas, parte de la mañana, monitor y límites con Swift Charts, agentes y cuentas, conectores, bóveda, agente personal, acerca de.
- Sparkle en el Mac; publicación automática (§10).
- **Terminada cuando**: **toda la tabla del §4 está en verde**. A partir de aquí la web pasa a ser solo de reserva.

### Fase 4 — Lo que la web no podía (≈ 2-3 semanas)
- Live Activities, widgets, App Intents (Siri, Atajos, Centro de Control), Spotlight, extensión de compartir, Handoff, Foundation Models opcional, Face ID.
- Pulido de diseño y animaciones con tu revisión.

### Fase 5 (opcional) — El Mac mini como segunda Orquesta (≈ 1-2 semanas)
> Hay una propuesta que la amplía: [sesiones locales](sesiones-locales.md), con las sesiones del Mac y del servidor en una sola lista y la opción de moverlas de un sitio a otro.

El mini PC Linux **no se toca**. Esta fase solo hace que el mismo motor TypeScript corra **también** en macOS, por si quieres que el Mac mini lleve sus propios proyectos y agentes. Es un servidor más de la lista de la app.

Lo que hoy es solo de Linux se envuelve para que funcione en los dos sistemas, **sin cambiar nada en Linux** (los tests se pasan en los dos):

| Hoy (Linux) | En macOS (además, no en lugar de) |
|---|---|
| `/proc/stat`, `/proc/meminfo`, `/proc/uptime` (`system.ts`, `monitor.ts`) | `os.cpus()`/`os.totalmem()` de Node y `vm_stat`/`sysctl` |
| `/proc/<pid>/cwd` (`monitor.ts`, `preview.ts`) | `lsof -a -d cwd -p <pid>` |
| `systemctl --user restart` (`actualizaciones.ts`) | `launchctl kickstart` del agente de inicio |
| Servicio `systemd` + `loginctl enable-linger` | Agente de inicio (`launchd`), con inicio de sesión automático, sin reposo y arranque tras un corte de luz |
| `faster-whisper` en Python | Igual, o nada si dictan los clientes |
| `tailscale serve` | Igual, con la versión independiente de Tailscale para macOS (comprobarlo en la fase 0) |

- Cada máquina guarda sus datos y sus sesiones: no hay mudanza ni copia de `~/.orquesta`.
- La app de Mac puede añadir una sección «Este Mac también es servidor» (arrancar o parar su motor y ver su registro).
- **Terminada cuando**: desde el iPhone cambias entre el mini PC y el Mac mini en la lista de servidores y los dos funcionan, cada uno por su cuenta.

### Fase 6 — ¿Motor en Swift? (recomendación: no, salvo que cambie algo)

Con el motor en Linux, reescribirlo en Swift tendría que funcionar en Linux. Swift funciona en Linux (Hummingbird, GRDB y swift-crypto lo soportan), pero se pierde lo que hacía atractiva la reescritura:

- Nada de Llavero, `launchd`, `SpeechAnalyzer`, `libproc` ni `CryptoKit`: en Linux habría que usar lo mismo que hoy (`/proc`, archivo de clave, faster-whisper).
- No hay «una sola app» que lleve el motor dentro.
- El coste sigue siendo reescribir unas 5 800 líneas que ya funcionan y están probadas, sin ganar velocidad (los agentes son el cuello de botella).

**Por eso el plan deja el motor en TypeScript.** La única ventaja que quedaría, compartir los modelos entre app y motor, la cubren los ejemplos del contrato probados en los dos lados (§7). Si algún día se decide hacerlo, el método sería el «estrangulador»: un motor Swift al lado del de TypeScript que va asumiendo rutas una a una y pasa los mismos tests de contrato. La correspondencia de módulos queda en el Anexo C como referencia.

**Total orientativo**: fases 0-4 (todo lo visible nativo) ≈ 3-4 meses; la fase 5, si se hace, 1-2 semanas más.

---

## 9. Pruebas

- **Swift Testing** para `OrquestaKit` (decodificar cada ejemplo de `api/contrato/`, agrupación del chat, borradores, bandeja de salida, reconexión con un servidor falso).
- **Motor falso** para las apps: un pequeño servidor de pruebas que sirve los ejemplos del contrato y simula `/ws`; así las pantallas se prueban sin agentes reales (como ya hace `server/test/agente-falso.mjs`).
- **Tests de instantánea** de las pantallas clave en claro y oscuro, iPhone y Mac.
- **UI tests** (XCUITest) de los recorridos críticos: dar de alta un servidor, enviar un mensaje, aprobar un permiso, abrir la terminal.
- **Contrato en los dos lados** (§7). Los tests del motor (`server/test`) siguen en Linux y, si se hace la fase 5, también en un ejecutor macOS.
- CI: los tests de ahora siguen en `tests.yml`; se añade un trabajo macOS para `apple/`.

---

## 10. Publicación y actualizaciones

- **iPhone/iPad**: **TestFlight** (pruebas internas, sin revisión de Apple; cada versión dura 90 días y se renueva sola con cada publicación). Si algún día se publica para otros, App Store.
- **Mac**: **fuera de la Mac App Store**. Como cliente podría entrar en ella, pero si el Mac mini lleva además su propia Orquesta (fase 5), su *sandbox* no deja manejar tmux, agentes ni carpetas de proyectos; y fuera de la tienda no hay revisión de Apple en cada versión. Firmada con *Developer ID*, notarizada por Apple, en `.dmg`, y actualizaciones con **Sparkle 2**.
- **Flujo de versiones** (el de ahora, ampliado): al fusionar una PR, «Publicar versión» sube el número según la etiqueta; `scripts/version.mjs` también pone la versión en `apple/project.yml`; un trabajo macOS compila, firma, notariza, adjunta el `.dmg` y el `appcast.xml` a la release y sube la build de iOS a TestFlight.
- **Secretos del repositorio nuevos**: certificado Developer ID (`.p12` + contraseña), clave de App Store Connect, clave EdDSA de Sparkle (copia local en `~/.sparkle`, como hoy con `~/.tauri`). La clave `.p8` de APNs **no** va al repositorio: vive en tu máquina.

---

## 11. Decisiones que necesito de ti

1. **¿Te das de alta en el Apple Developer Program?** Sin él no hay avisos nativos ni TestFlight (solo instalación desde Xcode, que en el iPhone caduca cada 7 días). *Recomendado: sí, antes de la fase 3; hasta entonces no hace falta.*
2. **¿Mínimo iOS 26 / macOS 26?** *Recomendado: sí* (Liquid Glass y dictado en el dispositivo). El proyecto está hecho así; se cambia en dos líneas de `apple/project.yml`.
3. **¿iPad sí o no?** Sale casi gratis. *Recomendado: sí, sin diseño específico al principio.*
4. **¿Quieres que el Mac mini lleve también su propia Orquesta** (fase 5), además de la del mini PC Linux? *Recomendado: decidirlo cuando ya lo tengas; no bloquea nada.*
5. **¿Motor en Swift (fase 6)?** *Recomendado: no*, mientras el motor tenga que vivir en Linux.
6. **¿Cuándo se retira la web y la app Tauri?** *Recomendado*: la web, congelada como reserva (el motor la sigue sirviendo, no cuesta nada); Tauri (y Windows), fuera al terminar la fase 3.
7. **IA local de Apple** (resúmenes en el propio dispositivo): ¿la quieres? Es opcional.

---

## 12. Riesgos y cómo se cubren

| Riesgo | Cómo se cubre |
|---|---|
| Que la app nativa se quede corta en algo y haya que volver a la web | La web sigue viva hasta el final; tabla de paridad §4 |
| Romper el contrato entre app y motor | Ejemplos compartidos y tests en los dos lados (§7) |
| Chats muy largos que no van fluidos en SwiftUI | Carga por tramos ya existe; plan B con `UICollectionView`/`NSCollectionView` |
| Renderizar Markdown igual de bien que la web | Parser de Apple (`swift-markdown`) y render propio, con los ejemplos reales de chats como tests de instantánea |
| Avisos que no llegan (APNs mal configurado) | Botón «Enviar aviso de prueba» (ya existe la ruta), registro de errores de APNs en el monitor |
| Romper el motor de Linux al hacerlo portable (fase 5) | Lo de macOS va *además* de lo de Linux, detrás de una comprobación del sistema; los tests pasan en Linux y en macOS en CI |
| Si el Mac mini lleva una Orquesta y se duerme o se reinicia | Agente de inicio + inicio de sesión automático + sin reposo + arranque tras corte de luz; el mini PC Linux va por su cuenta |
| Términos de los agentes (Antigravity) | Mismas reglas: solo ACP; se conservan los tests que lo comprueban |
| Dependencias de terceros abandonadas | Pocas y sustituibles: SwiftTerm, Sparkle, KeyboardShortcuts; Markdown con el parser de Apple |

---

## 13. Pasos

1. **Hecho** en la primera entrega: `apple/` con XcodeGen y los dos paquetes, CI de macOS, token por dispositivo, `/api/version`, `api/contrato/` con tests en los dos lados, y las pantallas para leer, escribir y responder.
2. **Siguiente**: que la pruebes en tu Mac y en tu iPhone, y corregir lo que veas.
3. **Después**: cerrar la fase 1 (modelo y esfuerzo, adjuntos, crear proyectos) y empezar los paneles de la fase 2 (terminal, cambios, archivos).

---

## Anexo A. Dependencias propuestas

| Para | Paquete | Por qué |
|---|---|---|
| Terminal | SwiftTerm | Emulador VT100/xterm para iOS y macOS; admite un origen remoto como nuestro `/pty` |
| Markdown | swift-markdown (Apple) | Parser estándar (CommonMark + GFM); el render lo hacemos nosotros |
| Atajo global (Mac) | KeyboardShortcuts | Atajo configurable por el usuario |
| Actualizaciones (Mac) | Sparkle 2 | Estándar de facto fuera de la App Store |
| Proyecto | XcodeGen | Proyecto Xcode como texto revisable en las PR |

Todo lo demás es del sistema: SwiftUI, Observation, SwiftData, URLSession, Network, UserNotifications, ActivityKit, WidgetKit, App Intents, CoreSpotlight, Speech, AVKit, PDFKit, QuickLook, WebKit, Charts, CryptoKit, LocalAuthentication, ServiceManagement, FoundationModels.

## Anexo B. Correspondencia de archivos (cara)

| Web | Swift |
|---|---|
| `store.ts` | `OrquestaKit/EnVivo/ConexionEnVivo.swift`, `Almacen.swift` |
| `util.ts` | `OrquestaKit/Chat/Agrupacion.swift` |
| `drafts.ts`, `outbox.ts` | `OrquestaKit/Offline/Borradores.swift`, `BandejaSalida.swift` |
| `voice.ts`, `micro.ts` | `OrquestaKit/Voz/Dictado.swift` (SpeechAnalyzer) |
| `terminal.ts` | `OrquestaKit/Terminal/ConexionPTY.swift` |
| `servidor.ts` | `OrquestaKit/Servidores/Servidores.swift` |
| `push.ts`, `native.ts` | `App/Compartido/Avisos.swift` + extensión de avisos |
| `enlaces.ts`, `marcas*.ts`, `munecos.ts`, `icons.tsx` | `OrquestaUI/…` |
| `components/Sidebar.tsx` | `App/Compartido/BarraLateral/` |
| `components/Chat.tsx`, `Markdown.tsx`, `Media.tsx` | `App/Compartido/Chat/` |
| `components/Composer.tsx` | `App/Compartido/Composer/` |
| `components/Pending.tsx` | `App/Compartido/Pendientes/` |
| `components/Panels.tsx` | `App/Compartido/Paneles/` (Terminal, Cambios, Archivos, VistaPrevia) |
| `components/Batutas.tsx` | `App/Compartido/Batutas/` |
| `components/Partitura.tsx`, `Historial.tsx`, `Recetas.tsx`, `Palette.tsx` | `App/Compartido/{Partitura,Historial,Rutinas}/`, `App/macOS/Paleta/` |
| `components/Ajustes.tsx`, `Servidor.tsx`, `Agentes.tsx`, `Conectores.tsx`, `Boveda.tsx`, `AgentePersonal.tsx`, `Servidores.tsx` | `App/Compartido/Ajustes/…` |
| `desktop/src-tauri/*` | `App/macOS/` (`MenuBarExtra`, atajo global, Sparkle) |

## Anexo C. Referencia: correspondencia de módulos si algún día se reescribe el motor en Swift

Solo como referencia (ver fase 6). En Linux, las filas que mencionan Llavero, `libproc` o CryptoKit se resolverían con archivo de clave, `/proc` y swift-crypto.

| Módulo TypeScript | En Swift | Notas |
|---|---|---|
| `index.ts` (HTTP + WebSocket) | **Hummingbird 2** (SwiftNIO, `async/await`) con WebSocket | Mismas rutas y mensajes |
| `db.ts` (node:sqlite) | **GRDB.swift** | Mismo archivo `orquesta.db` y mismo esquema: sin migración de datos |
| `tmux.ts`, `sessions.ts`, `transcript.ts` | `Process`/`swift-subprocess` para tmux; lectura del transcript JSONL con `DispatchSource` | El corazón: se porta el último, con más tests |
| `index.ts › /pty` (node-pty) | `forkpty` de Darwin envuelto en un `actor` | |
| `acp.ts` | JSON-RPC por stdin/stdout en un `actor` | Antigravity, solo ACP |
| `mcp.ts`, `puerta.ts`, `externo.ts` | **SDK oficial de MCP para Swift** (servidor HTTP) | |
| `oauth.ts` | Hummingbird + `swift-crypto` | Portar con sus tests tal cual: es seguridad |
| `boveda.ts` (AES-256-GCM, clave en archivo) | **CryptoKit**, clave en el **Llavero** del Mac | Lectura del formato actual para migrar sin perder secretos |
| `push.ts` (Web Push) + `apns.ts` | APNs nativo; Web Push solo si se mantiene la web | |
| `monitor.ts`, `system.ts` | `host_statistics64`, `sysctl`, `libproc` | |
| `preview.ts`, `selector.ts` | Proxy en Hummingbird | |
| `servidores.ts` (túneles SSH) | `Process` con `ssh -L`, vigilado | |
| `rutinas.ts`, `batutas*.ts`, `ramas.ts`, `traspaso.ts`, `agentes.ts`, `conectores.ts`, `contexto.ts`, `models.ts`, `files.ts`, `extras.ts`, `instrucciones.ts`, `tareas.ts` | Traducción directa | Lógica pura: lo más fácil |
| `actualizaciones.ts` | Desaparece: el motor va dentro de la app de Mac, que se actualiza con Sparkle | |
