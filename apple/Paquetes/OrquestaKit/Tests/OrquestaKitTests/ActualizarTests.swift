import Foundation
import Testing
@testable import OrquestaKit

@Suite("Actualizar") @MainActor struct ActualizarTests {
    @Test func cualEsPosterior() {
        #expect(esPosterior("1.10.0", a: "1.9.2")); #expect(esPosterior("2.0.0", a: "1.32.0")); #expect(esPosterior("1.32.1", a: "1.32.0"))
        #expect(!esPosterior("1.32.0", a: "1.32.0")); #expect(!esPosterior("1.31.9", a: "1.32.0"))
    }
    @Test func laOrdenAguantaEspaciosYComillas() {
        let o = ordenActualizar(guion: "/Applications/Orquesta nativa.app/x.sh", codigo: "/Users/ana/d'aquí", app: "/Applications/Orquesta nativa.app")
        #expect(o.contains(#"ORQ_CODIGO='/Users/ana/d'\''aquí' ORQ_APP='/Applications/Orquesta nativa.app' exec /bin/bash '/Applications/Orquesta nativa.app/x.sh'"#))
    }
    private func tienda(_ h: HTTPFalso) -> Tienda { Tienda(api: ClienteAPI(base: URL(string: "https://taller.example")!, token: "t", http: h), abre: AbridorFalso([])) }
    private func version(_ v: String, de ultima: String = "1.32.0") throws -> Evento {
        try JSONDecoder().decode(Evento.self, from: Data(#"{"t":"update","update":{"current":"\#(v)","latest":"\#(ultima)","newer":\#(v != ultima)}}"#.utf8))
    }
    @Test func alActualizarElServidorEsperaAQueVuelvaConLaNueva() async throws {
        let h = HTTPFalso { _ in (200, Data("{}".utf8), [:]) }, t = tienda(h)
        t.aplicar(try version("1.29.0"))
        let hecho = Task { await t.actualizarServidor() }
        #expect(await hasta { @MainActor in h.peticiones.count == 1 })
        #expect(t.puestaAlDia == .enMarcha)
        #expect(h.peticiones[0].url?.path() == "/api/actualizaciones/instalar" && h.peticiones[0].httpMethod == "POST")
        t.aplicar(try version("1.32.0")); await hecho.value
        #expect(t.puestaAlDia == .quieta)
    }
    @Test func siElServidorNoPuedeDiceElMotivo() async throws {
        let t = tienda(HTTPFalso { _ in (500, Data(#"{"error":"La instalación tiene cambios sin guardar"}"#.utf8), [:]) })
        t.aplicar(try version("1.29.0")); await t.actualizarServidor()
        #expect(t.puestaAlDia == .fallo("La instalación tiene cambios sin guardar"))
    }
    @Test func buscarPreguntaOtraVezYCuentaSiGitHubNoContesta() async throws {
        let h = HTTPFalso { _ in (200, Data(#"{"current":"1.29.0","latest":"1.32.0","newer":true}"#.utf8), [:]) }, t = tienda(h)
        await t.buscarActualizacion()
        #expect(h.peticiones.first?.url?.absoluteString.hasSuffix("/api/actualizaciones?force=1") == true)
        #expect(t.actualizacion?.newer == true && t.puestaAlDia == .quieta)
        let u = tienda(HTTPFalso { _ in (200, Data(#"{"current":"1.29.0","error":"GitHub no responde"}"#.utf8), [:]) })
        await u.buscarActualizacion(); #expect(u.puestaAlDia == .fallo("GitHub no responde"))
    }
}
