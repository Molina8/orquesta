import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import Testing
@testable import OrquestaKit

private func proy(_ id: String, _ ruta: String, _ nombre: String = "P") -> Proyecto {
    try! JSONDecoder().decode(Proyecto.self, from: JSONEncoder().encode(["id": id, "name": nombre, "path": ruta]))
}

@Suite struct SitiosTests {
    @Test func unaSolaListaConLoDeLosDosSitios() {
        let l = ListaUnida(servidor: ([proy("a", "/home/ana/proyectos/tienda"), proy("b", "/home/ana/notas")], [ses("1", ["projectId": "a"])]),
                           mac: ([proy("a", "/Users/ana/proyectos/tienda"), proy("z", "/Users/ana/notas"), proy("m", "/Users/ana/solo-mac")], [ses("2", ["projectId": "z"]), ses("3", ["projectId": "m"])]))
        #expect(l.proyectos.map(\.id) == ["a", "b", "m"])
        #expect(l.sesiones.map(\.id) == ["1", "2", "3"])
        #expect(l.sesiones.map(\.projectId) == ["a", "b", "m"]) // la de «notas» del Mac cuelga del mismo proyecto que las del servidor
        #expect(l.enMac == ["a": "a", "b": "z", "m": "m"])
    }
    @Test func sinMacSeQuedaComoEstaba() {
        let l = ListaUnida(servidor: ([proy("a", "/x")], [ses("1", ["projectId": "a"])]), mac: nil)
        #expect(l.proyectos.count == 1 && l.sesiones.count == 1 && l.enMac.isEmpty)
    }
    @Test func unaSesionEnLosDosALaVezSaleUnaVez() {
        #expect(ListaUnida(servidor: ([], [ses("1")]), mac: ([], [ses("1"), ses("2")])).sesiones.map(\.id) == ["1", "2"])
    }
    @Test func laMudanzaSeVeDondePaso() {
        let s = ses("x", ["mudanzas": [["de": "taller", "a": "Este Mac", "at": 25], ["de": "Este Mac", "a": "taller", "at": 99]]])
        let (b, _) = agruparChat([item("1", "user", ["text": "hola"], ts: 10), item("2", "assistant", ["text": "a"], ts: 20), item("3", "user", ["text": "sigue"], ts: 30), item("4", "assistant", ["text": "b"], ts: 40)], s)
        #expect(b.map(\.clase) == ["usuario", "texto", "cierre", "evento", "usuario", "texto", "cierre", "evento"])
        guard case .evento(let i) = b[3] else { Issue.record("no es un evento"); return }
        #expect(i.text == "Movida de taller a Este Mac" && i.event == "mudanza")
        // Lo que pasó antes de lo que se ha cargado no se enseña.
        #expect(agruparChat([item("3", "user", ["text": "sigue"], ts: 30)], s).bloques.map(\.clase) == ["usuario", "evento"])
    }
    @Test func loQueNoSeMueveDicePorQue() {
        let madre = ses("m"), hija = ses("h", ["parentId": "m"]), suelta = ses("s"), huerfana = ses("x", ["parentId": "ya-no-esta"]), todas = [madre, hija, suelta, huerfana]
        #expect(porQueNoSeMueve(suelta, entre: todas) == nil); #expect(porQueNoSeMueve(huerfana, entre: todas) == nil)
        #expect(porQueNoSeMueve(madre, entre: todas) == "Dirige a otras sesiones"); #expect(porQueNoSeMueve(hija, entre: todas) == "La dirige otra sesión")
        #expect(porQueNoSeMueve(ses("c", ["agent": "codex"]), entre: todas) != nil); #expect(porQueNoSeMueve(ses("b", ["batutaId": "b"]), entre: todas) != nil)
    }
    @MainActor @Test func esteMacVaJuntoAlServidorYNoSeElige() throws {
        let l = ListaServidores(archivo: FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString), llavero: LlaveroEnMemoria())
        let mac = try l.añadir(nombre: "Este Mac", base: baseEsteMac, dispositivo: "m", token: "m")
        #expect(l.elegido == mac) // si es el único, es el que hay
        let taller = try l.añadir(nombre: "taller", base: URL(string: "http://taller:8110")!, dispositivo: "t", token: "t")
        #expect(l.elegido == taller)
        l.elegir(mac); #expect(l.elegido == taller && l.esteMac == mac)
        l.quitar(taller); #expect(l.elegido == mac)
    }
}

/// Un motor de mentira que solo sabe de traslados.
private final class Lado: @unchecked Sendable {
    let cerrojo = NSLock()
    var proyectos: [(id: String, ruta: String, commit: String?)], sesion: Bool? = true, hechos: [String] = [], llega = Data(), fallan: [String: Int] = [:], cortes: [String: Int] = [:]
    /// Con ella hace de un Mac: dónde van los proyectos y si se ha elegido.
    var carpeta: (ruta: String, elegida: Bool)?
    let paquete = Data((0..<2500).map { UInt8($0 % 251) }), nombre: String
    init(_ n: String, _ p: [(String, String, String?)]) { nombre = n; proyectos = p.map { (id: $0.0, ruta: $0.1, commit: $0.2) } }
    func haHecho() -> [String] { cerrojo.withLock { hechos } }
    func extremo() -> Extremo {
        Extremo(api: ClienteAPI(base: URL(string: "http://\(nombre)")!, token: "t", http: HTTPFalso { [self] r in try cerrojo.withLock { try contestar(r) } }), nombre: nombre)
    }
    private func contestar(_ r: URLRequest) throws -> (Int, Data, [String: String]) {
        let ruta = r.url!.path, m = r.httpMethod!, fin = ruta.split(separator: "/").last.map(String.init) ?? "", c = (r.httpBody.flatMap { try? JSONDecoder().decode(JSON.self, from: $0) }) ?? .nulo
        let clave = m == "GET" && fin == "traslados" ? "resumen" : m == "DELETE" ? "tirar" : m == "PUT" ? "subir" : fin == "traslados" ? (c["sesion"].cadena.map { "sesion " + $0 } ?? "proyecto " + (c["proyecto"].cadena ?? "")) : fin
        if let n = cortes[clave], n > 0 { cortes[clave] = n - 1; throw URLError(.networkConnectionLost) }
        if let e = fallan[clave] { return (e, Data(#"{"error":"no puede ser"}"#.utf8), [:]) }
        func j(_ x: JSON) throws -> (Int, Data, [String: String]) { (200, try JSONEncoder().encode(x), [:]) }
        switch clave {
        case "resumen": return try j(["formato": 1, "so": .texto(carpeta == nil ? "linux" : "darwin"), "carpeta": carpeta.map { ["ruta": .texto($0.ruta), "elegida": .bool($0.elegida)] } ?? .nulo, "claude": ["sesion": sesion.map { JSON.bool($0) } ?? JSON.nulo], "proyectos": .lista(proyectos.map { p in let c = p.commit.map { JSON.texto($0) }; return .objeto(["id": .texto(p.id), "nombre": .texto(p.id), "ruta": .texto(p.ruta), "commit": c ?? .nulo, "refs": .lista(c.map { [$0] } ?? [])]) })])
        case "archivo":
            let p = r.value(forHTTPHeaderField: "Range")!.dropFirst(6).split(separator: "-").map { Int($0)! }
            return (206, paquete.subdata(in: p[0]..<(p[1] + 1)), [:])
        case "subir": let d = Int(r.url!.query!.dropFirst(6))!; llega = llega.prefix(d) + r.httpBody!; return try j([:])
        case "entrada": llega = Data(); return try j(["id": "e"])
        case "recibir":
            hechos.append("recibir"); if let id = porLlegar { proyectos.removeAll { $0.id == id }; proyectos.append((id: id, ruta: "~/" + id, commit: "nuevo")); return try j(["proyecto": ["id": .texto(id), "name": .texto(id)], "como": "nuevo"]) }
            return try j(["sesion": "s"])
        case "carpeta": hechos.append(clave); carpeta = (c["ruta"].cadena!, true); return try j(["ruta": c["ruta"], "elegida": true, "quedan": .lista([["nombre": "b", "porque": "tiene un chat trabajando"]])])
        case "confirmar", "activar", "tirar": hechos.append(clave); return try j(["ok": true])
        default: hechos.append(clave); return try j(["id": "p", "bytes": .numero(Double(paquete.count)), "sha256": "x"])
        }
    }
    var porLlegar: String?
}

@MainActor private final class Cuenta { var van = 0 }
@MainActor @Suite struct MudanzasTests {
    private func nueva(_ f: URL? = nil) -> Mudanzas { Mudanzas(archivo: f, parte: 1000, respiro: .milliseconds(1)) }

    @Test func alEncenderElMacTraeSoloLoQueFalta() async {
        let taller = Lado("taller", [("a", "~/a", "1"), ("b", "~/b", "2"), ("c", "~/c", nil)]), mac = Lado("mac", [("a", "~/a", "1")]); mac.porLlegar = "b"
        let m = nueva(); await m.traer(de: taller.extremo(), a: mac.extremo())
        #expect(m.proyectos == .alDia(2)); #expect(m.sinTraer == ["c"])
        #expect(taller.haHecho().filter { $0 != "tirar" } == ["proyecto b"]); #expect(mac.haHecho() == ["recibir"]); #expect(mac.llega == taller.paquete)
    }
    @Test func enUnMacNoSeCopiaNadaHastaElegirLaCarpeta() async throws {
        let taller = Lado("taller", [("a", "~/a", "1")]), mac = Lado("mac", []); mac.carpeta = ("~/Projects", false); mac.porLlegar = "a"
        let m = nueva(); await m.traer(de: taller.extremo(), a: mac.extremo())
        #expect(m.proyectos == .sinElegir); #expect(m.carpeta?.ruta == "~/Projects"); #expect(taller.haHecho().isEmpty && mac.haHecho().isEmpty)
        await #expect(throws: FalloTraslado("Elige antes dónde van los proyectos, en Ajustes › Este Mac")) { try await m.asegurar("a", de: taller.extremo(), a: mac.extremo()) }
        try await m.elegirCarpeta("/Volumes/M2/Proyectos", en: mac.extremo())
        #expect(m.carpeta?.ruta == "/Volumes/M2/Proyectos"); #expect(m.carpeta?.quedan?.first?.nombre == "b")
        await m.traer(de: taller.extremo(), a: mac.extremo())
        #expect(m.proyectos == .alDia(1)); #expect(mac.haHecho() == ["carpeta", "recibir"])
    }
    @Test func siUnServidorEsDeAntesLoDice() async {
        let taller = Lado("taller", []); taller.fallan["resumen"] = 404
        let m = nueva(); await m.traer(de: taller.extremo(), a: Lado("mac", []).extremo())
        #expect(m.proyectos == .fallo("Actualiza taller para poder llevar cosas de un sitio a otro"))
    }
    @Test func moverUnaSesionLlevaAntesSuProyectoYEsperaAQueTermine() async throws {
        let taller = Lado("taller", [("a", "~/a", "1")]), mac = Lado("mac", []); mac.porLlegar = "a"
        let m = nueva(), cuenta = Cuenta()
        taller.cortes["archivo"] = 1; mac.cortes["subir"] = 2 // la red falla un momento
        try await m.mover(ses("s", ["projectId": "a"]), de: taller.extremo(), a: mac.extremo(), ocupada: { cuenta.van += 1; return cuenta.van < 3 }, llegada: { true })
        #expect(cuenta.van >= 3)
        #expect(taller.haHecho().filter { $0 != "tirar" } == ["proyecto a", "sesion s", "confirmar"]); #expect(mac.haHecho() == ["recibir", "recibir", "activar"])
        #expect(m.sesiones.isEmpty && m.pendientes.isEmpty)
    }
    @Test func siFallaALaMitadSigueDondeEstaba() async {
        let taller = Lado("taller", []), mac = Lado("mac", []); mac.fallan["recibir"] = 409
        let m = nueva()
        await #expect(throws: ErrorAPI.servidor(409, "no puede ser")) { try await m.mover(ses("s", ["projectId": "chats"]), de: taller.extremo(), a: mac.extremo(), ocupada: { false }, llegada: { true }) }
        #expect(taller.haHecho() == ["sesion s", "tirar"]); #expect(mac.haHecho() == ["tirar"]); #expect(m.sesiones.isEmpty && m.pendientes.isEmpty)
    }
    @Test func sinClaudeEnElDestinoNiSeToca() async {
        let taller = Lado("taller", []), mac = Lado("mac", []); mac.sesion = false
        await #expect(throws: FalloTraslado("Claude Code no tiene la sesión iniciada en mac")) { try await nueva().mover(ses("s", ["projectId": "chats"]), de: taller.extremo(), a: mac.extremo(), ocupada: { false }, llegada: { true }) }
        #expect(taller.haHecho().isEmpty)
    }
    @Test func siSeCortaAlFinalSeTerminaAlVolver() async throws {
        let taller = Lado("taller", []), mac = Lado("mac", []), f = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        taller.cortes["confirmar"] = 3
        await #expect(throws: FalloTraslado.self) { try await nueva(f).mover(ses("s", ["projectId": "chats"]), de: taller.extremo(), a: mac.extremo(), ocupada: { false }, llegada: { true }) }
        #expect(!mac.haHecho().contains("activar"))
        // Se abre la app otra vez y ya hay red.
        let m = nueva(f); #expect(m.pendientes.count == 1)
        await m.terminarPendientes([taller.extremo().api, mac.extremo().api])
        #expect(taller.haHecho().last == "confirmar"); #expect(mac.haHecho().last == "activar"); #expect(m.pendientes.isEmpty)
    }
    @Test func seLeenLosEjemplosDelContrato() throws {
        let r = try JSONDecoder().decode(ResumenTraslados.self, from: ejemplo("traslados")); #expect(r.carpeta?.elegida == false); #expect(try JSONDecoder().decode(Carpeta.self, from: ejemplo("traslados-carpeta")).quedan?.count == 1); #expect(r.proyectos.count == 2 && r.proyectos[1].commit == nil && r.claude.sesion == true)
        #expect(try JSONDecoder().decode(Paquete.self, from: ejemplo("traslados-paquete")).bytes == 48210)
        #expect(try JSONDecoder().decode(Recibido.self, from: ejemplo("traslados-recibir")).proyecto?.id == "tienda")
        #expect(try JSONDecoder().decode(Sesion.self, from: ejemplo("sesion")).mudanzas.isEmpty)
    }
}
