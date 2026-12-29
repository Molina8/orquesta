#if os(macOS)
import XCTest

/// Los dos sitios en la misma lista: se ve dónde está cada chat, se mueve de uno a otro y los nuevos nacen en el Mac.
/// Contra dos motores de demostración: 18990 hace de servidor y 18991 (motor-falso.mjs 18991 mac), de este Mac.
final class SitiosTests: XCTestCase {
    @MainActor private var app: XCUIApplication!
    @MainActor func testServidorYEsteMac() throws { try recorrer("oscuro") }
    @MainActor func testServidorYEsteMacEnClaro() throws { try recorrer("claro") }

    @MainActor private func recorrer(_ tema: String) throws {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["-tema", tema, "-datos", "prueba-\(UUID().uuidString.prefix(8))", "-baseEsteMac", "http://127.0.0.1:18991", "-AppleLanguages", "(es)", "-AppleLocale", "es_ES", "-ApplePersistenceIgnoreState", "YES"]
        app.launch()
        entrar("http://127.0.0.1:18990")
        let cocina = algo("sesion-Modo cocina con la pantalla encendida")
        XCTAssert(cocina.waitForExistence(timeout: 15))

        // Sin el Mac encendido ya se ve dónde está cada chat, y la cabecera lo dice.
        cocina.tap(); XCTAssert(trabaja(en: "taller")); pausa(1); captura("solo-servidor", tema)
        donde.tap(); XCTAssert(app.menuItems["Trabajar en este Mac…"].firstMatch.waitForExistence(timeout: 5)); captura("solo-servidor-menu", tema, pantalla: true); app.typeKey(.escape, modifierFlags: [])

        // Se añade este Mac: el servidor sigue siendo el elegido, sus chats siguen ahí y sus proyectos se traen solos.
        app.descendants(matching: .any).matching(identifier: "servidor").firstMatch.tap(); app.menuItems["Añadir servidor…"].firstMatch.tap()
        entrar("http://127.0.0.1:18991")
        XCTAssert(algo("estado-mac").waitForExistence(timeout: 15), "Este Mac debería estar abajo"); XCTAssert(cocina.exists, "Los chats del servidor deberían seguir en la lista")
        pausa(3); app.typeKey(",", modifierFlags: .command); pausa(1)
        app.typeKey("w", modifierFlags: .command); pausa(0.5); captura("lista", tema)

        // De taller al Mac. Tiene tareas en segundo plano: avisa de que se paran.
        cocina.tap(); XCTAssert(trabaja(en: "taller"))
        donde.tap(); let mover = opcion("Mover a Este Mac"); XCTAssert(mover.waitForExistence(timeout: 5)); captura("menu", tema, pantalla: true); mover.tap()
        let parar = app.buttons["Parar y mover"].firstMatch; XCTAssert(parar.waitForExistence(timeout: 5)); captura("aviso", tema); parar.tap()
        XCTAssert(algo("mudandose").waitForExistence(timeout: 5)); captura("moviendo", tema)
        XCTAssert(trabaja(en: "Este Mac", 30), "Debería acabar en Este Mac"); XCTAssert(algo("mudanza").waitForExistence(timeout: 10), "El chat debería decir que se ha movido")
        pausa(1); captura("movida", tema)
        // Y se sigue usando.
        algo("mensaje").tap(); algo("mensaje").typeText("Sigue aqui"); app.buttons["enviar"].firstMatch.tap()
        XCTAssert(app.staticTexts.containing(NSPredicate(format: "label CONTAINS 'demostración' OR value CONTAINS 'demostración'")).firstMatch.waitForExistence(timeout: 20))

        // Un chat nuevo nace en el Mac sin elegir nada.
        app.typeKey("n", modifierFlags: .command)
        let enMac = algo("nueva-en-mac"); XCTAssert(enMac.waitForExistence(timeout: 10)); XCTAssert(enMac.isSelected, "Debería venir elegido Este Mac"); pausa(1); captura("nueva", tema)
        algo("mensaje").tap(); algo("mensaje").typeText("Prueba ego lite"); app.buttons["enviar"].firstMatch.tap()
        XCTAssert(algo("sesion-Prueba ego lite").waitForExistence(timeout: 15)); XCTAssert(trabaja(en: "Este Mac")); pausa(3); captura("nueva-creada", tema)

        // Y de vuelta al servidor.
        cocina.tap(); XCTAssert(trabaja(en: "Este Mac")); donde.tap(); opcion("Mover a taller").tap()
        XCTAssert(trabaja(en: "taller", 30), "Debería volver a taller"); pausa(1); captura("de-vuelta", tema)
        // La que dirige a otras no se mueve, y dice por qué.
        algo("sesion-Buscador por género y década").tap(); XCTAssert(trabaja(en: "taller")); donde.tap(); pausa(0.5); captura("no-se-mueve", tema, pantalla: true); app.typeKey(.escape, modifierFlags: [])
    }

    // ---------- ayudas ----------
    @MainActor private var donde: XCUIElement { algo("donde-trabaja") }
    @MainActor private func trabaja(en sitio: String, _ s: Double = 10) -> Bool {
        app.descendants(matching: .any).matching(NSPredicate(format: "identifier == 'donde-trabaja' AND label CONTAINS %@", "Trabaja en \(sitio)")).firstMatch.waitForExistence(timeout: s)
    }
    @MainActor private func opcion(_ t: String) -> XCUIElement { app.menuItems.matching(NSPredicate(format: "title BEGINSWITH %@ OR label BEGINSWITH %@", t, t)).firstMatch }
    @MainActor private func entrar(_ u: String) {
        let d = algo("direccion"); XCTAssert(d.waitForExistence(timeout: 20))
        // Dentro de la hoja, XCUITest no da los campos por tocables aunque lo sean: se pulsa en su sitio, con el ratón.
        pausa(1); pulsar(d); d.typeText(u)
        let c = algo("clave"); for _ in 0..<4 { pulsar(c); pausa(0.5); if c.value(forKey: "hasKeyboardFocus") as? Bool == true { break }; captura("sin-foco", "aviso", pantalla: true) }; c.typeText("demo"); pausa(0.3); pulsar(app.buttons["entrar"].firstMatch)
        if !d.waitForNonExistence(timeout: 15) { captura("no-entra", "fallo", pantalla: true) }
        XCTAssert(!d.exists, "Debería entrar en \(u)")
    }
    @MainActor private func pulsar(_ e: XCUIElement) { e.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap() }
    @MainActor private func algo(_ id: String) -> XCUIElement { app.descendants(matching: .any).matching(identifier: id).firstMatch }
    @MainActor private func pausa(_ s: Double) { RunLoop.current.run(until: Date(timeIntervalSinceNow: s)) }
    @MainActor private func captura(_ n: String, _ tema: String, pantalla: Bool = false) {
        let a = XCTAttachment(screenshot: pantalla ? XCUIScreen.main.screenshot() : app.windows.firstMatch.screenshot())
        a.name = "sitios-\(tema)-\(n)"; a.lifetime = .keepAlways; add(a)
    }
}
#endif
