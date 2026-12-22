import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
@testable import OrquestaKit

/// Un ejemplo de api/contrato, leído del repositorio.
func ejemplo(_ nombre: String, de archivo: String = #filePath) throws -> Data {
    var raiz = URL(fileURLWithPath: archivo)
    for _ in 0..<6 { raiz.deleteLastPathComponent() }
    return try Data(contentsOf: raiz.appendingPathComponent("api/contrato/\(nombre).json"))
}

/// Una sesión con lo mínimo y lo que se le quiera cambiar.
func ses(_ id: String = "x", _ cambios: [String: JSON] = [:]) -> Sesion {
    var o: [String: JSON] = ["id": .texto(id), "name": .texto("n"), "cwd": .texto("/"), "status": .texto("idle"), "alive": .bool(true),
                             "createdAt": .numero(0), "lastActivity": .numero(1), "seenAt": .numero(5), "sort": .numero(0)]
    o.merge(cambios) { $1 }
    return try! JSONDecoder().decode(Sesion.self, from: JSONEncoder().encode(JSON.objeto(o)))
}

func item(_ id: String, _ kind: String, _ cambios: [String: JSON] = [:], ts: Double = 0) -> Item {
    var o: [String: JSON] = ["id": .texto(id), "ts": .numero(ts), "kind": .texto(kind)]
    o.merge(cambios) { $1 }
    return try! JSONDecoder().decode(Item.self, from: JSONEncoder().encode(JSON.objeto(o)))
}
func paso(_ id: String, _ name: String, _ input: [String: JSON] = [:], ts: Double = 0, _ mas: [String: JSON] = [:]) -> Item {
    item(id, "tool", ["name": .texto(name), "input": .objeto(input), "done": .bool(true)].merging(mas) { $1 }, ts: ts)
}
let fallo = item("e", "event", ["event": .texto("error"), "text": .texto("x")])

/// Servidor HTTP de mentira: responde lo que se le diga y guarda lo que recibe.
final class HTTPFalso: TransporteHTTP, @unchecked Sendable {
    private let cerrojo = NSLock()
    private var _peticiones: [URLRequest] = []
    var peticiones: [URLRequest] { cerrojo.withLock { _peticiones } }
    let responder: @Sendable (URLRequest) throws -> (Int, Data, [String: String])
    init(_ responder: @escaping @Sendable (URLRequest) throws -> (Int, Data, [String: String])) { self.responder = responder }
    func enviar(_ r: URLRequest) async throws -> (Data, HTTPURLResponse) {
        cerrojo.withLock { _peticiones.append(r) }
        let (estado, datos, cabeceras) = try responder(r)
        return (datos, HTTPURLResponse(url: r.url!, statusCode: estado, httpVersion: "HTTP/1.1", headerFields: cabeceras)!)
    }
}

/// Canal de mentira: el test mete mensajes, lo corta y mira qué ha mandado la app.
final class CanalFalso: Canal, @unchecked Sendable {
    private let cerrojo = NSLock()
    private var _mandados: [String] = []
    private let flujo: AsyncThrowingStream<String, Error>
    private let boca: AsyncThrowingStream<String, Error>.Continuation
    init() { (flujo, boca) = AsyncThrowingStream.makeStream() }
    var mandados: [String] { cerrojo.withLock { _mandados } }
    func llega(_ s: String) { boca.yield(s) }
    func cortar(_ e: Error = URLError(.networkConnectionLost)) { boca.finish(throwing: e) }
    func recibir() async throws -> String {
        for try await s in flujo { return s }
        throw URLError(.networkConnectionLost)
    }
    func mandar(_ s: String) async throws { cerrojo.withLock { _mandados.append(s) } }
    func cerrar() { cortar() }
}

actor AbridorFalso: AbreCanales {
    private(set) var peticiones: [URLRequest] = []
    private var cola: [Result<CanalFalso, Error>]
    init(_ cola: [Result<CanalFalso, Error>]) { self.cola = cola }
    func abrir(_ r: URLRequest) async throws -> any Canal {
        peticiones.append(r)
        guard !cola.isEmpty else { try await Task.sleep(for: .seconds(60)); throw URLError(.timedOut) }
        return try cola.removeFirst().get()
    }
}

/// Espera a que se cumpla algo, sin pasar de dos segundos.
func hasta(_ que: @escaping @Sendable () async -> Bool) async -> Bool {
    for _ in 0..<400 { if await que() { return true }; try? await Task.sleep(for: .milliseconds(5)) }
    return false
}
