#if os(macOS)
import XCTest

/// El botón «Actualizar» de la app abre la Terminal con su guion. Aquí, con una carpeta que no existe, para que se pare ahí.
/// La actualización entera la prueba el trabajo «Actualizar la app del Mac» de .github/workflows/apple.yml.
final class ActualizarTests: XCTestCase {
    @MainActor func testAbreLaTerminal() throws {
        try XCTSkipIf(ProcessInfo.processInfo.environment["ORQ_PRUEBA_INSTALAR"] == nil, "Abre y cierra la Terminal: solo en GitHub")
        continueAfterFailure = false
        let app = XCUIApplication(), terminal = XCUIApplication(bundleIdentifier: "com.apple.Terminal")
        app.launchArguments = ["-tema", "oscuro", "-datos", "prueba-\(UUID().uuidString.prefix(8))", "-codigo", "/no/existe", "-AppleLanguages", "(es)", "-AppleLocale", "es_ES", "-ApplePersistenceIgnoreState", "YES"]
        app.launch()
        func algo(_ id: String) -> XCUIElement { app.descendants(matching: .any).matching(identifier: id).firstMatch }
        XCTAssert(algo("direccion").waitForExistence(timeout: 20))
        algo("direccion").tap(); algo("direccion").typeText("http://127.0.0.1:18990")
        algo("clave").tap(); algo("clave").typeText("demo"); app.buttons["entrar"].firstMatch.tap()
        XCTAssert(algo("sesion-Carrito que no pierde los discos").waitForExistence(timeout: 20))
        app.typeKey(",", modifierFlags: .command)
        let boton = algo("actualizar-app")
        XCTAssert(boton.waitForExistence(timeout: 10))
        for _ in 0..<8 where !boton.isHittable { app.scrollViews.element(boundBy: 0).scroll(byDeltaX: 0, deltaY: -300) }
        boton.tap()
        XCTAssert(terminal.wait(for: .runningForeground, timeout: 30), "Debería abrirse la Terminal")
        let dicho = terminal.textViews.matching(NSPredicate(format: "value CONTAINS 'No encuentro el código de Orquesta en /no/existe'")).firstMatch
        let bien = dicho.waitForExistence(timeout: 30)
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); a.name = "mac-actualizar-terminal"; a.lifetime = .keepAlways; add(a)
        XCTAssert(bien, "La Terminal debería ejecutar el guion")
        terminal.terminate()
    }
}
#endif
