# Sesiones locales: trabajar en el Mac y mover sesiones entre el Mac y el servidor

> Estado: **propuesta, pendiente de validar**. No hay código todavía. Escrita sobre la versión 1.30.0 (28 de diciembre de 2026).
> Amplía la fase 5 de [`plan-migracion-swift.md`](plan-migracion-swift.md).
> En los ejemplos, «taller» es el servidor.

## 1. Qué se quiere

Desde la app del Mac:

1. **Empezar una sesión en el Mac**: el agente usa los archivos, los programas y el navegador del ordenador (por ejemplo, [ego lite](https://github.com/citrolabs/ego-lite)).
2. **Llevarla al servidor**, para que siga con el Mac apagado. El caso de cada noche: antes de apagarlo, todo lo que esté a medias pasa al servidor.
3. **Traer al Mac una sesión del servidor**, con su conversación, su rama y lo que tenga a medias.
4. **Tener los mismos proyectos en los dos sitios**, con las mismas carpetas.

## 2. La idea

- **El Mac lleva su propio motor**, el mismo de TypeScript del servidor. «Este Mac» es un servidor más, que solo escucha en `127.0.0.1`.
- **La app los enseña juntos.** Los proyectos son los de siempre; dentro, cada sesión dice si trabaja en el Mac.
- **Una sesión vive en un solo sitio.** No se sincroniza en continuo: se **muda** entera, y en el origen queda una copia parada.
- **La app hace el transporte.** Habla con los dos motores y lleva los datos de uno a otro. Ninguno se conecta al otro ni pasa nada por terceros.

```
   taller (Linux)                 App del Mac                Este Mac (127.0.0.1)
   motor + agentes   <──────>   lista única, mudanzas  <──────>   motor + agentes
   ~/proyectos/…       Tailscale                                  ~/proyectos/… + ego lite
```

### Por qué no una carpeta sincronizada

| Opción | Problema |
|---|---|
| Sincronización continua (Syncthing, iCloud…) | Puede dañar `.git`. Mezcla `node_modules` de Linux y de macOS. Con un agente en cada lado, crea conflictos sin avisar |
| Montar el disco del servidor en el Mac | Lento, no funciona sin conexión, y las dependencias son de otro sistema |
| Pasar por GitHub | No todos los proyectos tienen remoto, y no lleva ni la conversación ni lo que está sin commit |
| **Git directo entre los dos, más un paquete por mudanza** | **La propuesta.** Solo viaja lo que falta y cada cambio de sitio es un momento claro, que se puede deshacer |

## 3. Pantallas

Maquetas hechas sobre la interfaz actual y con datos inventados.

### 3.1 Una sola lista
Las sesiones locales llevan un portátil delante del estado; las del servidor quedan como hoy. La cabecera dice dónde trabaja la sesión abierta, y el chat, cuándo se movió.

![Lista](sesiones-locales/1-lista.png)

[La misma en claro](sesiones-locales/1-lista-claro.png)

### 3.2 Cambiar de sitio
Se hace desde esa misma etiqueta, o con el botón derecho en la lista. Si está trabajando, se mueve al acabar el turno.

![Dónde trabaja](sesiones-locales/2-donde.png)

### 3.3 Antes de mover
Dice qué va, cuánto ocupa y qué echará de menos en el destino. Si no hay nada que avisar, la franja amarilla no sale.

![Mover](sesiones-locales/3-mover.png)

### 3.4 Mientras se mueve
Se puede cancelar hasta el último paso. Lo que escribas espera y se envía al llegar.

![Moviendo](sesiones-locales/4-moviendo.png)

### 3.5 Sesión nueva
Se elige el sitio debajo del proyecto y se recuerda para cada proyecto. Si el proyecto aún no está en el Mac, aquí mismo se trae.

![Nueva](sesiones-locales/5-nueva.png)

### 3.6 Ajustes › Este Mac
Encender el motor, ver qué proyectos hay en el Mac y si están al día, y con qué agentes cuenta.

![Ajustes](sesiones-locales/6-ajustes.png)

### 3.7 En el iPhone
Lo que está en el Mac sale atenuado y se puede leer hasta la mudanza. «Seguir aquí desde la copia» sirve si el Mac no está a mano: abre **otra** sesión desde ese punto y avisa de que no lleva lo hecho después en el Mac.

![iPhone](sesiones-locales/7-iphone.png)

### 3.8 Al apagar el Mac
Si hay sesiones locales trabajando o a medias, la app lo dice al apagar el Mac o al salir de ella: «Hay 2 sesiones en este Mac». Se elige cuáles van a taller y cuáles se quedan aquí, paradas. También está siempre a mano en el menú de «Este Mac». Por la mañana se pueden traer de vuelta de una vez.

![Apagar](sesiones-locales/8-apagar.png)

## 4. Los proyectos en el Mac

- **Misma ruta desde la carpeta personal**: `/home/ana/proyectos/tienda` pasa a `/Users/ana/proyectos/tienda`.
- **Mismo identificador en los dos motores**: así la app sabe que son el mismo proyecto. Si el Mac ya tenía esa carpeta, la reconoce por su remoto de git y pregunta antes de unirlas.
- **Se traen cuando hacen falta.** Se ven todos desde el primer día, pero solo ocupan sitio los que uses.
- **Se ponen al día al empezar una sesión.** La rama principal del Mac solo avanza si no tiene cambios propios; si los tiene, no se toca y se avisa.

| Tipo de proyecto | Qué se hace |
|---|---|
| Con git, tenga o no remoto | Git directo entre los dos motores: solo viajan los commits que faltan |
| Sin git | Se ofrece activarlo (un botón). Si no, se copia la carpeta entera y solo se devuelve si el otro lado no ha cambiado |
| Chats sueltos | Se copia su carpeta |
| Con muchos datos fuera de git | Se trae lo de git y se elige qué más, viendo cuánto ocupa cada carpeta |

**Lo que git ignora**: los `.env` van siempre, como ya pasa con las ramas propias. `node_modules`, entornos virtuales y compilados no van nunca, porque son de otro sistema. El resto se elige y queda guardado para ese proyecto.

## 5. La mudanza

### 5.1 Qué lleva el paquete

| Pieza | Cómo |
|---|---|
| Ficha de la sesión | Nombre, modelo, permisos, fijada… Conserva su identificador; el token se crea nuevo en el destino |
| Conversación de Claude Code | Su `.jsonl` y los subagentes. Solo se cambia el campo `cwd` de cada línea; los mensajes no se tocan |
| Rama | `git bundle` con los commits que le faltan al destino |
| Lo que está sin commit | Dos fotos de git, lo preparado y lo de la carpeta, sin tocar el original |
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
- **Con prisa se puede parar a mitad de turno.** Al apagar, una sesión que está trabajando puede terminar el turno antes o cortarse ahí. Si se corta, en el servidor queda lista para seguir, no sigue sola.
- **Las ramas nacidas en el Mac se llaman `orquesta/mac-N`.** Hoy cada máquina lleva su propia cuenta de `orq-N`, y dos sesiones distintas acabarían con la misma rama en GitHub.

### 5.4 Qué se puede mover

| Sesión | ¿Se mueve? |
|---|---|
| Claude Code, con la misma cuenta en los dos sitios | Sí, tal cual |
| Claude Code con otra cuenta, Codex, OpenCode, Antigravity | Con **relevo**, el de «Cambiar de agente»: sesión nueva con el encargo, la conversación resumida y la rama. Sus credenciales ni se leen ni se copian |
| Una directora con hijas | Con sus hijas, si todas están en reposo. Si no, espera |
| Bots y rutinas | No: tienen que estar en una máquina siempre encendida |

## 6. ego lite

No hay que programar nada para él. Al instalarlo añade la skill `ego-browser` a los agentes del ordenador, y las sesiones locales usan esos mismos agentes. Una sesión del servidor que necesite navegador se trae al Mac, hace su parte y se devuelve.

**Lo que conviene saber**: ego lite da a los agentes tus sesiones iniciadas (correo, banco, redes). Una sesión local en «Auto» puede actuar en tu nombre sin preguntarte, y una web puede intentar darle instrucciones. Propuesta: la primera sesión local de cada proyecto empieza en «Preguntar», y al traer una del servidor se enseña con qué permisos llega.

## 7. Cambios técnicos

**Motor en macOS** (en Linux no cambia nada)
- Lo que lee `/proc`, cgroups o systemd necesita su versión para Mac: `system.ts`, `monitor.ts`, `procesos.ts`, `preview.ts`, `gestor.ts`, `cgrupo.ts` y `actualizaciones.ts`. El gestor de memoria queda apagado: macOS ya comprime y reparte la suya.
- Arranque con `launchd`, en la sesión del usuario. `scripts/instalar.sh` aprende macOS; la app lo ejecuta al encender «Trabajar en este Mac».
- El motor del Mac se actualiza a la vez que el servidor. Con versiones que no se entienden, no deja mover.

**Motor, en los dos sistemas**
- `traslado.ts`: empaquetar, recibir, confirmar y deshacer. Parte de lo que ya hacen `convertirEnProyecto` (mover conversaciones de carpeta), `adopt` y `ramas.ts`.
- Rutas nuevas `/api/traslados/…`, con envío por partes: `/api/upload` carga todo en memoria y corta en 60 MB, y hay conversaciones de más de 130 MB.
- Columna `sessions.traslado` y estado «movida». Ejemplos en `api/contrato/`, con tests en los dos lados.

**App**
- Hoy tiene un servidor activo cada vez. Pasa a mantener dos conexiones, el servidor elegido y «Este Mac», y a unir proyectos y sesiones en la lista. Es el cambio más grande.
- Terminal, cambios, archivos y vista previa van al motor de cada sesión.
- `MudanzaVista` y Ajustes › Este Mac. En iOS, solo ver las movidas.

## 8. Fases

Cada una es una pull request que ya sirve por sí sola.

| Fase | Qué trae | Terminada cuando |
|---|---|---|
| **1. El motor en el Mac** | Instalarlo desde la app y usarlo como un servidor más del selector | Una sesión del Mac abre una web con ego lite |
| **2. Una sola lista** | Sesiones de los dos sitios juntas, elegir sitio al crear, traer proyectos y ponerlos al día | Empiezas una sesión local en un proyecto del servidor sin tocar la terminal |
| **3. Mudar sesiones** | Claude Code con git, en los dos sentidos, y verlas en el iPhone | Una sesión va, trabaja y vuelve sin perder nada, también si se corta la red a mitad |
| **4. Apagar sin perder el hilo** | Llevarse todas al apagar o al salir, y traerlas de vuelta | Apagas el Mac por la noche y las sesiones siguen en el servidor |
| **5. El Mac desde el iPhone** | Ver y llevar las sesiones locales por Tailscale mientras el Mac está encendido, y pasarlas al servidor desde el móvil | Contestas desde el iPhone un permiso de una sesión del Mac |
| **6. El resto** | Otros agentes con relevo, directoras con hijas, proyectos sin git, memoria | Toda la tabla de §5.4 |
| **7. Más adelante** | Que una directora del servidor encargue algo al Mac | Por decidir |

## 9. Qué está comprobado y qué no

**Comprobado** en Linux, con Claude Code 2.1.358:
- Una conversación copiada a otra ruta, cambiando solo `cwd`, se reanuda con `--resume`, recuerda lo anterior y trabaja en la carpeta nueva.
- La conversación guarda de qué **cuenta** es, no de qué máquina. Por eso se pide la misma cuenta.
- Una rama con un commit, cambios preparados, sin preparar, un archivo nuevo y otro borrado llega idéntica a otro repositorio con un `git bundle`, sin tocar el original.

**Por comprobar en el Mac**, lo primero de la fase 1:
- Que la conversación se reanude también entre dos máquinas distintas.
- Que Claude Code, arrancado por `launchd` dentro de tmux, llegue al llavero, donde macOS guarda su cuenta.
- Que `ego-browser` funcione desde ahí.

**Riesgos**

| Riesgo | Cómo se cubre |
|---|---|
| La misma sesión trabajando en dos sitios | El destino solo se activa después de que el origen se marque «movida» |
| El Mac se duerme a mitad de un trabajo | Se evita mientras haya sesiones trabajando |
| Se apaga el Mac con sesiones dentro | La app avisa y ofrece llevárselas. Si se va la luz, al encender siguen ahí, paradas y sin perder nada de lo guardado. macOS puede apagarse sin esperar mucho: por eso se empieza por las que están trabajando y lo que no dé tiempo se queda en el Mac |
| Claude Code cambia el formato de sus conversaciones | Un test que muda y reanuda. Si falla, se usa el relevo |
| Archivos que solo se distinguen en las mayúsculas | macOS no los separa: se detecta al traer el proyecto y se avisa |
| El Mac se pierde o se rompe | Queda la copia del servidor en el momento de la mudanza |

## 10. Decisiones pendientes

1. **¿Una sola lista o el Mac como un servidor aparte?** Recomendado: una sola lista. Aparte es más sencillo, pero obliga a ir cambiando para ver qué está en marcha.
2. **¿Las sesiones locales empiezan en «Preguntar» o en «Auto»?** Recomendado: «Preguntar» la primera vez en cada proyecto, por ego lite.
3. **¿Qué hace la app al apagar el Mac?** Recomendado: preguntar siempre. Llevárselas solas es más cómodo, pero movería también sesiones que solo tienen sentido en el Mac, como las que usan ego lite.

**Ya decidido**: el Mac es un Mac mini que se apaga por la noche. Por eso llevarse las sesiones al apagar y manejarlas desde el iPhone van justo después de poder mudarlas.
