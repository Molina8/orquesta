import OrquestaKit
import SwiftUI
import Testing
@testable import OrquestaUI

@MainActor @Suite("Dibujos") struct DibujosTests {
    @Test func todosLosIconosSePintan() {
        #expect(trazosIconos.count > 100)
        for (n, d) in trazosIconos {
            let r = camino(leerTrazo(d)).boundingRect
            #expect(!r.isNull && r.minX > -1 && r.minY > -1 && r.maxX < 25 && r.maxY < 25 && max(r.width, r.height) > 5, "\(n): \(r)")
        }
        for n in emojis.values { #expect(trazosIconos[n] != nil, "\(n)") }
        let rotulo = camino(leerTrazo(trazoRotulo)).boundingRect
        #expect(abs(rotulo.width - cajaRotulo.width) < 80 && abs(rotulo.height - cajaRotulo.height) < 60, "\(rotulo)")
    }
    @Test func losLogotiposCabenEnSuCaja() {
        #expect(marcas.count == 4)
        for (n, d) in marcas {
            let r = camino(leerTrazo(d)).boundingRect
            #expect(r.minX > -0.6 && r.minY > -0.6 && r.maxX < 24.6 && r.maxY < 24.6 && r.width > 12, "\(n): \(r)")
        }
        #expect(trazosLogo.allSatisfy { !camino(leerTrazo($0.0)).isEmpty })
    }
    @Test func elEstiloNoPierdeTexto() {
        let t = conEstilo([Trozo("a "), Trozo("b", [.negrita, .codigo]), Trozo(" c", enlace: "https://example.com")])
        #expect(String(t.characters) == "a b c")
    }
}

#if os(macOS)
@Suite("Tamaño") struct AumentoTests {
    @Test func seAmpliaConTopeYSeRecuerda() throws {
        let nombre = "prueba-aumento-\(UUID().uuidString)", d = try #require(UserDefaults(suiteName: nombre))
        defer { d.removePersistentDomain(forName: nombre) }
        let a = Aumento(d); #expect(a.escala == 1)
        a.acercar(); a.acercar(); #expect(a.escala == 1.2); #expect(Aumento(d).escala == 1.2)
        for _ in 0..<20 { a.acercar() }; #expect(a.escala == Aumento.maximo)
        for _ in 0..<20 { a.alejar() }; #expect(a.escala == Aumento.minimo)
        a.normal(); #expect(Aumento(d).escala == 1)
    }
}
#endif
