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
    /// Lo que mide una tabla de una columna y una fila, sin nadie que le limite el ancho (como dentro de su desplazamiento).
    private func medida(_ texto: String) throws -> CGSize {
        let r = ImageRenderer(content: Rejilla(cabecera: [[Trozo("Pago")]], filas: [[[Trozo(texto)]]], lados: [.izquierda])), i = try #require(r.cgImage)
        return CGSize(width: i.width, height: i.height)
    }
    @Test func lasFilasCrecenConElTexto() throws {
        let una = try medida("Corto"), dos = try medida("200-300 $ por proyecto sencillo, más mantenimiento"), muchas = try medida(String(repeating: "una frase larga ", count: 20))
        #expect(dos.width <= 341 && muchas.width <= 341, "\(dos) \(muchas)")
        #expect(dos.height > una.height + 10, "Con dos líneas, la fila tiene que ser más alta: \(una) \(dos)")
        #expect(muchas.height > dos.height + 40, "\(dos) \(muchas)")
    }
}
