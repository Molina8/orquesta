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
    #if os(macOS)
    /// El alto de una tabla dentro del chat, con su desplazamiento, su texto seleccionable y el ancho de la ventana.
    private func alto(_ celda: String, ancho: CGFloat = 600) -> CGFloat {
        let v = NSHostingView(rootView: MarkdownVista("| Orden | Pago | Encaje |\n|---|---|---|\n| 1 | \(celda) | Bien |\n| 2 | Corto | Bien |").frame(width: ancho).fixedSize(horizontal: false, vertical: true))
        v.frame = CGRect(x: 0, y: 0, width: ancho, height: 2000); v.layoutSubtreeIfNeeded()
        return v.fittingSize.height
    }
    @Test func lasFilasCrecenConElTexto() {
        let una = alto("Corto"), dos = alto("200-300 $ por proyecto sencillo, más mantenimiento"), muchas = alto(String(repeating: "una frase larga ", count: 20))
        #expect(dos > una + 10, "Con dos líneas, la tabla tiene que ser más alta: \(una) \(dos)")
        #expect(muchas > dos + 40, "\(dos) \(muchas)")
        #expect(alto("Corto", ancho: 150) == una, "Si no cabe, se desplaza de lado: no se estrecha")
    }
    #endif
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
