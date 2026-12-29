# Sesiones locales: trabajar en el Mac y mover sesiones entre el Mac y el servidor

> Estado: **validada el 28 de diciembre de 2026**. Escrita sobre la versión 1.30.0. Las fases, en el apartado 8.
> Amplía la fase 5 de [`plan-migracion-swift.md`](plan-migracion-swift.md).
> En los ejemplos, «taller» es el servidor.

## 1. Qué se quiere

1. **En el Mac, una sesión nueva se crea en el Mac**, sin elegir nada: el agente usa los archivos, los programas y el navegador del ordenador (por ejemplo, [ego lite](https://github.com/citrolabs/ego-lite)).
2. **Moverla de sitio con un clic**, en los dos sentidos, con su conversación, su rama y lo que tenga a medias.
3. **Trabajar desde el iPhone con las sesiones del Mac** mientras esté encendido.
4. **Ver de un vistazo si el Mac está apagado**, y aun así poder seguir sus sesiones en el servidor desde el iPhone.
5. **Tener los mismos proyectos en los dos sitios**, con las mismas carpetas.

## 2. La idea

- **El Mac lleva su propio motor**, el mismo de TypeScript del servidor. «Este Mac» es un servidor más, que solo escucha en `127.0.0.1`.
- **La app los enseña juntos.** Los proyectos son los de siempre; dentro, cada sesión dice si trabaja en el Mac.
- **Una sesión trabaja en un solo sitio.** Cuando cambia, se **muda** entera.
- **El Mac deja una copia al día en el servidor**, al acabar cada turno. Con el Mac apagado ya no se le puede pedir nada, así que lo que haga falta tiene que haber salido antes. La copia no trabaja: espera por si hay que seguir desde ella.
- **El iPhone habla directo con el Mac** si está encendido, y con el servidor si no. El servidor nunca hace de intermediario.
- **La app hace el transporte.** Habla con los dos motores y lleva los datos de uno a otro. Ninguno se conecta al otro ni pasa nada por terceros.

```
   taller (Linux)                 App del Mac                Este Mac (127.0.0.1)
   motor + agentes   <──────>   lista única, mudanzas  <──────>   motor + agentes
   ~/proyectos/…       Tailscale                                  ~/Projects/… + ego lite 
```

### Por qué no una carpeta sincronizada

| Opción | Problema |
|---|---|
| Sincronización continua (Syncthing, iCloud…) | Puede dañar `.git`. Mezcla `node_modules` de Linux y de macOS. Con un agente en cada lado, crea conflictos sin avisar |
| Montar el disco del servidor en el Mac | Lento, no funciona sin conexión, y las dependencias son de otro sistema |
| Pasar por GitHub | No todos los proyectos tienen remoto, y no lleva ni la conversación ni lo que está sin commit |
| **Git directo entre los dos, más un paquete por mudanza** | **La propuesta.** Solo viaja lo que falta y cada cambio de sitio es un momento claro, que se puede deshacer |

### Qué se ve y qué se puede hacer

| El Mac está… | Cómo se sabe | Sus sesiones, desde el iPhone |
|---|---|---|
| **Encendido** | Contesta | Como las demás: escribir, dar permisos, parar y mover |
| **Apagado** | Se despidió al apagarse, con todo copiado | Se leen enteras. «Seguir en taller» las activa al momento, sin esperar al Mac |
| **Sin conexión** | Dejó de contestar sin despedirse: se fue la luz o la red | Se leen hasta la última copia. Se puede seguir en taller, con un aviso: puede faltar lo último, y si el Mac sigue trabajando habrá dos versiones |

## 3. Pantallas

Maquetas hechas sobre la interfaz actual y con datos inventados.

### 3.1 Una sola lista
Cada sesión lleva delante del estado el dibujo de dónde trabaja: una pantalla las de este Mac y un servidor las del servidor. (En la maqueta solo lo llevan las del Mac; usándolo se vio que así no quedaba claro dónde estaban las demás.) Abajo a la derecha, cuántas hay en el Mac y si su copia está al día. La cabecera dice dónde trabaja la sesión abierta, y el chat, cuándo se movió.

![Lista](sesiones-locales/1-lista.png)

[La misma en claro](sesiones-locales/1-lista-claro.png)

### 3.2 Cambiar de sitio
Un clic en esa misma etiqueta, o el botón derecho en la lista, donde se pueden elegir varias. Si está trabajando, se mueve al acabar el turno. Como la copia ya está en taller, solo viaja lo último.

![Dónde trabaja](sesiones-locales/2-donde.png)

### 3.3 Solo si hay algo que avisar
Lo normal es que se mueva sin preguntar. Esta ventana sale si en el destino faltará algo o si hay mucho que copiar.

![Mover](sesiones-locales/3-mover.png)

### 3.4 Mientras se mueve
Se puede cancelar hasta el último paso. Lo que escribas espera y se envía al llegar.

![Moviendo](sesiones-locales/4-moviendo.png)

### 3.5 Sesión nueva
En el Mac sale elegido **Este Mac**, siempre. En el iPhone sale elegido taller, y el Mac se puede elegir si está encendido. Si el proyecto aún no está en el Mac se trae solo; si pesa mucho, antes pregunta qué traer.

![Nueva](sesiones-locales/5-nueva.png)

### 3.6 Ajustes › Este Mac
Encender el motor, la copia en taller, enlazar el iPhone, ver qué proyectos hay en el Mac y si están al día, y con qué agentes cuenta.

![Ajustes](sesiones-locales/6-ajustes.png)

### 3.7 En el iPhone, con el Mac encendido
Una línea arriba dice cómo está el Mac. Sus sesiones salen en la lista y se usan igual que las demás.

![iPhone](sesiones-locales/7-iphone.png)

### 3.8 En el iPhone, con el Mac apagado
La pantalla sale tachada y sus sesiones, atenuadas y con la hora de su copia. Se leen enteras y se pueden seguir en taller.

![iPhone con el Mac apagado](sesiones-locales/7-iphone-apagado.png)

### 3.9 Al apagar el Mac
Si no hay nada trabajando, no pregunta: comprueba que las copias están al día y se apaga. Si algo sigue trabajando, pregunta si se para o sigue en taller. Por la mañana, «Traer al Mac» recoge de una vez las que siguieron en taller.

![Apagar](sesiones-locales/8-apagar.png)

## 4. Los proyectos en el Mac

- **Todos en la carpeta que elijas**, uno al lado del otro, estén donde estén en el servidor. La app la pregunta antes de copiar nada; propone `~/Projects` y vale una de un disco externo. En Ajustes › Este Mac se cambia, y los proyectos se mueven ahí con sus chats. Los que ya fueran tuyos no se tocan.
- **Mismo identificador en los dos motores**: así la app sabe que son el mismo proyecto. Si el Mac ya tenía esa carpeta, la reconoce por su remoto de git y pregunta antes de unirlas.
- **Se traen todos al encender «Trabajar en este Mac»**, y los nuevos según aparecen: así están ahí antes de necesitarlos.
- **Se ponen al día al abrir la app, al empezar una sesión y al mover una.** La rama principal del Mac solo avanza si no tiene cambios propios; si los tiene, no se toca y se avisa.

| Tipo de proyecto | Qué se hace |
|---|---|
| Con git, tenga o no remoto | Git directo entre los dos motores: solo viajan los commits que faltan |
| Sin git | Se ofrece activarlo (un botón). Si no, se copia la carpeta entera y solo se devuelve si el otro lado no ha cambiado |
| Chats sueltos | Se copia su carpeta |
| Con muchos datos fuera de git | Se trae lo de git y se elige qué más, viendo cuánto ocupa cada carpeta |

**Lo que git ignora**: los `.env` van siempre, como ya pasa con las ramas propias. `node_modules`, entornos virtuales y compilados no van nunca, porque son de otro sistema. El resto se elige y queda guardado para ese proyecto.

## 5. La mudanza

### 5.1 Qué lleva el paquete

Es el mismo paquete para mover y para la copia al día.

| Pieza | Cómo |
|---|---|
| Ficha de la sesión | Nombre, modelo, permisos, fijada… Conserva su identificador; el token se crea nuevo en el destino |
| Conversación de Claude Code | Su `.jsonl` y los subagentes. Solo se cambia el campo `cwd` de cada línea; los mensajes no se tocan |
| Rama | `git bundle` con los commits que le faltan al destino |
| Lo que está sin commit | Una foto de git de la carpeta, con lo nuevo y lo borrado, sin tocar el original. Llega sin commit; no se distingue lo que estaba preparado (`git add`) |
| Fuera de git | `.env` y lo elegido |
| Adjuntos | Su carpeta de `~/.orquesta/adjuntos` |
| Memoria del proyecto | Las notas de Claude Code de ese proyecto. Si una cambió en los dos lados, se guardan ambas |

No viajan las cuentas de los agentes, la bóveda ni las claves de API: cada máquina tiene las suyas.

Al abrirse en el destino, el agente recibe una nota: se ha movido, cuál es ahora su carpeta, que el sistema es otro y que hay que reinstalar dependencias.

### 5.2 Pasos

1. **Comprobar**: los dos motores responden y se entienden, hay sitio, el agente está instalado y con la misma cuenta.
2. **Parar y empaquetar** en el origen. La sesión queda bloqueada.
3. **Copiar** a una carpeta provisional del destino.
4. **Abrir y comprobar** cada pieza por su suma. Aún no se puede usar.
5. **Confirmar**: el origen se marca «movida» y solo entonces se activa el destino.

Si algo falla antes del 5, el origen se desbloquea y no ha pasado nada. Cada mudanza tiene un identificador guardado en los dos lados, así que si la app se cierra a medias, al volver la termina o la deshace.

### 5.3 Reglas

- **Lo que llega no pisa tu carpeta principal**: siempre va a su propia rama y su propia copia. Una sesión que trabajaba en la carpeta del proyecto recibe una rama al mudarse.
- **La copia del origen no se borra sola.** Se retira cuando la rama está fusionada, o cuando tú lo digas.
- **Al volver, se avanza la rama que quedó allí.** Si alguien la cambió mientras tanto, no se mezcla: se avisa y llega con otro nombre.
- **Mover varias es mover una detrás de otra.** Cada una se confirma por separado: si falla una, las demás ya están en su sitio.
- **Se puede cortar a mitad de turno.** Al elegir «Seguir en taller y apagar», el turno se corta en el Mac y taller recibe «sigue donde lo dejaste».
- **Las ramas nacidas en el Mac se llaman `orquesta/mac-N`.** Hoy cada máquina lleva su propia cuenta de `orq-N`, y dos sesiones distintas acabarían con la misma rama en GitHub.

### 5.4 La copia al día

- **Cuándo**: al acabar cada turno, y cada 5 minutos si el turno es largo. Solo viaja lo nuevo.
- **Quién la lleva**: la app del Mac, que ya habla con los dos. Con la ventana cerrada sigue en la barra de menús; al salir del todo con sesiones trabajando, avisa.
- **Dónde queda**: en taller, tu servidor, aparte de tus carpetas de trabajo hasta que se active. Se puede apagar por sesión: «Solo en este Mac».
- **Con otros agentes** (Codex, OpenCode, Antigravity) la copia lleva la conversación que se ve y la rama. Se lee igual, y «Seguir en taller» usa el relevo de §5.5.
- **Si taller no responde**, el Mac trabaja igual y la copia espera. La barra de abajo dice de cuándo es la última.

**Seguir en taller sin el Mac.** Cada sesión lleva un **número de relevo**, guardado en los dos lados. Al pulsar «Seguir en taller», taller lo sube y activa la copia. Cuando el Mac vuelve, lo mira **antes** de dejar trabajar a ninguna sesión:

| Qué encuentra el Mac al volver | Qué hace |
|---|---|
| Nadie siguió la sesión | Continúa como estaba |
| Siguió en taller y el Mac no tenía nada más | La marca como movida. Se puede traer de vuelta con un clic |
| Siguió en taller y el Mac tenía algo que no llegó a copiarse | No se pierde ni se mezcla solo: queda en otra rama y como sesión aparte, «Lo que quedó en el Mac», para verlo y decidir |

Si el Mac arranca y no puede preguntar a taller, deja trabajar pero avisa en las sesiones que podrían haber seguido allí.

### 5.5 Qué se puede mover

| Sesión | ¿Se mueve? |
|---|---|
| Claude Code, con la misma cuenta en los dos sitios | Sí, tal cual |
| Claude Code con otra cuenta, Codex, OpenCode, Antigravity | Con **relevo**, el de «Cambiar de agente»: sesión nueva con el encargo, la conversación resumida y la rama. Sus credenciales ni se leen ni se copian |
| Una directora con hijas | Con sus hijas, si todas están en reposo. Si no, espera |
| Bots y rutinas | No: tienen que estar en una máquina siempre encendida |

## 6. ego lite

No hay que programar nada para él. Al instalarlo añade la skill `ego-browser` a los agentes del ordenador, y las sesiones locales usan esos mismos agentes. Una sesión del servidor que necesite navegador se trae al Mac, hace su parte y se devuelve.

**Lo que conviene saber**: ego lite da a los agentes tus sesiones iniciadas (correo, banco, redes). Una sesión local en «Auto» puede actuar en tu nombre sin preguntarte, y una web puede intentar darle instrucciones. Está decidido que empiecen en «Auto», como las del servidor, sabiendo esto. Lo que lo limita es a qué cuentas entra ego lite: conviene no importar los datos de Chrome e iniciar sesión solo en las webs que se vayan a usar. El modo se cambia en cada sesión, como siempre.

## 7. Cambios técnicos

**Motor en macOS** (en Linux no cambia nada)
- Lo que lee `/proc`, cgroups o systemd necesita su versión para Mac: `system.ts`, `monitor.ts`, `procesos.ts`, `preview.ts`, `gestor.ts`, `cgrupo.ts` y `actualizaciones.ts`. El gestor de memoria queda apagado: macOS ya comprime y reparte la suya.
- Arranque con `launchd`, en la sesión del usuario. `scripts/instalar.sh` aprende macOS; la app lo ejecuta al encender «Trabajar en este Mac».
- Se publica con Tailscale dentro de tu red privada, nunca en internet, para que llegue el iPhone. Se enlaza una vez, leyendo un código en Ajustes › Este Mac, y ese permiso se puede retirar.
- El motor del Mac se actualiza a la vez que el servidor. Con versiones que no se entienden, no deja mover.

**Motor, en los dos sistemas**
- `traslado.ts`: empaquetar, recibir, confirmar, deshacer y guardar la copia al día. Parte de lo que ya hacen `convertirEnProyecto` (mover conversaciones de carpeta), `adopt` y `ramas.ts`.
- Rutas nuevas `/api/traslados/…`, con envío por partes: `/api/upload` carga todo en memoria y corta en 60 MB, y hay conversaciones de más de 130 MB.
- Columnas `sessions.traslado` y `sessions.relevo`, y estados «movida» y «copia». Ejemplos en `api/contrato/`, con tests en los dos lados.

**App**
- Hoy tiene un servidor activo cada vez. Pasa a mantener dos conexiones, el servidor elegido y «Este Mac», y a unir proyectos y sesiones en la lista. Es el cambio más grande.
- Terminal, cambios, archivos y vista previa van al motor de cada sesión.
- En iOS, las mismas dos conexiones. Si el Mac no contesta, sus sesiones salen de las copias de taller.
- Avisos: el Mac manda los suyos, como hace hoy el servidor.
- `MudanzaVista`, Ajustes › Este Mac y la app en la barra de menús.

## 8. Fases

Cada una es una pull request que ya sirve por sí sola.

**Fase 1, publicada** ([PR #39](https://github.com/Molina8/orquesta/pull/39)). **Fases 2 y 3, hechas** en la misma pull request: por separado no servían, porque sin ver dónde está cada chat no se sabía qué se estaba usando.

De lo de mover quedan fuera, y la app lo dice al intentarlo: otros agentes que no sean Claude Code, directoras con hijas, bots y proyectos sin git (fase 6). La sesión que se mueve queda dormida y despierta al escribirle.

| Fase | Qué trae | Terminada cuando |
|---|---|---|
| **1. El motor en el Mac** | Instalarlo desde la app y usarlo como un servidor más del selector | Una sesión del Mac abre una web con ego lite |
| **2. Una sola lista** | Sesiones de los dos sitios juntas. En el Mac se crean en el Mac. Los proyectos se traen y se ponen al día | Empiezas una sesión local en un proyecto del servidor sin elegir nada |
| **3. Mudar sesiones** | Claude Code con git, en los dos sentidos | Una sesión va, trabaja y vuelve sin perder nada, también si se corta la red a mitad |
| **4. El Mac desde el iPhone** | Enlazarlo, ver si está encendido, trabajar con sus sesiones y moverlas | Contestas desde el iPhone un permiso de una sesión del Mac |
| **5. Seguir con el Mac apagado** | La copia al día, «Seguir en taller», la pregunta al apagar y el reencuentro al encender | Apagas el Mac, sigues una sesión desde el iPhone y por la mañana la traes de vuelta |
| **6. El resto** | Otros agentes con relevo, directoras con hijas, proyectos sin git, memoria | Toda la tabla de §5.5 |
| **7. Más adelante** | Que una directora del servidor encargue algo al Mac; despertar el Mac desde el iPhone si está en reposo en vez de apagado | Por decidir |

## 9. Qué está comprobado y qué no

**Comprobado** en Linux, con Claude Code 2.1.358:
- Una conversación copiada a otra ruta, cambiando solo `cwd`, se reanuda con `--resume`, recuerda lo anterior y trabaja en la carpeta nueva.
- La conversación guarda de qué **cuenta** es, no de qué máquina. Por eso se pide la misma cuenta.
- Una rama con un commit, cambios preparados, sin preparar, un archivo nuevo y otro borrado llega idéntica a otro repositorio con un `git bundle`, sin tocar el original.
- Una conversación copiada **a mitad de un turno**, justo después de pedir una orden y sin su resultado, se reanuda en otra carpeta, recuerda lo anterior y hace solo lo que faltaba. Es lo que permite seguir desde la copia si el Mac se apaga de golpe.

**Por comprobar en el Mac**, lo primero de la fase 1:
- Que la conversación se reanude también entre dos máquinas distintas. Entre dos motores del mismo Linux, con carpetas distintas, ya está comprobado con Claude Code de verdad: recuerda lo anterior y trabaja en la carpeta nueva.
- Que Claude Code, arrancado por `launchd` dentro de tmux, llegue al llavero, donde macOS guarda su cuenta.
- Que `ego-browser` funcione desde ahí.
- Cuánto deja macOS retrasar el apagado para terminar la última copia.

**Riesgos**

| Riesgo | Cómo se cubre |
|---|---|
| La misma sesión trabajando en dos sitios | Al mover, el destino solo se activa después de que el origen se marque «movida». Sin el Mac, el número de relevo decide quién sigue, y lo que sobre queda aparte |
| El Mac se duerme a mitad de un trabajo | Se evita mientras haya sesiones trabajando |
| Se va la luz a mitad de un turno | Queda la última copia, de hace 5 minutos como mucho. Lo que el Mac tuviera de más aparece al encenderlo |
| La copia lleva a taller algo que no debía salir del Mac | «Solo en este Mac», por sesión. Los datos del navegador no se copian nunca, pero sí lo que el agente haya escrito en la conversación |
| Claude Code cambia el formato de sus conversaciones | Un test que muda y reanuda. Si falla, se usa el relevo |
| Archivos que solo se distinguen en las mayúsculas | macOS no los separa: se detecta al traer el proyecto y se avisa |
| El Mac se pierde o se rompe | Queda la última copia en taller |

## 10. Decisiones tomadas

- En el Mac, las sesiones nuevas se crean en el Mac.
- Una sola lista con las de los dos sitios, también en el iPhone.
- El Mac es un Mac mini que se apaga por la noche. Sus sesiones se tienen que poder seguir desde el iPhone, encendido o apagado.
- El Mac deja en el servidor copia de todas sus sesiones. Se puede quitar en las que no se quiera.
- Las sesiones locales empiezan en «Auto».
