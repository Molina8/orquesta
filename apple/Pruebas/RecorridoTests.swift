import XCTest

/// Recorre la app contra el motor de demostración (apple/herramientas/motor-falso.mjs, en marcha en 127.0.0.1:18990) y guarda
/// una captura de cada pantalla, en oscuro y en claro.
final class RecorridoTests: XCTestCase {
    @MainActor private var app: XCUIApplication!
    @MainActor func testOscuro() throws { try recorrer("oscuro") }
    @MainActor func testClaro() throws { try recorrer("claro") }

    @MainActor private func abrir(_ tema: String, datos: String) {
        app = XCUIApplication()
        app.launchArguments = ["-tema", tema, "-datos", datos, "-AppleLanguages", "(es)", "-AppleLocale", "es_ES", "-ApplePersistenceIgnoreState", "YES"]
        app.launch()
    }
    @MainActor private func recorrer(_ tema: String) throws {
        continueAfterFailure = false
        let datos = "prueba-\(UUID().uuidString.prefix(8))"
        abrir(tema, datos: datos)

        // Entrar: con la contraseña mala lo dice; con la buena, conecta.
        let direccion = campo("direccion")
        escribir(direccion, "http://127.0.0.1:18990")
        escribir(campo("clave"), "no es esta")
        captura("entrar", tema)
        app.buttons["entrar"].firstMatch.tap()
        XCTAssert(algo("error").waitForExistence(timeout: 10))
        let clave = campo("clave"); clave.tap()
        clave.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 12) + "demo")
        app.buttons["entrar"].firstMatch.tap()
        let carrito = algo("sesion-Carrito que no pierde los discos")
        XCTAssert(carrito.waitForExistence(timeout: 15))
        pausa(1.5); captura("sesiones", tema)
        #if os(macOS)
        // La barra de abajo y, al pulsarla, el uso de cada cuenta.
        let uso = app.buttons["uso"].firstMatch
        XCTAssert(uso.waitForExistence(timeout: 10)); uso.tap()
        XCTAssert(algo("uso-detalle").waitForExistence(timeout: 10)); pausa(1); captura("uso", tema, pantalla: true)
        app.typeKey(.escape, modifierFlags: []); XCTAssert(algo("uso-detalle").waitForNonExistence(timeout: 10))
        #endif

        #if os(macOS)
        // La barra de arriba: se pulsa y la ventana se mueve desde ella.
        let lateral = app.buttons["lateral"].firstMatch
        lateral.tap(); XCTAssert(carrito.waitForNonExistence(timeout: 5), "La lista debería ocultarse"); lateral.tap(); XCTAssert(carrito.waitForExistence(timeout: 5))
        let ventana = app.windows.firstMatch, antes = ventana.frame, agarre = ventana.coordinate(withNormalizedOffset: .init(dx: 0.6, dy: 0)).withOffset(.init(dx: 0, dy: 26))
        agarre.press(forDuration: 0.3, thenDragTo: agarre.withOffset(.init(dx: 40, dy: 30))); pausa(0.5)
        XCTAssertNotEqual(ventana.frame.origin, antes.origin, "La ventana debería moverse")
        // A su sitio: en una pantalla pequeña, los botones de la derecha quedarían fuera.
        let vuelta = ventana.coordinate(withNormalizedOffset: .init(dx: 0.6, dy: 0)).withOffset(.init(dx: 0, dy: 26))
        vuelta.press(forDuration: 0.3, thenDragTo: vuelta.withOffset(.init(dx: antes.minX - ventana.frame.minX, dy: antes.minY - ventana.frame.minY))); pausa(0.5)
        #endif

        // Permiso: se concede y el agente sigue.
        carrito.tap()
        let permitir = app.buttons["permitir"].firstMatch
        XCTAssert(permitir.waitForExistence(timeout: 10))
        pausa(1); XCTAssertLessThanOrEqual(permitir.frame.maxY, algo("mensaje").frame.minY, "El chat debe abrirse por el final, con los botones a la vista"); captura("permiso", tema)
        permitir.tap()
        XCTAssert(permitir.waitForNonExistence(timeout: 10))
        // Escribir y ver la respuesta.
        escribir(algo("mensaje"), "Pruebalo tambien en el movil")
        captura("escribiendo", tema)
        app.buttons["enviar"].firstMatch.tap()
        XCTAssert(app.staticTexts.containing(NSPredicate(format: "label CONTAINS 'demostración' OR value CONTAINS 'demostración'")).firstMatch.waitForExistence(timeout: 20))
        pausa(1); captura("respuesta", tema)

        #if os(macOS)
        adjuntos(tema)
        dividida(tema)
        paneles(tema)
        #endif

        for (nombre, boton) in [("Exportar recetas a PDF", "responder"), ("Mapa sin conexión", "aprobar"), ("Clave del servicio de fotos", "")] {
            volver(); abrirSesion(nombre)
            if !boton.isEmpty { XCTAssert(app.buttons[boton].firstMatch.waitForExistence(timeout: 10)) } else { XCTAssert(algo("secreto").waitForExistence(timeout: 10)) }
            pausa(1); captura(["responder": "pregunta", "aprobar": "plan"][boton] ?? "secreto", tema)
        }
        volver(); abrirSesion("Buscador por género y década"); pausa(1.5); captura("markdown", tema)
        volver(); ir("Bots")
        let timbal = algo("bot-Timbal")
        XCTAssert(timbal.waitForExistence(timeout: 10))
        pausa(1); captura("bots", tema)
        timbal.tap(); XCTAssert(algo("mensaje").waitForExistence(timeout: 10)); pausa(1.5); captura("chat-bot", tema)
        #if os(macOS)
        // Los encargos del bot se abren solos la primera vez, y al pulsar uno se pone al lado del chat.
        let encargo = algo("encargo-Buscar también con acentos")
        XCTAssert(encargo.waitForExistence(timeout: 10)); XCTAssert(algo("encargo-Portadas borrosas").exists)
        encargo.tap(); XCTAssert(algo("hueco-Buscar también con acentos").waitForExistence(timeout: 10)); pausa(1.5); captura("encargos", tema)
        XCTAssertLessThanOrEqual(app.buttons["Quitar Buscar también con acentos de la vista dividida"].firstMatch.frame.maxX, algo("panel").frame.minX, "El chat de al lado no debe quedar bajo el panel")
        app.buttons["Quitar Buscar también con acentos de la vista dividida"].firstMatch.tap(); XCTAssert(algo("hueco-Buscar también con acentos").waitForNonExistence(timeout: 5))
        app.buttons["cerrar-panel"].firstMatch.tap(); XCTAssert(encargo.waitForNonExistence(timeout: 5))
        #endif
        volver(); ir("Sesiones")
        #if os(macOS)
        app.typeKey("n", modifierFlags: .command)
        #else
        app.buttons["Nueva sesión"].firstMatch.tap()
        #endif
        XCTAssert(algo("nueva").waitForExistence(timeout: 10)); pausa(1); captura("nueva", tema)
        #if os(macOS)
        app.typeKey(",", modifierFlags: .command); pausa(2)
        #else
        volver(); ir("Ajustes"); pausa(1)
        #endif
        captura("ajustes", tema)

        // Al volver a abrirla sigue dentro: el token está en el llavero.
        app.terminate(); abrir(tema, datos: datos)
        XCTAssert(algo("sesion-Mapa sin conexión").waitForExistence(timeout: 15), "Debería seguir conectada")
    }

    #if os(macOS)
    /// Arrastrar sesiones de la lista a los lados de un chat, moverlas, agrandarlas y quitarlas.
    @MainActor private func dividida(_ tema: String) {
        func hueco(_ n: String) -> XCUIElement { algo("hueco-\(n)") }
        func arrastrar(_ e: XCUIElement, a n: String, _ x: Double, _ y: Double) {
            e.coordinate(withNormalizedOffset: .init(dx: 0.4, dy: 0.5)).press(forDuration: 0.4, thenDragTo: hueco(n).coordinate(withNormalizedOffset: .init(dx: x, dy: y)), withVelocity: .default, thenHoldForDuration: 0.6); pausa(1.2)
        }
        func quitar(_ n: String) {
            let b = app.buttons["Quitar \(n) de la vista dividida"].firstMatch, p = CGPoint(x: b.frame.midX, y: b.frame.midY)
            if !b.isHittable {
                // Qué hay ahí, para entenderlo si vuelve a pasar.
                let encima = app.windows.firstMatch.descendants(matching: .any).allElementsBoundByIndex.filter { $0.frame.contains(p) }.map { "\($0.elementType.rawValue) \($0.identifier) \($0.label) \($0.frame) \($0.isHittable)" }
                let t = XCTAttachment(string: encima.joined(separator: "\n")); t.name = "encima-\(tema)-\(n)"; t.lifetime = .keepAlways; add(t)
            }
            b.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.5)).tap(); XCTAssert(hueco(n).waitForNonExistence(timeout: 5), "El clic debería quitar \(n)"); pausa(1)
        }
        let carrito = "Carrito que no pierde los discos", exportar = "Exportar recetas a PDF", buscador = "Buscador por género y década", modo = "Modo cocina con la pantalla encendida", clave = "Clave del servicio de fotos"
        arrastrar(algo("sesion-\(exportar)"), a: carrito, 0.9, 0.5)
        XCTAssert(hueco(exportar).waitForExistence(timeout: 5), "Debería abrirse a la derecha"); XCTAssertLessThan(hueco(carrito).frame.minX, hueco(exportar).frame.minX); captura("dividida-2", tema)
        arrastrar(algo("sesion-\(buscador)"), a: carrito, 0.5, 0.85)
        XCTAssert(hueco(buscador).waitForExistence(timeout: 5), "Debería abrirse debajo"); XCTAssertLessThan(hueco(carrito).frame.minY, hueco(buscador).frame.minY); captura("dividida-3", tema)
        arrastrar(algo("sesion-\(modo)"), a: exportar, 0.5, 0.85)
        XCTAssert(hueco(modo).waitForExistence(timeout: 5)); captura("dividida-4", tema)
        XCTAssertFalse(app.buttons["Ir al final"].firstMatch.exists, "Al repartir la ventana, los chats deben seguir por el final")
        let responder = app.buttons["responder"].firstMatch
        XCTAssert(responder.exists && hueco(exportar).frame.contains(responder.frame) && responder.isHittable, "La pregunta debe verse hasta los botones")
        // En el centro ocupa su sitio; y una quinta, desde el menú.
        arrastrar(algo("sesion-\(clave)"), a: modo, 0.5, 0.5)
        XCTAssert(hueco(clave).waitForExistence(timeout: 5)); XCTAssertFalse(hueco(modo).exists, "En el centro, la sustituye")
        algo("dividir").tap()
        let opcion = app.menuItems.matching(NSPredicate(format: "title BEGINSWITH %@ OR label BEGINSWITH %@", modo, modo)).firstMatch
        XCTAssert(opcion.waitForExistence(timeout: 5)); opcion.tap()
        XCTAssert(hueco(modo).waitForExistence(timeout: 5), "Deben caber más de cuatro"); pausa(1); captura("dividida-5", tema)
        for n in [modo, clave] { quitar(n) }
        // La cabecera también se arrastra: se cambian el sitio.
        arrastrar(algo("cabecera-\(exportar)"), a: buscador, 0.5, 0.5)
        XCTAssertEqual(hueco(exportar).frame.minX, hueco(carrito).frame.minX, accuracy: 2, "Deberían cambiarse el sitio")
        // El borde se mueve.
        let antes = hueco(carrito).frame.height, borde = app.descendants(matching: .any).matching(identifier: "borde").allElementsBoundByIndex.min { $0.frame.width > $1.frame.width }!
        let agarre = borde.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.5)); agarre.press(forDuration: 0.2, thenDragTo: agarre.withOffset(.init(dx: 0, dy: 50))); pausa(0.5)
        XCTAssertGreaterThan(hueco(carrito).frame.height, antes + 30, "Tirar del borde debería agrandarla")
        // Pulsar en uno lo hace el activo; al quitar los demás, se queda solo.
        hueco(carrito).coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.5)).tap(); pausa(0.5)
        XCTAssertEqual(algo("mas").label, carrito)
        for n in [exportar, buscador] { quitar(n) }
        XCTAssertFalse(app.buttons["quitar-hueco"].firstMatch.exists); XCTAssertEqual(algo("mas").label, carrito)
    }
    /// Los paneles de la derecha en una sesión normal.
    @MainActor private func paneles(_ tema: String) {
        func abrirPanel(_ p: String) { app.buttons["panel-\(p)"].firstMatch.tap() }
        abrirPanel("cambios")
        let cambio = algo("cambio-src/carrito/Carrito.tsx")
        XCTAssert(cambio.waitForExistence(timeout: 10)); cambio.tap(); pausa(1.5)
        XCTAssert((algo("codigo").value as? String)?.contains("enMemoria.set") == true, "Debería verse el diff")
        captura("panel-cambios", tema)
        abrirPanel("archivos")
        let src = algo("archivo-src"); XCTAssert(src.waitForExistence(timeout: 10)); pausa(0.5); captura("panel-archivos", tema)
        src.tap(); algo("archivo-carrito").tap(); algo("archivo-guardar.ts").tap()
        XCTAssert(algo("codigo").waitForExistence(timeout: 10)); pausa(1)
        XCTAssert((algo("codigo").value as? String)?.contains("localStorage") == true); captura("panel-archivo", tema)
        algo("volver-carpeta").tap(); XCTAssert(algo("archivo-guardar.ts").waitForExistence(timeout: 5))
        abrirPanel("terminal"); pausa(2)
        algo("panel").coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.7)).tap(); app.typeText("git status"); pausa(1); captura("panel-terminal", tema)
        abrirPanel("web")
        let puerto = algo("puerto-5173"); XCTAssert(puerto.waitForExistence(timeout: 10)); pausa(0.5); captura("panel-puertos", tema); puerto.tap()
        let comprar = app.webViews.buttons["Comprar"].firstMatch
        XCTAssert(comprar.waitForExistence(timeout: 15), "Debería verse la web del proyecto"); captura("panel-web", tema)
        // Señalar un elemento lo añade al mensaje.
        app.buttons["Seleccionar un elemento para referenciarlo en tu mensaje"].firstMatch.tap(); pausa(0.5); comprar.tap(); pausa(1)
        XCTAssert((algo("mensaje").value as? String)?.contains("#comprar") == true, "El elemento debería estar en el mensaje"); captura("panel-elemento", tema)
        algo("mensaje").tap(); app.typeKey("a", modifierFlags: .command); app.typeKey(.delete, modifierFlags: [])
        app.buttons["cerrar-panel"].firstMatch.tap(); XCTAssert(algo("panel").waitForNonExistence(timeout: 5))
    }
    /// Pegar una foto y un archivo, enviarlos, y cambiar de modelo.
    @MainActor private func adjuntos(_ tema: String) {
        let foto = NSImage(size: .init(width: 240, height: 160), flipped: false) { r in NSGradient(starting: .systemOrange, ending: .systemPurple)!.draw(in: r, angle: 40); return true }
        let portapapeles = NSPasteboard.general
        portapapeles.clearContents(); portapapeles.setData(NSBitmapImageRep(data: foto.tiffRepresentation!)!.representation(using: .png, properties: [:])!, forType: .png)
        algo("mensaje").tap(); app.typeKey("v", modifierFlags: .command)
        XCTAssert(algo("quitar-adjunto").waitForExistence(timeout: 10), "La foto pegada debería verse")
        portapapeles.clearContents(); portapapeles.writeObjects([NSURL(fileURLWithPath: "/System/Library/CoreServices/SystemVersion.plist")])
        app.typeKey("v", modifierFlags: .command)
        XCTAssert(app.buttons["Quitar SystemVersion.plist"].firstMatch.waitForExistence(timeout: 10), "El archivo pegado debería verse")
        // El texto se sigue pegando como texto.
        portapapeles.clearContents(); portapapeles.setString("Mira esta foto", forType: .string)
        app.typeKey("v", modifierFlags: .command)
        XCTAssertEqual(algo("mensaje").value as? String, "Mira esta foto")
        pausa(1); captura("adjuntos", tema)
        app.typeKey(.return, modifierFlags: [])
        XCTAssert(algo("quitar-adjunto").waitForNonExistence(timeout: 10)); XCTAssertEqual(algo("mensaje").value as? String, "")
        pausa(4); captura("adjuntos-enviados", tema)
        XCTAssert(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Ver ' AND label CONTAINS 'pegado-'")).firstMatch.exists, "La foto debería verse en el chat")
        // El botón abre el diálogo de elegir archivos.
        app.buttons["adjuntar"].firstMatch.tap()
        let cancelar = app.buttons["Cancelar"].firstMatch
        XCTAssert(cancelar.waitForExistence(timeout: 10)); cancelar.tap()
        algo("modelo").tap(); pausa(0.5); captura("modelo", tema, pantalla: true)
        app.menuItems["Sonnet 5.6"].firstMatch.tap()
        XCTAssert(app.descendants(matching: .any).matching(NSPredicate(format: "identifier == 'modelo' AND label CONTAINS 'Sonnet'")).firstMatch.waitForExistence(timeout: 10))
    }
    #endif

    // ---------- ayudas ----------
    @MainActor private func algo(_ id: String) -> XCUIElement { app.descendants(matching: .any).matching(identifier: id).firstMatch }
    @MainActor private func campo(_ id: String) -> XCUIElement { let c = algo(id); XCTAssert(c.waitForExistence(timeout: 20), id); return c }
    @MainActor private func escribir(_ c: XCUIElement, _ t: String) { XCTAssert(c.waitForExistence(timeout: 10)); c.tap(); c.typeText(t) }
    @MainActor private func pausa(_ s: Double) { RunLoop.current.run(until: Date(timeIntervalSinceNow: s)) }
    @MainActor private func abrirSesion(_ n: String) {
        let s = algo("sesion-\(n)")
        XCTAssert(s.waitForExistence(timeout: 10), n)
        #if os(macOS)
        // Lo que queda bajo la barra de estado cuenta como pulsable, pero el clic iría a la barra.
        func alcanza() -> Bool { s.isHittable && s.frame.maxY <= algo("uso").frame.minY }
        #else
        func alcanza() -> Bool { s.isHittable }
        #endif
        for _ in 0..<6 where !alcanza() {
            #if os(macOS)
            app.scrollViews.firstMatch.scroll(byDeltaX: 0, deltaY: -160)
            #else
            app.swipeUp(velocity: .slow)
            #endif
        }
        s.tap()
    }
    @MainActor private func volver() {
        #if os(iOS)
        app.navigationBars.buttons.element(boundBy: 0).tap(); pausa(0.8)
        #endif
    }
    @MainActor private func ir(_ s: String) {
        #if os(iOS)
        app.tabBars.buttons[s].firstMatch.tap()
        #else
        app.buttons["modo-\(s)"].firstMatch.tap()
        #endif
        pausa(0.5)
    }
    @MainActor private func captura(_ nombre: String, _ tema: String, pantalla: Bool = false) {
        #if os(macOS)
        let a = XCTAttachment(screenshot: pantalla ? XCUIScreen.main.screenshot() : app.windows.firstMatch.screenshot()), donde = "mac"
        #else
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot()), donde = "iphone"
        #endif
        a.name = "\(donde)-\(tema)-\(nombre)"; a.lifetime = .keepAlways; add(a)
    }
}
