import Foundation
import Testing
@testable import OrquestaKit

@Suite("Accesos guardados") struct AccesosTests {
    private func archivo() -> URL { FileManager.default.temporaryDirectory.appendingPathComponent("accesos-\(UUID().uuidString)/accesos.json") }
    private struct Cerrado: Llavero { // el llavero del Mac cuando la app acaba de actualizarse
        func leer(_ c: String) throws -> String? { throw CocoaError(.fileReadNoPermission) }
        func guardar(_ t: String, _ c: String) throws {}
        func borrar(_ c: String) throws { throw CocoaError(.fileReadNoPermission) }
    }
    @Test func siguenAhiAlVolverAAbrirYSoloLosLeeTuUsuario() throws {
        let f = archivo(); try LlaveroArchivo(archivo: f, anterior: Cerrado()).guardar("uno", "a"); try LlaveroArchivo(archivo: f).guardar("dos", "b")
        let otra = LlaveroArchivo(archivo: f, anterior: Cerrado())
        #expect(try otra.leer("a") == "uno"); #expect(try otra.leer("b") == "dos")
        #expect(try FileManager.default.attributesOfItem(atPath: f.path)[.posixPermissions] as? Int == 0o600)
        #expect(try FileManager.default.contentsOfDirectory(atPath: f.deletingLastPathComponent().path) == ["accesos.json"])
        try otra.borrar("a"); #expect(try LlaveroArchivo(archivo: f).leer("a") == nil); #expect(try LlaveroArchivo(archivo: f).leer("b") == "dos")
    }
    @Test func traeLosQueEstabanEnElLlavero() throws {
        let f = archivo(), viejo = LlaveroEnMemoria(); try viejo.guardar("t", "a")
        #expect(try LlaveroArchivo(archivo: f, anterior: viejo).leer("a") == "t")
        #expect(try LlaveroArchivo(archivo: f).leer("a") == "t") // ya no le hace falta el otro
        #expect(try LlaveroArchivo(archivo: f, anterior: viejo).leer("nadie") == nil)
    }
}
