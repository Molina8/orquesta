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
        #endif

        for (nombre, boton) in [("Exportar recetas a PDF", "responder"), ("Mapa sin conexión", "aprobar"), ("Clave del servicio de fotos", "")] {
            volver(); abrirSesion(nombre)
            if !boton.isEmpty { XCTAssert(app.buttons[boton].firstMatch.waitForExistence(timeout: 10)) } else { XCTAssert(algo("secreto").waitForExistence(timeout: 10)) }
            pausa(1); captura(["responder": "pregunta", "aprobar": "plan"][boton] ?? "secreto", tema)
        }
        volver(); abrirSesion("Buscador por género y década"); pausa(1.5); captura("markdown", tema)
        // Lo que sigue en segundo plano: qué es, lo último que ha escrito y, al abrirlo, su salida.
        volver(); abrirSesion("Modo cocina con la pantalla encendida")
        let tarea = algo("tarea-Comprobar que ninguna receta se corta")
        XCTAssert(tarea.waitForExistence(timeout: 10)); XCTAssert(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'de 640 fichas'")).firstMatch.waitForExistence(timeout: 10), "Debería verse lo último que ha escrito")
        pausa(1); XCTAssertFalse(app.buttons["Ir al final"].firstMatch.exists, "Ya está al final"); captura("tareas", tema)
        tarea.tap(); XCTAssert(textoCon("npm run comprobar").waitForExistence(timeout: 10)); XCTAssert(textoCon("Comprobando las fichas").waitForExistence(timeout: 10))
        pausa(1); captura("tarea-abierta", tema)
        volver(); ir("Bots")
        let timbal = algo("bot-Timbal")
        XCTAssert(timbal.waitForExistence(timeout: 10))
        pausa(1); captura("bots", tema)
        timbal.tap(); XCTAssert(algo("mensaje").waitForExistence(timeout: 10)); pausa(1.5); captura("chat-bot", tema)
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
    @MainActor private func textoCon(_ t: String) -> XCUIElement { app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@ OR value CONTAINS %@", t, t)).firstMatch }
    @MainActor private func campo(_ id: String) -> XCUIElement { let c = algo(id); XCTAssert(c.waitForExistence(timeout: 20), id); return c }
    @MainActor private func escribir(_ c: XCUIElement, _ t: String) { XCTAssert(c.waitForExistence(timeout: 10)); c.tap(); c.typeText(t) }
    @MainActor private func pausa(_ s: Double) { RunLoop.current.run(until: Date(timeIntervalSinceNow: s)) }
    @MainActor private func abrirSesion(_ n: String) {
        let s = algo("sesion-\(n)")
        XCTAssert(s.waitForExistence(timeout: 10), n)
        for _ in 0..<6 where !s.isHittable {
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
