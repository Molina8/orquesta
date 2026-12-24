import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import Testing
@testable import OrquestaKit

private let base = URL(string: "https://taller.example")!
@MainActor private func borradores() -> (Borradores, URL) {
    let f = FileManager.default.temporaryDirectory.appendingPathComponent("orq-\(UUID().uuidString)/borradores.json")
    return (Borradores(archivo: f), f)
}
private let foto = Adjunto(path: "/adj/a1/1-foto.png", url: "/api/file?p=%2Fadj%2Fa1%2F1-foto.png", nombre: "foto.png")

@Suite("Adjuntos") @MainActor struct AdjuntosTests {
    private func tienda(_ h: HTTPFalso) throws -> Tienda {
        let t = Tienda(api: ClienteAPI(base: base, token: "t", http: h), abre: AbridorFalso([]))
        t.aplicar(try JSONDecoder().decode(Evento.self, from: ejemplo("ws/state")))
        return t
    }
    private let sube = HTTPFalso { r in r.url!.path == "/api/upload" ? (200, Data(#"{"path":"/adj/a1/1-foto.png","url":"/api/file?p=%2Fadj%2Fa1%2F1-foto.png"}"#.utf8), [:]) : (200, Data(#"{"ok":true}"#.utf8), [:]) }

    @Test func seSubenLosBytesTalCual() async throws {
        let a = try await ClienteAPI(base: base, token: "t", http: sube).subir(Data([1, 2, 3]), nombre: "mi foto & más.png", sesion: "s 1")
        #expect(a.path == foto.path); #expect(a.nombre == "mi foto & más.png")
        let r = try #require(sube.peticiones.first)
        #expect(r.httpMethod == "POST"); #expect(r.httpBody == Data([1, 2, 3])); #expect(r.value(forHTTPHeaderField: "Authorization") == "Bearer t")
        #expect(r.url?.absoluteString == "https://taller.example/api/upload?name=mi%20foto%20%26%20m%C3%A1s.png&session=s%201")
        #expect(r.timeoutInterval > 60, "una foto grande por el móvil tarda")
    }
    @Test func seQuedaEnElBorradorDondeSePuso() async throws {
        let (b, f) = borradores(), t = try tienda(sube)
        #expect(await b.subir(Data([1]), nombre: "foto.png", en: "srv/a", sesion: "a", por: t))
        #expect(b.adjuntos("srv/a") == [foto]); #expect(b.adjuntos("srv/b").isEmpty); #expect(b.subiendo.isEmpty)
        #expect(b.claves == ["srv/a"], "solo con un adjunto ya hay borrador")
        b["srv/a"] = "Mira"; b["srv/a"] = ""; b.guardar()
        #expect(Borradores(archivo: f).adjuntos("srv/a") == [foto], "borrar el texto no quita la foto, y sobrevive a cerrar la app")
        b.quitar(foto, de: "srv/a"); #expect(b.claves.isEmpty)
    }
    @Test func siFallaODemasiadoGrandeLoDice() async throws {
        let (b, _) = borradores()
        let mal = try tienda(HTTPFalso { _ in (500, Data(#"{"error":"Disco lleno"}"#.utf8), [:]) })
        #expect(await !b.subir(Data([1]), nombre: "foto.png", en: "srv/a", sesion: "a", por: mal))
        #expect(mal.aviso?.texto == "No se pudo subir foto.png: Disco lleno"); #expect(b.subiendo.isEmpty); #expect(b.claves.isEmpty)
        let t = try tienda(sube)
        #expect(await !b.subir(Data(count: 60_000_001), nombre: "video.mov", en: "srv/a", sesion: "a", por: t))
        #expect(t.aviso?.texto == "video.mov pasa de 60 MB")
    }
    @Test func losBorradoresDeAntesSeLeen() throws {
        let (_, f) = borradores()
        try FileManager.default.createDirectory(at: f.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(#"{"srv/a":{"texto":"De antes","at":\#(Date().timeIntervalSinceReferenceDate)}}"#.utf8).write(to: f)
        #expect(Borradores(archivo: f)["srv/a"] == "De antes")
    }
    @Test func alEnviarVanLasRutasYSiFallaVuelveTodo() async throws {
        let t = try tienda(sube), s = t.sesiones[5], (b, _) = borradores()
        b["k"] = "  Mira esto "; b.poner(foto, en: "k")
        #expect(await b.enviar("k", a: s, como: .ahora, por: t))
        let o = try JSONDecoder().decode(JSON.self, from: sube.peticiones.last { $0.url!.path.hasSuffix("/send") }!.httpBody!)
        #expect(o["text"].cadena == "Mira esto"); #expect(o["attachments"].elementos.compactMap(\.cadena) == [foto.path])
        #expect(t.bandeja.last?.imagenes == [foto.url]); #expect(b.claves.isEmpty)
        // Solo con adjuntos también vale; sin nada, no se envía.
        b.poner(foto, en: "k"); #expect(await b.enviar("k", a: s, como: .ahora, por: t)); #expect(await !b.enviar("k", a: s, como: .ahora, por: t))
        let mal = try tienda(HTTPFalso { _ in (500, Data("{}".utf8), [:]) })
        b["k"] = "Otra"; b.poner(foto, en: "k")
        #expect(await !b.enviar("k", a: s, como: .ahora, por: mal))
        #expect(b["k"] == "Otra"); #expect(b.adjuntos("k") == [foto])
    }
    @Test func laColaNoEnsenaLasRutas() {
        let (t, a) = separarAdjuntos("Mira esto\n[Imagen adjunta: /adj/a b/1-foto.png]\n[Imagen adjunta: /adj/x.pdf]")
        #expect(t == "Mira esto"); #expect(a.map(\.nombre) == ["1-foto.png", "x.pdf"]); #expect(a[0].url == "/api/file?p=%2Fadj%2Fa%20b%2F1-foto.png")
        #expect(separarAdjuntos("Sin nada").1.isEmpty)
    }
    @Test func seSabeSiEsUnaImagen() { #expect(esImagen("a.PNG")); #expect(esImagen("/api/file?p=%2Fx%2Ffoto.jpeg")); #expect(!esImagen("/api/file?p=%2Fx%2Finforme.pdf")) }
}

@Suite("Modelo y razonamiento") struct ModeloTests {
    private let l = [ModeloClaude(alias: "opus", label: "Opus 5.6", defaultEffort: "high"), ModeloClaude(alias: "sonnet", label: "Sonnet 5.6", defaultEffort: "medium"), ModeloClaude(alias: "haiku", label: "Haiku", defaultEffort: nil)]
    @Test(arguments: [("claude-opus-5-5", "opus"), ("Opus 5.5", "opus"), ("sonnet", "sonnet"), ("claude-fable-5-2", "fable")]) func familias(_ a: String, _ b: String) { #expect(familia(a) == b) }
    @Test func elQueSeVe() {
        #expect(modeloActual(elegido: nil, visto: "Opus 5.5", esfuerzo: nil, l) == ModeloActual(alias: "opus", nombre: "Opus 5.5", esfuerzo: "high"))
        #expect(modeloActual(elegido: "sonnet", visto: "Opus 5.5", esfuerzo: "max", l) == ModeloActual(alias: "sonnet", nombre: "Sonnet 5.6", esfuerzo: "max"), "recién cambiado manda lo elegido")
        #expect(modeloActual(elegido: nil, visto: nil, esfuerzo: nil, []) == ModeloActual(alias: "opus", nombre: "opus", esfuerzo: nil))
    }
}

@Suite("Orden de la lista") struct OrdenTests {
    @Test func comoEnLaWeb() throws {
        let l = [ses("a", ["sort": .numero(1), "lastActivity": .numero(10)]), ses("b", ["sort": .numero(2), "lastActivity": .numero(30)]), ses("c", ["sort": .numero(3), "lastActivity": .numero(20), "status": "needs_you"]), ses("d", ["sort": .numero(9), "lastActivity": .numero(5), "pinned": .bool(true)])]
        func ids(_ o: Orden) -> [String] { ordenar(l, o) { indicador($0).rango }.map(\.id) }
        #expect(ids(.manual) == ["d", "a", "b", "c"]); #expect(ids(.reciente) == ["d", "b", "c", "a"]); #expect(ids(.prioridad) == ["d", "c", "b", "a"])
        let ps = try JSONDecoder().decode([Proyecto].self, from: Data(#"[{"id":"p1","name":"1","sort":1},{"id":"p2","name":"2","sort":2}]"#.utf8))
        let suyas = [ses("x", ["projectId": "p1", "lastActivity": .numero(1)]), ses("y", ["projectId": "p2", "lastActivity": .numero(2), "status": "needs_you"])]
        for o in Orden.allCases { #expect(ordenar(ps, suyas, o) { indicador($0).rango }.map(\.id) == (o == .manual ? ["p1", "p2"] : ["p2", "p1"])) }
    }
}

@Suite("Cambiar de chat") @MainActor struct CambiarDeChatTests {
    private func tienda(_ c: CanalFalso) -> Tienda { Tienda(api: ClienteAPI(base: base, token: "t", http: HTTPFalso { _ in (200, Data("{}".utf8), [:]) }), abre: AbridorFalso([.success(c)])) }
    @Test func elTextoEnVivoViejoSeVaConLaFoto() {
        let t = tienda(CanalFalso())
        t.aplicar(.borrador(id: "a", texto: "A medias"))
        t.aplicar(.foto(id: "a", items: [item("1", "assistant", ["text": "A medias, ya entero"])], antes: 0))
        #expect(t.escribiendo["a"] == nil)
    }
    /// SwiftUI hace aparecer el chat nuevo antes de quitar el viejo: lo que haga el viejo al irse no debe cortar al nuevo.
    @Test func irseDeUnoNoCortaAlOtro() async throws {
        let c = CanalFalso(), t = tienda(c)
        t.arrancar(); #expect(await hasta { !c.mandados.isEmpty })
        t.mirar("a"); t.mirar("b"); t.dejar("a")
        try await Task.sleep(for: .milliseconds(80))
        #expect(c.mandados.last { $0.contains("\"sub\"") }?.contains("\"b\"") == true)
        t.dejar("b")
        #expect(await hasta { c.mandados.last { $0.contains("\"sub\"") }?.contains("\"b\"") == false })
        t.parar()
    }
}
