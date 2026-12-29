#if os(macOS)
import XCTest

/// Enciende «Trabajar en este Mac» de verdad: instala el motor, entra en él y lo apaga. Solo en los Mac de usar y tirar de GitHub.
final class EsteMacTests: XCTestCase {
    @MainActor func testEncenderYApagar() throws {
        let e = ProcessInfo.processInfo.environment
        try XCTSkipIf(e["ORQ_PRUEBA_INSTALAR"] == nil, "Instala cosas: solo en GitHub")
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-tema", "oscuro", "-datos", "prueba-\(UUID().uuidString.prefix(8))", "-AppleLanguages", "(es)", "-AppleLocale", "es_ES", "-ApplePersistenceIgnoreState", "YES"]
        app.launchEnvironment = ["ORQ_GIT": e["ORQ_GIT"] ?? "", "ORQ_RAMA": e["ORQ_RAMA"] ?? ""]
        app.launch()
        func algo(_ id: String) -> XCUIElement { app.descendants(matching: .any).matching(identifier: id).firstMatch }
        func estado(_ t: String) -> XCUIElement { app.staticTexts.containing(NSPredicate(format: "label == %@ OR value == %@", t, t)).firstMatch }
        func captura(_ n: String) { let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); a.name = "mac-este-mac-\(n)"; a.lifetime = .keepAlways; add(a) }

        XCTAssert(algo("direccion").waitForExistence(timeout: 20))
        app.typeKey(",", modifierFlags: .command)
        let interruptor = algo("este-mac")
        XCTAssert(interruptor.waitForExistence(timeout: 10)); XCTAssert(estado("Apagado").waitForExistence(timeout: 10)); captura("apagado")
        interruptor.tap(); RunLoop.current.run(until: Date(timeIntervalSinceNow: 4)); captura("instalando")
        XCTAssert(estado("En marcha").waitForExistence(timeout: 300), "No se enciende: \(algo("este-mac-estado").value ?? "")")
        XCTAssert(estado("Claude Code").waitForExistence(timeout: 20))
        XCTAssert(algo("cambiar-carpeta").waitForExistence(timeout: 20), "Debería poderse elegir la carpeta de proyectos")
        // En este Mac nadie ha entrado en Claude: tiene que decirlo, no darlo por hecho.
        XCTAssert(estado("Sin iniciar sesión: abre la Terminal y escribe claude auth login").waitForExistence(timeout: 30)); captura("encendido")
        // Sin ningún otro servidor, la app se queda en este.
        let servidor = app.descendants(matching: .any).matching(NSPredicate(format: "identifier == 'servidor' AND label CONTAINS 'Este Mac'")).firstMatch
        XCTAssert(servidor.waitForExistence(timeout: 20), "Debería estar en «Este Mac»"); captura("en-uso")

        interruptor.tap(); app.buttons["Apagar"].firstMatch.tap()
        XCTAssert(estado("Apagado").waitForExistence(timeout: 60)); captura("apagado-otra-vez")
    }
}
#endif
