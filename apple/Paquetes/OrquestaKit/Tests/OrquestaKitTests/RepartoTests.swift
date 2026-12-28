#if canImport(CoreGraphics)
import CoreGraphics
#endif
import Foundation
import Testing
@testable import OrquestaKit

@Suite("Reparto de la ventana") struct RepartoTests {
    private let zona = CGRect(x: 0, y: 0, width: 1200, height: 800)
    private func marcos(_ r: Reparto?, _ z: CGRect? = nil) -> [String: CGRect] { Dictionary(uniqueKeysWithValues: r?.colocar(en: z ?? zona).marcos.map { ($0.id, $0.marco) } ?? []) }

    @Test func seSueltaACadaLado() {
        let uno = Reparto.chat("a")
        #expect(uno.poniendo("b", .derecha, de: "a").ids == ["a", "b"]); #expect(uno.poniendo("b", .izquierda, de: "a").ids == ["b", "a"])
        let abajo = marcos(uno.poniendo("b", .abajo, de: "a"))
        #expect(abajo["a"] == CGRect(x: 0, y: 0, width: 1200, height: 400)); #expect(abajo["b"] == CGRect(x: 0, y: 400, width: 1200, height: 400))
        #expect(uno.poniendo("b", .arriba, de: "a").ids == ["b", "a"])
    }
    @Test func seParteSoloElQueSeñalas() {
        let m = marcos(Reparto.chat("a").poniendo("b", .derecha, de: "a").poniendo("c", .abajo, de: "b").poniendo("d", .derecha, de: "a"))
        #expect(m["a"]?.width == 300); #expect(m["d"]?.minX == 300); #expect(m["b"] == CGRect(x: 600, y: 0, width: 600, height: 400)); #expect(m["c"] == CGRect(x: 600, y: 400, width: 600, height: 400))
    }
    @Test func caberCabenLasQueQuieras() {
        var r = Reparto.chat("0")
        for n in 1..<9 { r = r.poniendo("\(n)", .derecha, de: "\(n - 1)") }
        #expect(r.ids.count == 9); #expect(r.minimo.width == 9 * Reparto.minimo.width)
        // No caben a lo ancho: ninguna baja del mínimo, y no se pisan.
        let m = r.colocar(en: CGRect(origin: .zero, size: r.minimo)).marcos.map(\.marco)
        #expect(m.allSatisfy { $0.width >= Reparto.minimo.width - 0.01 }); #expect(zip(m, m.dropFirst()).allSatisfy { abs($0.maxX - $1.minX) < 0.01 })
    }
    @Test func moverUnaNoLaRepite() {
        let r = Reparto.chat("a").poniendo("b", .derecha, de: "a").poniendo("c", .derecha, de: "b")
        #expect(r.poniendo("a", .derecha, de: "c").ids == ["b", "c", "a"]); #expect(r.poniendo("a", .abajo, de: "a") == r)
        #expect(r.poniendo("c", .izquierda, de: "no está").ids == ["c", "a", "b"], "sin destino, al borde de todo")
    }
    @Test func alBordeDeTodo() {
        let m = marcos(Reparto.chat("a").poniendo("b", .derecha, de: "a").poniendo("c", .abajo, de: nil))
        #expect(m["c"]?.width == 1200); #expect(m["a"]?.width == 600)
    }
    @Test func quitarDejaSuSitioALasOtras() {
        let r = Reparto.chat("a").poniendo("b", .derecha, de: "a").poniendo("c", .abajo, de: "b")
        #expect(r.quitando("c") == Reparto.chat("a").poniendo("b", .derecha, de: "a")); #expect(marcos(r.quitando("a"))["b"]?.width == 1200)
        #expect(Reparto.chat("a").quitando("a") == nil); #expect(r.quitando("x") == r)
        #expect(r.solo { $0 == "c" } == .chat("c")); #expect(r.solo { _ in false } == nil)
    }
    @Test func enElCentroSeCambia() {
        let r = Reparto.chat("a").poniendo("b", .derecha, de: "a")
        #expect(r.cambiando("a", por: "z").ids == ["z", "b"]); #expect(r.cambiando("a", por: "b").ids == ["b", "a"], "si ya se ve, se cambian el sitio")
    }
    @Test func seAgrandaTirandoDelBorde() throws {
        let r = Reparto.chat("a").poniendo("b", .derecha, de: "a").poniendo("c", .derecha, de: "b")
        let ancha = CGRect(x: 0, y: 0, width: 2400, height: 800), borde = try #require(r.colocar(en: ancha).bordes.first)
        #expect(borde.eje == .fila); #expect(borde.marco.minX == 1200)
        let m = marcos(r.moviendo(borde, hasta: 1400), ancha)
        #expect(abs(m["a"]!.width - 1400) < 0.01); #expect(abs(m["b"]!.width - 400) < 0.01); #expect(abs(m["c"]!.minX - 1800) < 0.01, "la de más allá no se mueve")
        #expect(abs(marcos(r.moviendo(borde, hasta: 5), ancha)["a"]!.width - Reparto.minimo.width) < 0.01, "nunca menos del mínimo")
        #expect(abs(marcos(r.moviendo(borde, hasta: 1400).igualando(borde), ancha)["a"]!.width - 800) < 0.01)
    }
    @Test func dondeSeSuelta() {
        let r = Reparto.chat("a").poniendo("b", .derecha, de: "a")
        func en(_ x: CGFloat, _ y: CGFloat) -> DondeCae? { r.destino(CGPoint(x: x, y: y), en: zona) }
        #expect(en(300, 400) == DondeCae(chat: "a", lado: nil, marco: CGRect(x: 0, y: 0, width: 600, height: 800)))
        #expect(en(560, 400) == DondeCae(chat: "a", lado: .derecha, marco: CGRect(x: 300, y: 0, width: 300, height: 800)))
        #expect(en(900, 760)?.lado == .abajo); #expect(en(900, 60)?.lado == .arriba); #expect(en(640, 400) == DondeCae(chat: "b", lado: .izquierda, marco: CGRect(x: 600, y: 0, width: 300, height: 800)))
        #expect(en(300, 798) == DondeCae(chat: nil, lado: .abajo, marco: CGRect(x: 0, y: 400, width: 1200, height: 400)), "pegado al borde, para todo el ancho")
        #expect(Reparto.chat("a").destino(CGPoint(x: 300, y: 798), en: zona)?.chat == "a")
        #expect(en(-5, 10) == nil)
    }
    @Test func solaEligeElSitioMasAncho() {
        var r = Reparto.chat("a")
        for x in ["b", "c", "d"] { r = r.añadiendo(x, en: CGRect(x: 0, y: 0, width: 740, height: 640)) }
        let m = marcos(r, CGRect(x: 0, y: 0, width: 740, height: 640))
        #expect(m.values.allSatisfy { $0.size == CGSize(width: 370, height: 320) }, "cuatro en una ventana pequeña: dos y dos")
        #expect(r.añadiendo("a", en: zona) == r)
        #expect(marcos(Reparto.chat("a").añadiendo("b", en: CGRect(x: 0, y: 0, width: 390, height: 640)), CGRect(x: 0, y: 0, width: 390, height: 640))["b"]?.minY == 320, "si es estrecho, debajo")
    }
    @Test func seGuardaYSeLee() throws {
        let r = Reparto.chat("a").poniendo("b", .derecha, de: "a").poniendo("c", .abajo, de: "b")
        #expect(try JSONDecoder().decode(Reparto.self, from: JSONEncoder().encode(r)) == r)
    }
}
