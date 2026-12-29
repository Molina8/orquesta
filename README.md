<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/marca/cabecera-oscura.png">
  <img alt="Orquesta" src="docs/marca/cabecera-clara.png">
</picture>

# Orquesta

Un orquestador de agentes de IA para programar, autoalojado en tu propia máquina y manejable desde el móvil (PWA) y el escritorio. Organiza el trabajo en proyectos y sesiones, enseña un chat limpio (qué se hace y por qué, con los detalles plegados) y deja que una sesión «directora» reparta el trabajo entre otras, cada una con el agente y el modelo que mejor le vaya.

Funciona con **Claude Code**, **Codex**, **Antigravity** y **OpenCode**, con tus propias cuentas o con claves de API de **OpenRouter**, **xAI (Grok)** y **OpenAI**.

> *English:* Orquesta is a self-hosted orchestrator for AI coding agents (Claude Code, Codex, Antigravity, OpenCode) with a PWA and desktop app: projects and sessions, a clean chat, permission prompts as buttons, multi-agent orchestration and server monitoring. The UI is in Spanish.

Orquesta no sustituye a los agentes ni los imita: usa los oficiales, sin modificar y con tu configuración de siempre. Claude Code corre como un `claude` interactivo normal dentro de `tmux` (Orquesta lee su transcript y recibe sus hooks); los demás, por su protocolo oficial, el [Agent Client Protocol](https://agentclientprotocol.com).

## Qué hace

- **Proyectos y sesiones** en una barra lateral en árbol, con el estado de cada una (trabajando, te necesita, por revisar, falló).
- **Chats sueltos** sin proyecto, para preguntar o probar algo en una carpeta propia; si la idea cuaja, «Convertir en proyecto» la lleva a `~/proyectos` sin perder la conversación.
- **Chat limpio**, permisos y preguntas del agente como botones, adjuntos, dictado por voz transcrito en local (faster-whisper) y borradores que no se pierden.
- **Orquestación**: cualquier sesión, cuando el encargo crece y se puede dividir, pasa a ser directora y crea hijas (con el agente que haga falta) con su propia rama de git si quieres, con cola y cupo; la vista *Partitura* enseña quién dirige a quién.
- **Control del servidor**: CPU, memoria, disco y uso de la suscripción de Claude; límites por sesión, freno automático y botón de parar todo.
- **Avisos** Web Push, paleta de órdenes, recetas, tareas programadas, vista previa web de lo que estás desarrollando e historial con búsqueda.
- **App de escritorio** (Tauri 2) para Windows y macOS.
- **Varios agentes y proveedores**: Claude Code (con tu suscripción o con OpenRouter), Codex, Antigravity y OpenCode (Grok de xAI, OpenRouter, OpenAI o sus modelos gratuitos). Se elige por sesión.

## Requisitos

- Linux con `systemd` (probado en Ubuntu), Node.js 22 o superior, `tmux` y `git`.
- Al menos un agente instalado. Para [Claude Code](https://docs.claude.com/en/docs/claude-code): con sesión iniciada en `~/.local/bin/claude` (u otra ruta con `ORQ_CLAUDE`).
- Recomendado: [Tailscale](https://tailscale.com) para llegar desde el móvil sin abrir nada a internet.
- Opcional, para el dictado: Python 3 con `faster-whisper` en `~/.orquesta/voz`.
- Otros agentes (Orquesta detecta los que haya en `~/.local/bin` o en el `PATH`):
  - Antigravity: `curl -fsSL https://antigravity.google/cli/install.sh | bash`
  - Codex: `npm install -g --prefix ~/.local @agentclientprotocol/codex-acp @openai/codex`
  - OpenCode: `npm install -g --prefix ~/.local opencode-ai`

## Agentes y proveedores

Cada sesión la mueve un agente, que eliges al crearla. Se configuran en **Servidor → Agentes y proveedores**.

| Agente | Cómo se usa | Cuenta |
|---|---|---|
| Claude Code | En tmux, como siempre | Tu suscripción, o una clave de OpenRouter |
| Antigravity | `agy acp` (ACP) | Tu cuenta de Google, con su propio inicio de sesión |
| Codex | `codex-acp` (ACP) | Tu cuenta de ChatGPT, o una clave de OpenAI |
| OpenCode | `opencode acp` (ACP) | Claves de xAI (Grok), OpenRouter u OpenAI, o sus modelos gratuitos |

- Los agentes que no son Claude Code se usan **sin modificar y por su interfaz oficial** ([Agent Client Protocol](https://agentclientprotocol.com)). Orquesta nunca lee, copia ni reutiliza sus credenciales: el inicio de sesión lo hace el propio agente (botón «Iniciar sesión», que abre su orden oficial en una terminal).
- Antigravity en concreto solo se usa por ACP, que es lo que permiten sus [términos](https://antigravity.google/terms): nada de manejar su interfaz de terminal ni de usarlo como proxy de modelos.
- Las claves de API se guardan en `~/.orquesta/config.json` (permisos 600) y se pasan al agente por entorno o por el `settings.json` privado de la sesión, nunca en la línea de órdenes.
- Con OpenRouter, Claude Code funciona mejor con modelos de Anthropic; con otros puede fallar el uso de herramientas.

### Conectores

En el menú, «Conectores» enseña los servidores MCP y las skills de cada agente (Claude Code, Antigravity, Codex y OpenCode), agrupados por origen: tuyos, compartidos (`~/.agents/skills`), de plugins, de cada proyecto o integrados. Solo se lee lo público de su configuración (nombre, comando o dominio): nunca cabeceras, variables de entorno ni ficheros de credenciales.

### Cambiar de agente en una sesión

Desde el selector de modelo o el menú de la sesión, «Cambiar de agente…» pasa la sesión a otro agente (por ejemplo, de Claude sin cuota a Antigravity) en la misma carpeta y rama. El nuevo recibe un relevo con el encargo, la conversación (sin las salidas largas de las herramientas) y los cambios de git. Si no cabe en su ventana de contexto, eliges pasar solo lo más reciente o empezar limpia. Orquesta aprende la ventana de cada agente de lo que el propio agente informa (`~/.orquesta/ventanas.json`).

## Varios servidores

Cada servidor lleva su propia Orquesta, con su cuenta de Claude, sus agentes, sus proyectos y sus sesiones, y no depende de los demás.

**En la app de escritorio**, la lista de servidores vive en tu ordenador y es él quien se conecta a cada uno. Desde el selector de arriba a la izquierda cambias de servidor o añades otro:

- **Por SSH** (`usuario@host`, `usuario@host:puerto` o un alias de `~/.ssh/config`): usa el `ssh` y las claves de tu ordenador. Si el servidor está vacío, instala Orquesta con [`scripts/instalar.sh`](scripts/instalar.sh); si ya la tiene, entra sin pedirte la contraseña, porque la lee por SSH. No abre nada a internet: todo va por un túnel que se rehace solo si se corta. Hace falta entrar con clave, no con la contraseña del servidor.
- **Por dirección**: la de un servidor al que llegas directamente, por ejemplo por Tailscale.

**En el móvil o en el navegador** no hay SSH: abre la dirección de cada servidor en tu tailnet (ver Instalación) y guárdala como app. También puedes llegar a otros servidores a través de uno de ellos, con «Añadir servidor…» en su selector: en ese caso es ese servidor el que se conecta al otro, por SSH con sus propias claves (`~/.ssh` o `~/.orquesta/ssh`) o por URL, y tiene que estar encendido. La contraseña de la otra Orquesta se usa una sola vez; luego solo se guarda su credencial, en `~/.orquesta/config.json` (privado).

## Instalación

Lo más fácil es añadir el servidor desde la app de escritorio. Dentro del propio servidor, lo mismo con una orden (hace falta `curl`):

```sh
curl -fsSL https://raw.githubusercontent.com/Molina8/orquesta/main/scripts/instalar.sh | bash
```

**En un Mac** vale la misma orden, sin `sudo`. En la app nativa del Mac es un interruptor: Ajustes › Este Mac › «Trabajar en este Mac». Instala el motor en `~/.orquesta/motor`, lo arranca al iniciar sesión (`~/Library/LaunchAgents/app.orquesta.motor.plist`) y solo escucha en el propio Mac. Hacen falta las herramientas de desarrollo de Apple (`xcode-select --install`); si no están, las pide. Al encenderlo te pregunta dónde quieres los proyectos (vale un disco externo) y copia ahí los de tu servidor; los chats de los dos sitios salen en la misma lista, cada uno con su icono: desde la cabecera de un chat se cambia de sitio, con su conversación y sus archivos. Para apagarlo sin borrar nada:

```sh
bash ~/.orquesta/motor/scripts/instalar.sh apagar
```

O a mano, en Linux:

```sh
git clone https://github.com/Molina8/orquesta.git ~/orquesta
cd ~/orquesta/server && npm install
cd ~/orquesta/web && npm install && npm run build
```

Servicio de usuario (`~/.config/systemd/user/orquesta.service`):

```ini
[Unit]
Description=Orquesta (orquestador de agentes de IA)

[Service]
WorkingDirectory=%h/orquesta/server
ExecStart=/usr/bin/node --disable-warning=ExperimentalWarning --import tsx %h/orquesta/server/src/index.ts
Environment=PATH=%h/.local/bin:/usr/local/bin:/usr/bin:/bin
Restart=on-failure

[Install]
WantedBy=default.target
```

```sh
systemctl --user daemon-reload && systemctl --user enable --now orquesta
loginctl enable-linger "$USER"          # para que siga en marcha sin sesión abierta
cat ~/.orquesta/config.json             # la contraseña generada en el primer arranque
```

Orquesta escucha **solo en `127.0.0.1:18110`**. Para usarla desde otros dispositivos, publícala dentro de tu tailnet:

```sh
tailscale serve --bg --https=8450 http://127.0.0.1:18110
tailscale serve --bg --https=8451 http://127.0.0.1:18111   # vista previa web (opcional)
```

Variables útiles: `ORQ_PORT` (18110), `ORQ_PREVIEW_PORT` (puerto + 1), `ORQ_DATA` (`~/.orquesta`), `ORQ_CLAUDE`, `ORQ_REPO` (de dónde mirar actualizaciones).

## Actualizaciones

Orquesta mira las [releases de este repositorio](https://github.com/Molina8/orquesta/releases) al arrancar y cada hora, y avisa en la app cuando hay una versión nueva. No se instala nada sola: en **Servidor → Versión** pulsas **Actualizar ahora** y el servidor descarga la versión, la compila y se reinicia; la app se recarga sola al terminar. Solo lo hace si la instalación está en `main` y sin cambios sin guardar; si no, actualiza a mano:

```sh
cd ~/orquesta && git pull && (cd server && npm install) && (cd web && npm install && npm run build) && systemctl --user restart orquesta
```

El registro de la última actualización queda en `~/.orquesta/actualizacion.log`. Con varios servidores, el botón actualiza el que tengas elegido en el selector.

Las sesiones viven en `tmux`, así que reiniciar Orquesta no las corta.

Las versiones se publican solas: al fusionar una pull request en `main`, la action «Publicar versión» sube el número según la etiqueta de la PR. Con `major` publica X.0.0; con `minor`, X.Y.0; con `patch`, X.Y.Z. Sin etiqueta usa `minor`, y con `sin versión` no publica nada. Después hace el commit «Versión X» en `main` con `scripts/version.mjs`, que pone la misma versión en el servidor, la web y la app de escritorio. Luego crea la release `vX.Y.Z` con el título y la descripción de la PR. Por último compila la app de escritorio y adjunta a la release el instalador de Windows (`.exe`), el de macOS (`.dmg`) y el `latest.json` del que tiran las apps instaladas. Los servidores ven la versión nueva en Ajustes › Acerca de.

A mano también se puede: `node scripts/version.mjs X.Y.Z`, commit y una release `vX.Y.Z`. Al publicarla, la action «App de escritorio» compila y adjunta los instaladores.

La app de escritorio se actualiza sola desde la 1.12: al arrancar y cada 6 horas mira la última release, descarga la versión nueva en segundo plano y te avisa. Para instalarla, pulsa «Instalar Orquesta X y reiniciar» en el menú de Orquesta o en el del icono de la bandeja. Las actualizaciones van firmadas: la clave privada está en el secreto `TAURI_SIGNING_PRIVATE_KEY` del repositorio, y su copia local en `~/.tauri/orquesta-actualizaciones.key`. Si se pierde la clave, las apps ya instaladas dejan de poder actualizarse y hay que reinstalarlas a mano.

## Seguridad

Orquesta da a quien entra el control de tus agentes y una terminal en tu máquina. Trátala como un acceso SSH:

- **No la expongas a internet.** Escucha solo en `127.0.0.1`; úsala a través de Tailscale o de otra red privada.
- La contraseña y el secreto de la cookie se generan al azar en `~/.orquesta/config.json` (permisos `600`). Tras varios intentos fallidos, el login obliga a esperar.
- Las apps nativas cambian la contraseña una sola vez por un token propio de cada dispositivo. El servidor solo guarda su hash, y al revocarlo se cortan también las conexiones que tuviera abiertas. Lo que se dicen el servidor y las apps está en [`api/contrato`](api/contrato/README.md).
- Las peticiones que cambian algo y las conexiones en vivo (chat y terminal) se rechazan si el navegador dice que vienen de otra web, como la vista previa de un proyecto en el puerto de al lado.
- Los agentes hablan con Orquesta (hooks, statusline, MCP) con un token aleatorio por sesión.

Si encuentras un fallo de seguridad, lee [SECURITY.md](SECURITY.md).

## Desarrollo

```sh
cd web && npx vite --host 127.0.0.1    # web en caliente contra el servidor de 127.0.0.1:18110
```

El servidor está en `server/src` (TypeScript que Node ejecuta con `tsx`, sin compilar) y la web en `web/src` (React y Vite).

Se trabaja con **TDD**: primero el test que falla, luego el código que lo hace pasar. La rama principal es `main` y GitHub Actions pasa los tests en cada push y pull request.

```sh
cd server && npm test   # tipos + tests (node:test); los datos van a una carpeta temporal
cd web && npm test      # tipos + tests de la lógica de la web
```

Los tests de los agentes ACP usan un agente falso (`server/test/agente-falso.mjs`), así que no hace falta tener instalado ningún agente real.

## Licencia

Los logotipos de los agentes y proveedores son de [LobeHub Icons](https://github.com/lobehub/lobe-icons) (MIT) y solo identifican con qué trabaja cada sesión; las marcas son de sus dueños.


El logo está en `docs/marca/` (símbolo en SVG, generado con `web/brand/simbolo.mjs`). La tipografía del nombre es [Jost](https://github.com/indestructible-type/Jost), con licencia SIL Open Font License 1.1.

[MIT](LICENSE).
