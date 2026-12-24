import Foundation
import Testing
@testable import OrquestaKit

private let entorno = ProcessInfo.processInfo.environment

/// Contra un motor en marcha (de prueba): ORQ_PRUEBA_URL y ORQ_PRUEBA_CLAVE. Sin ellos, no se pasa.
@Suite("Con un motor de verdad", .enabled(if: entorno["ORQ_PRUEBA_URL"] != nil), .timeLimit(.minutes(1))) @MainActor struct MotorTests {
    @Test func entrarVerElEstadoYQuedarseSinAcceso() async throws {
        let base = try normalizarDireccion(entorno["ORQ_PRUEBA_URL"]!)
        let publica = ClienteAPI(base: base, token: nil)
        await #expect(throws: ErrorAPI.claveMala) { try await publica.entrar(clave: "no es esta", nombre: "Prueba") }
        let d = try await publica.entrar(clave: entorno["ORQ_PRUEBA_CLAVE"]!, nombre: "Prueba de OrquestaKit")
        let api = ClienteAPI(base: base, token: d.token)
        #expect(try await api.version().version != nil)
        #expect(try await api.dispositivos().contains { $0.actual && $0.nombre == "Prueba de OrquestaKit" })
        #expect(try await !api.agentes().isEmpty)
        #expect(try await !api.modelos().isEmpty)
        let foto = Data((0..<2000).map { UInt8($0 % 251) }), a = try await api.subir(foto, nombre: "mañana & tarde.png", sesion: nil)
        #expect(a.path.hasSuffix(".png")); #expect(try await api.imagen(a.url) == foto)

        let t = Tienda(api: api)
        t.arrancar()
        #expect(await hasta { @MainActor in t.lista && t.fase == .conectada })
        #expect(!t.maquina.isEmpty)
        #expect(await hasta { @MainActor in t.bots != nil })
        // Al revocarlo se corta la conexión abierta y la app se entera, sin seguir insistiendo.
        try await api.revocar(d.id)
        #expect(await hasta { @MainActor in t.fase == .sinAcceso })
        t.parar()
    }
}
