# Orquesta para iPhone y Mac

Una sola app en SwiftUI para las dos. Se conecta **directamente** a cada uno de tus servidores, sin ninguno por medio. Qué hace ya y qué falta: tabla de paridad de [`docs/plan-migracion-swift.md`](../docs/plan-migracion-swift.md).

Hace falta un Mac con **Xcode 26** (de la App Store) y [Homebrew](https://brew.sh). La app necesita macOS 26 o iOS 26. El servidor tiene que llevar esta misma versión de Orquesta o una posterior: es la que da acceso a las apps.

## En el Mac

```bash
brew install xcodegen
cd apple
xcodegen
open Orquesta.xcodeproj
```

En Xcode, arriba, elige el esquema **Orquesta-macOS** y «My Mac», y pulsa ▶ (⌘R). No hace falta cuenta de desarrollador: se firma en local.

Al abrirse, escribe la dirección de tu Orquesta (la misma del navegador) y su contraseña. La contraseña no se guarda: la app recibe un acceso propio, que se queda en el dispositivo (en el iPhone, en el llavero; en el Mac, en un archivo que solo lee tu usuario, para que no se pierda al actualizar) y se puede quitar en Ajustes › Dispositivos con acceso.

### Dejarla instalada y al día

```bash
bash scripts/actualizar-mac.sh          # o con el nombre de una rama detrás
```

Trae lo último de `main`, lo compila, lo instala como `/Applications/Orquesta nativa.app` y lo abre. Desde ahí, cuando hay una versión nueva sale el botón **Actualizar** en Ajustes › Versión, que abre la Terminal y hace lo mismo. El servidor se actualiza con el suyo, en la misma pantalla.

## En el iPhone

**Simulador**: esquema **Orquesta-iOS**, un iPhone de la lista y ▶.

**Tu iPhone**, con un Apple ID gratuito:

1. En Xcode › Settings › Accounts, añade tu Apple ID.
2. Copia `Local.ejemplo.xcconfig` como `Local.xcconfig` y pon tu equipo y un identificador tuyo. Git no guarda ese archivo.
3. Vuelve a ejecutar `xcodegen`.
4. Conecta el iPhone por cable, acéptalo en «Confiar» y activa Ajustes › Privacidad y seguridad › Modo de desarrollador.
5. Elige tu iPhone en Xcode y pulsa ▶. La primera vez, en el iPhone: Ajustes › General › VPN y gestión de dispositivos › confía en tu Apple ID.

Con la cuenta gratuita la app caduca a los 7 días: se vuelve a instalar igual y no se pierde nada.

## Con datos inventados

Para probarla sin tocar tu Orquesta:

```bash
(cd server && npm ci --ignore-scripts)      # una vez
node apple/herramientas/motor-falso.mjs     # http://127.0.0.1:18990 · contraseña: demo
node apple/herramientas/motor-falso.mjs 18991 mac   # hace de «Este Mac»; ábrela con -baseEsteMac http://127.0.0.1:18991
```

Vale para el Mac y para el simulador. Es lo que usa la CI para las capturas.

## Por dentro

- `Paquetes/OrquestaKit`: modelos, API, conexión en vivo y lógica, sin pantallas. También compila en Linux.
- `Paquetes/OrquestaUI`: colores, letra, iconos, muñecos y Markdown.
- `herramientas/iconos.mjs`: vuelve a sacar los iconos de los de la web si allí cambian.
- `App/`: las pantallas (`Compartido`) y lo propio de cada sistema (`iOS`, `macOS`).
- `Pruebas/`: recorrido por la app con capturas. Necesita la demostración en marcha.

```bash
swift test --package-path Paquetes/OrquestaKit
swift test --package-path Paquetes/OrquestaUI
xcodebuild test -project Orquesta.xcodeproj -scheme Orquesta-macOS -destination 'platform=macOS'
```
