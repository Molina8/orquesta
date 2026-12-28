import Foundation
import Testing
@testable import OrquestaKit

@Suite("Contrato con el motor") struct ContratoTests {
    func leer<T: Decodable>(_ t: T.Type, _ f: String) throws -> T { try JSONDecoder().decode(t, from: ejemplo(f)) }

    @Test func rutasSueltas() throws {
        #expect(try leer(Version.self, "version").version == "1.28.0")
        #expect(try leer(Version.self, "version-sin-entrar").version == nil)
        #expect(try leer(DispositivoNuevo.self, "dispositivos-crear").token.hasPrefix("orq_"))
        let d = try leer(ListaDispositivos.self, "dispositivos").dispositivos
        #expect(d.count == 3); #expect(d[0].actual); #expect(d[2].ultimoUso == nil)
        #expect(try leer(ListaAgentes.self, "agentes").agents.map(\.id) == ["claude", "codex", "antigravity", "opencode"])
        #expect(try leer(ListaModelos.self, "modelos").models.first?.label == "Opus 5.6")
        #expect(try leer(TramoItems.self, "sesiones-items").items.count == 1)
        #expect(try leer(SalidaTarea.self, "sesiones-tarea").ultima == "212 de 640 fichas")
    }

    @Test func bots() throws {
        let b = try leer(ListaBots.self, "batutas").batutas
        #expect(b.map(\.nombre) == ["Timbal", "Corchea", "Celesta", "Carillón", "Triángulo"])
        #expect(b[0].fijada); #expect(b[2].grupo == "Web"); #expect(b[0].tareas.count == 2)
    }

    @Test func estado() throws {
        guard case .estado(let e) = try leer(Evento.self, "ws/state") else { Issue.record("no es un estado"); return }
        #expect(e.machine == "taller"); #expect(e.projects.count == 4); #expect(e.sessions.count == 13)
        #expect(e.sessions[0].pending[0].kind == .permiso); #expect(e.sessions[0].estado == .teNecesita)
        #expect(e.cuotas?.claude?.h5 == 41); #expect(e.system?.ram == 58); #expect(e.brake?.on == false)
        #expect(e.sessions[3].acp?.models.count == 2)
    }

    @Test(arguments: ["projects", "sessions", "snapshot", "items", "borrador", "batutas", "system", "cuotas", "gasto", "update", "notice", "externo", "pong"])
    func cadaMensajeSeConoce(_ f: String) throws {
        if case .desconocido = try leer(Evento.self, "ws/" + f) { Issue.record("\(f) no se reconoce") }
    }

    @Test func elChatSeLeeEntero() throws {
        guard case .foto(_, let items, let antes) = try leer(Evento.self, "ws/snapshot") else { Issue.record("no es una foto"); return }
        #expect(antes == 0); #expect(items.count == 16)
        #expect(items.last?.done == false)
        #expect(items.first { $0.agent != nil }?.agent?.durationMs == 42000)
    }

    @Test func loNuevoNoRompe() throws {
        let raro = Data(#"{"t":"algo-de-otra-version","x":1}"#.utf8)
        guard case .desconocido("algo-de-otra-version") = try JSONDecoder().decode(Evento.self, from: raro) else { Issue.record("debía ignorarse"); return }
        // Una sesión ilegible no se lleva por delante a las demás, y un estado nuevo no la hace ilegible.
        let lista = Data(#"{"t":"sessions","list":[{"id":7},{"id":"a","name":"A","cwd":"/","status":"levitando"}]}"#.utf8)
        guard case .sesiones(let s) = try JSONDecoder().decode(Evento.self, from: lista) else { Issue.record("no es una lista"); return }
        #expect(s.map(\.id) == ["a"]); #expect(s[0].estado == .desconocido)
    }
}
