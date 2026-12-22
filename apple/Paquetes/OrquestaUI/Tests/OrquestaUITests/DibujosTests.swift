import OrquestaKit
import SwiftUI
import Testing
@testable import OrquestaUI

@MainActor @Suite("Dibujos") struct DibujosTests {
    @Test func todosLosSímbolosExisten() {
        for (nombre, simbolo) in simbolos {
            #if canImport(UIKit)
            #expect(UIImage(systemName: simbolo) != nil, "\(nombre): \(simbolo)")
            #else
            #expect(NSImage(systemSymbolName: simbolo, accessibilityDescription: nil) != nil, "\(nombre): \(simbolo)")
            #endif
        }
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
