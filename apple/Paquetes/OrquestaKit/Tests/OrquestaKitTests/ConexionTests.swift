import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import Testing
@testable import OrquestaKit

@Suite("Direcciones") struct DireccionTests {
    @Test(arguments: [("taller.example.ts.net", "https://taller.example.ts.net"), ("127.0.0.1:18110", "http://127.0.0.1:18110"), ("taller:18110/", "http://taller:18110"),
                      ("https://orquesta.example.com/algo?x=1", "https://orquesta.example.com"), ("http://192.168.1.20:18110", "http://192.168.1.20:18110"), (" taller.local ", "http://taller.local")])
    func seCompletan(_ a: String, _ b: String) throws { #expect(try normalizarDireccion(a).absoluteString == b) }
    @Test(arguments: ["", "ftp://x", "http://orquesta.example.com", "http://8.8.8.8:80", "https://ana:clave@example.com", "http://192.168.1.20.example.com", "http://100.128.0.1"])
    func lasQueNoValen(_ a: String) { #expect(throws: ErrorDireccion.self) { try normalizarDireccion(a) } }
}

@Suite("Cliente de la API") struct ClienteTests {
    let base = URL(string: "https://taller.example")!
    @Test func entrarCambiaLaClavePorUnToken() async throws {
        let h = HTTPFalso { r in r.url!.path == "/api/version" ? (200, try ejemplo("version-sin-entrar"), [:]) : (200, try ejemplo("dispositivos-crear"), [:]) }
        let d = try await ClienteAPI(base: base, token: nil, http: h).entrar(clave: "secreta", nombre: "Mi iPhone")
        #expect(d.id == "0a1b2c3d4e5f")
        #expect(h.peticiones.map { $0.url!.path } == ["/api/version", "/api/dispositivos"])
        #expect(h.peticiones.allSatisfy { $0.value(forHTTPHeaderField: "Authorization") == nil })
        #expect(try JSONDecoder().decode(JSON.self, from: h.peticiones[1].httpBody!)["password"].cadena == "secreta")
    }
    @Test func cadaErrorDiceLoQuePasa() async {
        func error(_ estado: Int, _ cuerpo: String, _ cab: [String: String] = [:]) async -> ErrorAPI? {
            let c = ClienteAPI(base: base, token: "t", http: HTTPFalso { _ in (estado, Data(cuerpo.utf8), cab) })
            do { try await c.accion("a", "stop"); return nil } catch { return error as? ErrorAPI }
        }
        #expect(await error(401, #"{"error":"Inicia sesión"}"#) == .sinAcceso)
        #expect(await error(429, "{}", ["Retry-After": "30"]) == .demasiados(30))
        #expect(await error(409, #"{"error":"Hay trabajo sin llevar"}"#) == .servidor(409, "Hay trabajo sin llevar"))
        #expect(await error(500, "<html>") == .servidor(500, "El servidor respondió 500"))
    }
    @Test func claveMalaYMotorAntiguo() async {
        let mala = HTTPFalso { r in r.url!.path == "/api/version" ? (200, Data(#"{"contrato":1}"#.utf8), [:]) : (401, Data(#"{"error":"La contraseña no es correcta"}"#.utf8), [:]) }
        await #expect(throws: ErrorAPI.claveMala) { try await ClienteAPI(base: base, token: nil, http: mala).entrar(clave: "x", nombre: "y") }
        let viejo = HTTPFalso { _ in (401, Data(#"{"error":"Inicia sesión"}"#.utf8), [:]) }
        await #expect(throws: ErrorAPI.motorAntiguo) { try await ClienteAPI(base: base, token: nil, http: viejo).entrar(clave: "x", nombre: "y") }
        #expect(viejo.peticiones.count == 1, "a un motor que no lo entiende no se le manda la contraseña")
        let futuro = HTTPFalso { _ in (200, Data(#"{"contrato":2}"#.utf8), [:]) }
        await #expect(throws: ErrorAPI.appAntigua) { try await ClienteAPI(base: base, token: nil, http: futuro).entrar(clave: "x", nombre: "y") }
        let otraCosa = HTTPFalso { _ in (200, Data("<html>".utf8), [:]) }
        await #expect(throws: ErrorAPI.noEsOrquesta) { try await ClienteAPI(base: base, token: nil, http: otraCosa).entrar(clave: "x", nombre: "y") }
    }
    @Test func elTokenVaEnLaCabeceraYNuncaEnLaURL() async throws {
        let h = HTTPFalso { _ in (200, Data(#"{"ok":true}"#.utf8), [:]) }
        let c = ClienteAPI(base: base, token: "orq_a_b", http: h)
        try await c.accion("a/b", "send", ["text": .texto("hola")])
        let r = try #require(h.peticiones.first)
        #expect(r.url?.absoluteString == "https://taller.example/api/sessions/a%2Fb/send"); #expect(r.value(forHTTPHeaderField: "Authorization") == "Bearer orq_a_b")
        let ws = c.peticionEnVivo()
        #expect(ws.url?.absoluteString == "wss://taller.example/ws"); #expect(ws.value(forHTTPHeaderField: "Authorization") == "Bearer orq_a_b")
        // Imágenes: solo las de este servidor llevan el token.
        #expect(c.peticionArchivo("/api/file?p=%2Fa.png")?.value(forHTTPHeaderField: "Authorization") != nil)
        #expect(c.peticionArchivo("https://otro.example/a.png")?.value(forHTTPHeaderField: "Authorization") == nil)
        #expect(c.peticionArchivo("//otro.example/a.png")?.value(forHTTPHeaderField: "Authorization") == nil)
    }
}

@Suite("Conexión en vivo", .timeLimit(.minutes(1))) struct EnVivoTests {
    let peticion = URLRequest(url: URL(string: "wss://taller.example/ws")!)
    actor Apuntes { var l: [String] = []; func pon(_ s: String) { l.append(s) } }
    func apuntar(_ v: EnVivo) -> Apuntes {
        let a = Apuntes()
        Task { for await s in v.sucesos { switch s {
            case .conectado: await a.pon("conectado")
            case .caido: await a.pon("caido")
            case .sinAcceso: await a.pon("sinAcceso")
            case .evento(let e): if case .pong = e { await a.pon("pong") } else if case .externo = e { await a.pon("externo") }
        } } }
        return a
    }

    @Test func seReconectaYVuelveAPedirLoQueMiraba() async throws {
        let uno = CanalFalso(), dos = CanalFalso()
        let abre = AbridorFalso([.success(uno), .failure(URLError(.cannotConnectToHost)), .success(dos)])
        let v = EnVivo(peticion, abre: abre, espera: { _ in .milliseconds(5) })
        let a = apuntar(v)
        await v.seguir(["s1", "s2"]); await v.mirar("s1", visible: true)
        await v.arrancar()
        #expect(await hasta { uno.mandados.count >= 3 })
        uno.llega(#"{"t":"externo"}"#); uno.llega("esto no es JSON"); uno.llega(#"{"t":"externo"}"#)
        #expect(await hasta { await a.l.filter { $0 == "externo" }.count == 2 })
        uno.cortar()
        #expect(await hasta { dos.mandados.count >= 3 })
        #expect(dos.mandados.contains { $0.contains(#""sub""#) && $0.contains("s1") && $0.contains("s2") })
        #expect(dos.mandados.contains { $0.contains(#""view""#) }); #expect(dos.mandados.contains { $0.contains(#""zona""#) })
        #expect(await a.l.first == "conectado"); #expect(await a.l.contains("caido"))
        await v.parar()
    }

    @Test func sinAccesoDejaDeInsistir() async throws {
        let abre = AbridorFalso([.failure(ErrorAPI.sinAcceso), .success(CanalFalso())])
        let v = EnVivo(peticion, abre: abre, espera: { _ in .milliseconds(1) })
        let a = apuntar(v)
        await v.arrancar()
        #expect(await hasta { await a.l.contains("sinAcceso") })
        try await Task.sleep(for: .milliseconds(50))
        #expect(await abre.peticiones.count == 1)
        await v.parar()
    }

    @Test func siSeQuedaMudaSeCortaYVuelve() async throws {
        let mudo = CanalFalso(), otro = CanalFalso()
        let v = EnVivo(peticion, abre: AbridorFalso([.success(mudo), .success(otro)]), latido: .milliseconds(20), espera: { _ in .milliseconds(1) })
        _ = apuntar(v)
        await v.arrancar()
        #expect(await hasta { !otro.mandados.isEmpty })
        #expect(mudo.mandados.contains { $0.contains("ping") })
        await v.parar()
    }

    @Test func alVolverAPrimerPlanoNoEsperaElTurno() async throws {
        let bueno = CanalFalso()
        let abre = AbridorFalso([.failure(URLError(.notConnectedToInternet)), .success(bueno)])
        let v = EnVivo(peticion, abre: abre, espera: { _ in .seconds(50) })
        _ = apuntar(v)
        await v.arrancar()
        #expect(await hasta { await abre.peticiones.count == 1 })
        try await Task.sleep(for: .milliseconds(30))
        await v.despertar()
        #expect(await hasta { !bueno.mandados.isEmpty })
        await v.parar()
    }

    @Test func laEsperaCreceConTope() { #expect(EnVivo.esperaNormal(0) == .milliseconds(500)); #expect(EnVivo.esperaNormal(2) == .seconds(2)); #expect(EnVivo.esperaNormal(30) == .seconds(8)) }
}

@Suite("Guardado en el dispositivo") @MainActor struct GuardadoTests {
    func carpeta() -> URL { FileManager.default.temporaryDirectory.appendingPathComponent("orq-\(UUID().uuidString)") }

    @Test func borradores() throws {
        let f = carpeta().appendingPathComponent("borradores.json")
        let b = Borradores(archivo: f)
        b["srv/a"] = "A medias"; b["srv/b"] = "   "; b.guardar()
        #expect(Borradores(archivo: f)["srv/a"] == "A medias"); #expect(Borradores(archivo: f).claves == ["srv/a"])
        b["srv/a"] = ""; b.guardar()
        #expect(Borradores(archivo: f).claves.isEmpty)
        // Los de hace más de 30 días se olvidan.
        b["srv/c"] = "Viejo"; b.guardar()
        #expect(Borradores(archivo: f, ahora: Date().addingTimeInterval(31 * 86400)).claves.isEmpty)
    }

    @Test func servidoresSinTokenEnElArchivo() throws {
        let f = carpeta().appendingPathComponent("servidores.json"), llaves = LlaveroEnMemoria()
        let l = ListaServidores(archivo: f, llavero: llaves)
        let s = try l.añadir(nombre: "Taller", base: URL(string: "https://taller.example")!, dispositivo: "d1", token: "orq_d1_secreto")
        #expect(l.elegido?.id == s.id); #expect(l.token(s) == "orq_d1_secreto")
        #expect(try !String(contentsOf: f, encoding: .utf8).contains("secreto"))
        // Volver a entrar en la misma dirección no lo duplica.
        try l.añadir(nombre: "Taller", base: URL(string: "https://taller.example")!, dispositivo: "d2", token: "orq_d2_otro")
        #expect(l.todos.count == 1); #expect(l.token(l.todos[0]) == "orq_d2_otro"); #expect(l.todos[0].id == s.id)
        let otra = ListaServidores(archivo: f, llavero: llaves)
        #expect(otra.todos == l.todos)
        otra.quitar(s); #expect(otra.todos.isEmpty); #expect(try llaves.leer(s.id) == nil); #expect(otra.elegido == nil)
    }
}

@Suite("Tienda") @MainActor struct TiendaTests {
    func tienda(_ h: HTTPFalso = HTTPFalso { _ in (200, Data(#"{"ok":true}"#.utf8), [:]) }) throws -> Tienda {
        let t = Tienda(api: ClienteAPI(base: URL(string: "https://taller.example")!, token: "t", http: h), abre: AbridorFalso([]))
        t.aplicar(try JSONDecoder().decode(Evento.self, from: ejemplo("ws/state")))
        t.aplicar(try JSONDecoder().decode(Evento.self, from: ejemplo("ws/snapshot")))
        return t
    }
    @Test func losCambiosSeMezclan() throws {
        let t = try tienda(); let id = t.sesiones[0].id
        #expect(t.items[id]?.count == 16)
        t.aplicar(try JSONDecoder().decode(Evento.self, from: ejemplo("ws/items")))
        #expect(t.items[id]?.count == 21, "el que ya estaba se cambia en su sitio y los demás van detrás")
        #expect(t.items[id]?[15].done == true)
        t.aplicar(.borrador(id: id, texto: "Escribo")); #expect(t.escribiendo[id] == "Escribo")
        t.aplicar(.borrador(id: id, texto: nil)); #expect(t.escribiendo[id] == nil)
    }
    @Test func alEnviarSeVeYaYSiFallaVuelve() async throws {
        let t = try tienda(HTTPFalso { _ in (500, Data(#"{"error":"No hay sitio"}"#.utf8), [:]) }); let s = t.sesiones[5]
        #expect(await !t.enviar("Hola", a: s, como: .ahora))
        #expect(t.bandeja.isEmpty); #expect(t.aviso?.texto == "No hay sitio")
    }
    @Test func enviarDiceCómo() async throws {
        let h = HTTPFalso { _ in (200, Data(#"{"ok":true}"#.utf8), [:]) }
        let t = try tienda(h)
        func ultimo() throws -> JSON { try JSONDecoder().decode(JSON.self, from: h.peticiones.last { $0.url!.path.hasSuffix("/send") }!.httpBody!) }
        #expect(await t.enviar("Hola", a: t.sesiones[5], como: .cola)); #expect(try ultimo()["how"].cadena == "ahora", "si no trabaja, siempre ahora")
        #expect(t.bandeja.count == 1)
        #expect(await t.enviar("Luego", a: t.sesiones[1], como: .cola)); #expect(try ultimo()["how"].cadena == "cola")
        #expect(t.bandeja.count == 1, "lo encolado lo enseña el servidor en la cola")
        t.aplicar(.foto(id: t.sesiones[5].id, items: [item("n", "user", ["text": .texto("Hola")], ts: Date().timeIntervalSince1970 * 1000)], antes: 0))
        #expect(t.bandeja.isEmpty)
    }
    @Test func elUltimoFalloCuentaAunqueNoSeMire() throws {
        let t = try tienda(); let s = t.sesiones[5]
        t.aplicar(.items(id: s.id, items: [fallo]))
        #expect(t.indicador(s) == .fallo)
    }
}
