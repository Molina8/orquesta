import Foundation
import Testing
@testable import OrquestaKit

@Suite("Trazos SVG") struct TrazoTests {
    @Test func órdenesBásicas() {
        #expect(leerTrazo("M1 2L3 4H5V6Z") == [.mover(1, 2), .linea(3, 4), .linea(5, 4), .linea(5, 6), .cerrar])
        #expect(leerTrazo("m1 1 2 0-1-1z m1 0") == [.mover(1, 1), .linea(3, 1), .linea(2, 0), .cerrar, .mover(2, 1)], "tras cerrar se vuelve al principio del trazo")
        #expect(leerTrazo("M0 0c1 1 2 2 3 3s2 2 3 3") == [.mover(0, 0), .curva(1, 1, 2, 2, 3, 3), .curva(4, 4, 5, 5, 6, 6)])
        #expect(leerTrazo("M.5.5l1e1-.5") == [.mover(0.5, 0.5), .linea(10.5, 0)])
    }
    @Test func cuadráticas() { #expect(leerTrazo("M0 0Q3 3 6 0") == [.mover(0, 0), .curva(2, 2, 4, 2, 6, 0)]) }
    @Test func arcosConLasMarcasPegadas() throws {
        // «01» son dos marcas (0 y 1) y luego empieza el destino, como en los logotipos comprimidos.
        let o = leerTrazo("M0 0a5 5 0 0110 0")
        guard case .curva(_, _, _, _, let x, let y)? = o.last else { Issue.record("sin arco"); return }
        #expect(abs(x - 10) < 1e-6 && abs(y) < 1e-6)
        // Medio círculo hacia arriba: pasa por (5, -5).
        #expect(o.contains { if case .curva(_, _, _, _, let a, let b) = $0 { abs(a - 5) < 1e-6 && abs(b + 5) < 1e-6 } else { false } })
    }
    @Test func unTrazoRotoNoSeCuelga() { #expect(leerTrazo("M1 x").isEmpty); #expect(leerTrazo("").isEmpty) }
}
