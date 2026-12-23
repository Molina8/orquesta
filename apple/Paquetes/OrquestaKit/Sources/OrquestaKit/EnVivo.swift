import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Un WebSocket abierto. Es un protocolo para poder probar la reconexión sin red.
public protocol Canal: Sendable {
    func recibir() async throws -> String
    func mandar(_ s: String) async throws
    func cerrar()
}
/// Abre canales; si el servidor no deja entrar, lanza `ErrorAPI.sinAcceso`.
public protocol AbreCanales: Sendable { func abrir(_ r: URLRequest) async throws -> any Canal }

public struct WebSocketReal: AbreCanales {
    public init() {}
    public func abrir(_ r: URLRequest) async throws -> any Canal {
        let t = HTTPReal.compartido.canal(r)
        t.resume()
        return CanalReal(t)
    }
    private struct CanalReal: Canal, @unchecked Sendable {
        let t: URLSessionWebSocketTask
        init(_ t: URLSessionWebSocketTask) { self.t = t }
        func recibir() async throws -> String {
            do {
                switch try await t.receive() { case .string(let s): return s; case .data(let d): return String(decoding: d, as: UTF8.self); @unknown default: return "" }
            } catch { if (t.response as? HTTPURLResponse)?.statusCode == 401 { throw ErrorAPI.sinAcceso }; throw error }
        }
        func mandar(_ s: String) async throws { try await t.send(.string(s)) }
        func cerrar() { t.cancel(with: .goingAway, reason: nil) }
    }
}

public enum Suceso: Sendable { case conectado, caido, sinAcceso, evento(Evento) }

/// La conexión con /ws: se reconecta sola, vuelve a pedir lo que estabas mirando y deja de insistir si te han quitado el acceso.
public actor EnVivo {
    public nonisolated let sucesos: AsyncStream<Suceso>
    private let boca: AsyncStream<Suceso>.Continuation
    private let peticion: URLRequest
    private let abre: any AbreCanales
    private let latido: Duration
    private let espera: @Sendable (Int) -> Duration

    private var tarea: Task<Void, Never>?
    private var pausa: Task<Void, Never>?
    private var canal: (any Canal)?
    private var oido = false
    private var siguiendo: [String] = []
    private var mirando: (id: String?, visible: Bool) = (nil, true)

    public init(_ peticion: URLRequest, abre: any AbreCanales = WebSocketReal(), latido: Duration = .seconds(20), espera: @escaping @Sendable (Int) -> Duration = EnVivo.esperaNormal) {
        self.peticion = peticion; self.abre = abre; self.latido = latido; self.espera = espera
        (sucesos, boca) = AsyncStream.makeStream()
    }
    public static func esperaNormal(_ intento: Int) -> Duration { .milliseconds(min(8000, 500 << min(intento, 5))) }

    public func arrancar() { if tarea == nil { tarea = Task { await girar() } } }
    public func parar() { tarea?.cancel(); tarea = nil; pausa?.cancel(); canal?.cerrar(); canal = nil }
    /// Al volver a primer plano o recuperar la red: si está esperando para reintentar, lo hace ya; si no, comprueba que la conexión sigue viva.
    public func despertar() async { pausa?.cancel(); await mandar(["t": .texto("ping")]) }

    /// De qué sesiones se quieren los mensajes.
    public func seguir(_ ids: [String]) async {
        let l = Array(Set(ids)).sorted()
        guard l != siguiendo else { return }
        siguiendo = l; await mandarSeguidas()
    }
    /// Qué sesión se está mirando, para que el servidor no avise de lo que ya se ve.
    public func mirar(_ id: String?, visible: Bool) async { mirando = (id, visible); await mandarMirada() }

    private func mandarSeguidas() async { await mandar(["t": .texto("sub"), "ids": .lista(siguiendo.map(JSON.texto))]) }
    private func mandarMirada() async { await mandar(["t": .texto("view"), "id": mirando.id.map(JSON.texto) ?? .nulo, "visible": .bool(mirando.visible)]) }
    private func mandar(_ j: JSON) async {
        guard let canal, let d = try? JSONEncoder().encode(j) else { return }
        try? await canal.mandar(String(decoding: d, as: UTF8.self))
    }

    private func girar() async {
        var intento = 0
        while !Task.isCancelled {
            var conectado = false
            do {
                let c = try await abre.abrir(peticion)
                if Task.isCancelled { c.cerrar(); return }
                canal = c; oido = true
                let vigia = Task { await vigilar(c) }
                defer { vigia.cancel(); c.cerrar() }
                await mandarSeguidas(); await mandarMirada()
                await mandar(["t": .texto("zona"), "zona": .texto(TimeZone.current.identifier)])
                while !Task.isCancelled {
                    let texto = try await c.recibir()
                    oido = true; intento = 0
                    if !conectado { conectado = true; boca.yield(.conectado) }
                    if let e = try? JSONDecoder().decode(Evento.self, from: Data(texto.utf8)) { boca.yield(.evento(e)) }
                }
            } catch ErrorAPI.sinAcceso {
                canal = nil; tarea = nil; boca.yield(.sinAcceso); return
            } catch {}
            canal = nil
            if Task.isCancelled { return }
            boca.yield(.caido)
            let cuanto = espera(intento); intento += 1
            let p = Task { _ = try? await Task.sleep(for: cuanto) }
            pausa = p; await p.value; pausa = nil
        }
    }
    /// Si entre un latido y el siguiente no llega nada (el móvil cambió de red, el portátil durmió), se corta para volver a conectar.
    private func vigilar(_ c: any Canal) async {
        while !Task.isCancelled {
            oido = false
            try? await c.mandar(#"{"t":"ping"}"#)
            try? await Task.sleep(for: latido)
            if Task.isCancelled { return }
            if !oido { c.cerrar(); return }
        }
    }
}
