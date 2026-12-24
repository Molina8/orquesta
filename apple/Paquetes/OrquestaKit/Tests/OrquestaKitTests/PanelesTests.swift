import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import Testing
@testable import OrquestaKit

private let base = URL(string: "https://taller.example")!
private func leer<T: Decodable>(_ s: String) throws -> T { try JSONDecoder().decode(T.self, from: Data(s.utf8)) }

@Suite("Paneles") struct PanelesTests {
    @Test func elDeEncargosSoloEnElChatDeUnBot() {
        #expect(panel(.encargos, para: ses("a")) == nil); #expect(panel(.encargos, para: ses("a", ["batutaId": "b", "rutina": "r"])) == nil)
        #expect(panel(.encargos, para: ses("a", ["batutaId": "b"])) == .encargos); #expect(panel(.cambios, para: ses("a")) == .cambios); #expect(panel(nil, para: ses("a")) == nil)
    }
    @Test func comoMuchoTresAlLado() {
        #expect(ponerAlLado(["a"], "a") == ["a"]); #expect(ponerAlLado(["a", "b", "c"], "d") == ["b", "c", "d"])
    }
    @Test func elDiffSinCabecerasYConSusNumeros() {
        let d = "diff --git a/x b/x\nindex 1..2 100644\n--- a/x\n+++ b/x\n@@ -3,3 +3,4 @@ func hola() {\n uno\n-dos\n--- raya\n+DOS\n+tres\n cuatro\n\\ No newline at end of file\n"
        #expect(leerDiff(d) == [LineaDiff(.tramo, "func hola() {"), LineaDiff(.igual, "uno", 3), LineaDiff(.menos, "dos", 4), LineaDiff(.menos, "-- raya", 5), LineaDiff(.mas, "DOS", 4), LineaDiff(.mas, "tres", 5), LineaDiff(.igual, "cuatro", 6)])
        #expect(leerDiff("").isEmpty)
    }
    @Test func comoVaLaRama() throws {
        func r(_ ahead: Int, _ dirty: Int, _ merged: Bool, _ mas: String = "") throws -> SituacionRama { try leer(#"{"exists":true,"branch":"orquesta/orq-7","base":"main","ahead":\#(ahead),"behind":0,"dirty":\#(dirty),"merged":\#(merged)\#(mas)}"#) }
        #expect(try r(0, 0, false).texto == "Igual que main"); #expect(try r(2, 0, true).texto == "Ya está en main")
        let pendiente = try r(1, 2, false, #","pr":{"number":7,"state":"OPEN","url":"https://x.example/7"}"#)
        #expect(pendiente.texto == "1 commit por llevar a main · 2 archivos sin commit"); #expect(pendiente.porLlevar); #expect(!pendiente.aSalvo); #expect(pendiente.pr?.texto == "PR #7 abierta")
        let fusionada = try r(1, 0, false, #","cerrable":true,"pr":{"number":7,"state":"MERGED","url":"u"}"#)
        #expect(!fusionada.porLlevar); #expect(fusionada.aSalvo)
    }
    @Test func rutasQueSePuedenPulsar() throws {
        for (t, r) in [("/home/ana/x y", nil), ("src/app.ts", "/home/ana/p/src/app.ts"), ("~/otra/ñ.md", "/home/ana/otra/ñ.md"), ("/etc/hosts", "/etc/hosts"), ("npm test", nil), ("1.5", nil), ("carrito", nil)] as [(String, String?)] {
            #expect(enlaceArchivo(t).flatMap { archivo(deEnlace: $0, cwd: "/home/ana/p") } == r, "\(t)")
        }
        #expect(archivo(deEnlace: URL(string: "https://x.example")!, cwd: "/") == nil)
    }
    @Test func deDondeSaleLaVistaPrevia() throws {
        let d: Puertos = try leer(#"{"ports":[{"port":5173,"proc":"node","cwd":"/p","sessions":["a"]}],"publicPort":8451,"localPort":18111,"mainLocal":18110}"#)
        #expect(baseVistaPrevia(URL(string: "https://taller.example:8450")!, d)?.absoluteString == "https://taller.example:8451")
        #expect(baseVistaPrevia(URL(string: "http://127.0.0.1:18110")!, d)?.absoluteString == "http://127.0.0.1:18111")
        #expect(baseVistaPrevia(URL(string: "http://127.0.0.1:9000")!, d)?.absoluteString == "http://127.0.0.1:9001")
        let r = try #require(ClienteAPI(base: base, token: "t").peticionVista(5173, d))
        #expect(r.url?.absoluteString == "https://taller.example:8451/__orquesta/puerto/5173"); #expect(r.value(forHTTPHeaderField: "Authorization") == "Bearer t")
    }
    @Test func laTerminalLlevaElTokenEnLaCabecera() {
        let api = ClienteAPI(base: base, token: "t")
        let r = api.peticionTerminal(.sesion("a 1"), columnas: 90, filas: 30)
        #expect(r.url?.absoluteString == "wss://taller.example/pty?session=a%201&cols=90&rows=30"); #expect(r.value(forHTTPHeaderField: "Authorization") == "Bearer t")
        #expect(api.peticionTerminal(.proyecto(nil), columnas: 90, filas: 30).url?.query() == "cols=90&rows=30")
        #expect(api.peticionEnVivo().url?.absoluteString == "wss://taller.example/ws")
    }
    @Test func pideLosCambiosYLosArchivos() async throws {
        let h = HTTPFalso { r in (200, Data((r.url!.path == "/api/git" ? #"{"repo":true,"branch":"main","files":[{"path":"src/a b.ts","add":3,"del":1,"status":"M"}]}"# : r.url!.path == "/api/diff" ? #"{"diff":"x"}"# : #"[{"name":"src","rel":"src","dir":true,"size":0,"mtime":1.5}]"#).utf8), [:]) }
        let api = ClienteAPI(base: base, token: "t", http: h)
        let a = try #require(try await api.cambios("s").files.first)
        #expect(a.nombre == "a b.ts"); #expect(a.carpeta == "src")
        _ = try await api.diferencias("s", a.path); #expect(h.peticiones.last?.url?.absoluteString == "https://taller.example/api/diff?session=s&file=src%2Fa%20b.ts")
        #expect(try await api.carpeta("s", "").first?.dir == true)
    }
}

@Suite("Encargos de un bot") struct EncargosTests {
    private func hija(_ id: String, _ estado: String, _ mas: [String: JSON] = [:]) -> Sesion { ses(id, ["parentId": "chat", "status": .texto(estado)].merging(mas) { $1 }) }
    @Test func porEstadoYLasHechasUnDia() {
        let ahora = 10 * 864e5
        let l = [hija("hecha", "idle", ["lastActivity": .numero(ahora - 1000), "seenAt": .numero(ahora)]), hija("vieja", "ended", ["lastActivity": .numero(ahora - 2 * 864e5)]), hija("trabaja", "working"),
                 hija("espera", "needs_you"), hija("revisar", "idle", ["stoppedAt": .numero(9)]), ses("ajena", ["status": "working"])]
        let g = encargos(l, chat: "chat", [:], ahora: ahora)
        #expect(g.map(\.titulo) == ["Te necesita", "Trabajando", "Por revisar", "Terminadas"]); #expect(g.map { $0.encargos.map(\.id) } == [["espera"], ["trabaja"], ["revisar"], ["hecha"]])
        #expect(encargosEnMarcha(l, chat: "chat", [:]).map(\.id) == ["espera", "trabaja", "revisar"])
    }
    @Test func cuandoTocaCadaRutina() throws {
        var cal = Calendar(identifier: .gregorian); cal.timeZone = TimeZone(identifier: "Europe/Madrid")!
        let jueves = cal.date(from: DateComponents(year: 2026, month: 12, day: 24, hour: 10))!
        func r(_ d: String, _ t: String = "09:00", _ on: Int = 1) throws -> RutinaBot { try leer(#"{"id":"r","nombre":"R","days":"\#(d)","time":"\#(t)","enabled":\#(on)}"#) }
        #expect(try r("1,2,3,4,5").proxima(jueves, cal) == "mañana 09:00"); #expect(try r("4", "18:00").proxima(jueves, cal) == "hoy 18:00"); #expect(try r("4").proxima(jueves, cal) == "jue 09:00")
        #expect(try r("4", "18:00", 0).proxima(jueves, cal) == nil); #expect(try r("").proxima(jueves, cal) == nil)
        #expect(try r("1,2,3,4,5").diasCortos == "laborables"); #expect(try r("0,3,1").diasCortos == "lun, mié, dom"); #expect(try r("0,1,2,3,4,5,6").diasCortos == "cada día")
    }
}

@Suite("Vista dividida") @MainActor struct VistaDivididaTests {
    @Test func seRecibenTodasYSeMarcanVistas() async throws {
        let c = CanalFalso(), h = HTTPFalso { _ in (200, Data("{}".utf8), [:]) }
        let t = Tienda(api: ClienteAPI(base: base, token: "t", http: h), abre: AbridorFalso([.success(c)]))
        t.arrancar(); #expect(await hasta { !c.mandados.isEmpty })
        t.aplicar(.sesiones([ses("a"), ses("b", ["stoppedAt": .numero(9)])]))
        t.mirar("a"); t.acompañar(["b"])
        #expect(await hasta { c.mandados.last { $0.contains("\"sub\"") }.map { $0.contains("\"a\"") && $0.contains("\"b\"") } == true })
        #expect(await hasta { h.peticiones.contains { $0.url?.path == "/api/sessions/b/seen" } })
        t.acompañar([])
        #expect(await hasta { c.mandados.last { $0.contains("\"sub\"") }.map { $0.contains("\"a\"") && !$0.contains("\"b\"") } == true })
        t.parar()
    }
}
