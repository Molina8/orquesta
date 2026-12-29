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
        // ⌘+ lo hace todo más grande, ⌘− más pequeño y ⌘0 lo deja como venía.
        let normal = carrito.frame.height
        for _ in 0..<3 { app.typeKey("+", modifierFlags: .command) }
        pausa(1); XCTAssertGreaterThan(carrito.frame.height, normal + 3, "⌘+ debería ampliar"); captura("ampliada", tema)
        app.typeKey("0", modifierFlags: .command); pausa(0.5); XCTAssertEqual(carrito.frame.height, normal, accuracy: 0.5, "⌘0 debería volver al tamaño normal")
        app.typeKey("-", modifierFlags: .command); pausa(0.5); XCTAssertLessThan(carrito.frame.height, normal, "⌘− debería reducir"); app.typeKey("0", modifierFlags: .command)
        // Más pequeña que la pantalla, para que tenga adónde agrandarse y adónde volver.
        let ventana = app.windows.firstMatch, entera = ventana.frame
        let esquina = ventana.coordinate(withNormalizedOffset: .init(dx: 1, dy: 1)).withOffset(.init(dx: -3, dy: -3))
        esquina.press(forDuration: 0.3, thenDragTo: esquina.withOffset(.init(dx: -120, dy: -80))); pausa(0.5)
        XCTAssertLessThan(ventana.frame.width, entera.width, "La ventana debería encoger")
        let antes = ventana.frame, agarre = ventana.coordinate(withNormalizedOffset: .init(dx: 0.6, dy: 0)).withOffset(.init(dx: 0, dy: 26))
        agarre.press(forDuration: 0.3, thenDragTo: agarre.withOffset(.init(dx: 40, dy: 30))); pausa(0.5)
        XCTAssertNotEqual(ventana.frame.origin, antes.origin, "La ventana debería moverse")
        // Con doble clic se agranda, y con otro vuelve a como estaba.
        let movida = ventana.frame
        agarre.doubleClick(); pausa(1.5); XCTAssertNotEqual(ventana.frame, movida, "Con doble clic debería agrandarse")
        agarre.doubleClick(); pausa(1.5); XCTAssertEqual(ventana.frame, movida, "Con otro doble clic debería volver a su sitio")
        agarre.doubleClick(); pausa(1) // y el resto, con la pantalla entera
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
        // La última celda de la tabla ocupa varias líneas: la fila crece con ella y no se corta ni pisa lo de debajo.
        let celda = textoCon("con el pulgar"), encima = textoCon("Índice por género y década"), debajo = textoCon("La consulta ya funciona")
        XCTAssertGreaterThan(celda.frame.height, encima.frame.height * 1.5, "La celda larga debería partir línea")
        // Entre el texto y el párrafo van el margen de la celda (6) y el hueco entre bloques (11).
        XCTAssertGreaterThan(debajo.frame.minY - celda.frame.maxY, 12, "La tabla corta su última fila: \(celda.frame) \(debajo.frame)")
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
        // Hay una versión nueva: se actualiza el servidor, que se reinicia, y la app vuelve a entrar sola.
        let actualizar = algo("actualizar-servidor")
        for _ in 0..<8 where !(actualizar.exists && actualizar.isHittable) {
            #if os(macOS)
            app.scrollViews.element(boundBy: 0).scroll(byDeltaX: 0, deltaY: -300)
            #else
            app.swipeUp()
            #endif
        }
        pausa(1); captura("version", tema, pantalla: true)
        actualizar.tap()
        let ahora = app.buttons["Actualizar ahora"].firstMatch
        XCTAssert(ahora.waitForExistence(timeout: 10)); pausa(0.5); captura("version-pregunta", tema, pantalla: true); ahora.tap()
        XCTAssert(textoCon("Actualizando…").waitForExistence(timeout: 5)); captura("version-actualizando", tema, pantalla: true)
        let puesta = app.descendants(matching: .any).matching(NSPredicate(format: "identifier == 'version-Servidor' AND (label == '2.0.0' OR value == '2.0.0')")).firstMatch
        XCTAssert(puesta.waitForExistence(timeout: 30), "El servidor debería volver con la versión nueva")
        XCTAssertFalse(algo("actualizar-servidor").exists, "Ya está al día"); captura("version-al-dia", tema, pantalla: true)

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
        // Un toque a mitad de la animación de entrar se pierde: si sigue en la misma pantalla, se repite.
        let antes = app.navigationBars.firstMatch.identifier
        for _ in 0..<3 { app.navigationBars.buttons.element(boundBy: 0).tap(); pausa(0.8); if app.navigationBars.firstMatch.identifier != antes { break } }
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
