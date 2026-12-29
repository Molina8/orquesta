import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import Observation

// Llevar cosas de un sitio a otro. Los dos motores no se hablan: esta app baja el paquete de uno y lo sube al otro, por partes (server/src/traslado.ts).

/// Lo que hay en un sitio y por dónde va, para llevar solo lo que falte.
public struct ResumenTraslados: Decodable, Sendable {
    public struct Claude: Decodable, Sendable { public let sesion: Bool? }
    public struct Proyecto: Decodable, Sendable { public let id, nombre: String; public let ruta, commit: String?; public let refs: [String] }
    public let formato: Int
    public let so: String?
    public let claude: Claude
    /// Dónde van los proyectos en ese sitio. Un motor de antes no lo dice.
    public let carpeta: Carpeta?
    public let proyectos: [Proyecto]
    /// En un Mac los proyectos no se copian hasta que se elige dónde.
    var sinCarpeta: Bool { so == "darwin" && carpeta?.elegida != true }
    /// El mismo proyecto aquí.
    func suyo(_ p: Proyecto) -> Proyecto? { proyectos.first { $0.id == p.id } ?? proyectos.first { $0.ruta != nil && $0.ruta == p.ruta } }
}
/// La carpeta de proyectos de un sitio. En `quedan`, los que al cambiarla no se han podido llevar todavía.
public struct Carpeta: Decodable, Equatable, Sendable {
    public struct Queda: Decodable, Equatable, Sendable { public let nombre, porque: String }
    public let ruta: String
    public let elegida: Bool
    public let quedan: [Queda]?
}
public struct Paquete: Decodable, Sendable { public let id: String; public let bytes: Int; public let sha256: String }
public struct Recibido: Decodable, Sendable { public let proyecto: Proyecto?; public let como, sesion: String? }

public struct FalloTraslado: LocalizedError, Equatable, Sendable { public let texto: String; public init(_ t: String) { texto = t }; public var errorDescription: String? { texto } }

/// Un sitio, para llevar y traer: su cliente y cómo se llama.
public struct Extremo: Sendable {
    public let api: ClienteAPI, nombre: String
    public init(api: ClienteAPI, nombre: String) { self.api = api; self.nombre = nombre }
}

@MainActor @Observable public final class Mudanzas {
    public enum Paso: Equatable, Sendable {
        case esperando, preparando, copiando(Double), abriendo
        /// Hasta que el otro lado la tiene entera se puede dejar donde estaba.
        public var cancelable: Bool { self != .abriendo }
        public var texto: String { switch self { case .esperando: "al acabar lo que está haciendo"; case .preparando: "preparándola"; case .copiando(let p): "\(Int((p * 100).rounded())) %"; case .abriendo: "abriéndola" } }
    }
    public struct EnMarcha: Equatable, Sendable { public let a: String; public var paso: Paso }
    public enum Proyectos: Equatable, Sendable { case sinMirar, sinElegir, cambiando, trayendo(String, Int, Int), alDia(Int), fallo(String) }
    /// Las sesiones que se están moviendo ahora, y por dónde van.
    public private(set) var sesiones: [String: EnMarcha] = [:]
    public private(set) var proyectos = Proyectos.sinMirar
    /// Dónde van los proyectos en este Mac.
    public private(set) var carpeta: Carpeta?
    /// Los que no se pueden traer, porque no usan git.
    public private(set) var sinTraer: [String] = []

    /// El proyecto que se está llevando para empezar o mover una sesión.
    public private(set) var trayendoUno: String?

    /// Una mudanza a medias, por si la app se cierra o se corta la red: si ya había llegado entera (`lista`) se termina; si no, se deshace.
    struct Pendiente: Codable, Equatable { let sesion, paquete, entrada, nombre: String; let de, a: URL; var lista = false }
    private(set) var pendientes: [Pendiente] = []
    @ObservationIgnored private var tareas: [String: Task<Void, any Error>] = [:]
    @ObservationIgnored private var trayendo: Task<Void, Never>?
    @ObservationIgnored private let archivo: URL?
    @ObservationIgnored private let parte: Int
    @ObservationIgnored private let respiro: Duration
    public init(archivo: URL?, parte: Int = 4 << 20, respiro: Duration = .seconds(1)) {
        self.archivo = archivo; self.parte = parte; self.respiro = respiro
        if let archivo, let l = try? JSONDecoder().decode([Pendiente].self, from: Data(contentsOf: archivo)) { pendientes = l }
    }
    private func apuntar(_ que: (inout [Pendiente]) -> Void) {
        que(&pendientes)
        guard let archivo else { return }
        try? FileManager.default.createDirectory(at: archivo.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? JSONEncoder().encode(pendientes).write(to: archivo, options: .atomic)
    }

    // ---------- proyectos ----------
    /// Trae los proyectos que falten y pone al día los demás. Lo que en el destino sea propio no se toca.
    public func traer(de: Extremo, a: Extremo) async {
        if let t = trayendo { await t.value; return }
        let t = Task { await traerTodos(de: de, a: a) }
        trayendo = t; await t.value; trayendo = nil
    }
    private func traerTodos(de: Extremo, a: Extremo) async {
        do {
            let (alli, aqui) = try await mirar(de, a)
            carpeta = aqui.carpeta
            if aqui.sinCarpeta {
                guard aqui.carpeta != nil else { throw FalloTraslado("Falta actualizar Orquesta en \(a.nombre): lo hace sola detrás del servidor, y entonces te preguntará dónde van") }
                proyectos = .sinElegir; return
            }
            let faltan = alli.proyectos.filter { p in p.commit.map { c in aqui.suyo(p).map { $0.commit != c && !$0.refs.contains(c) } ?? true } ?? false }
            sinTraer = alli.proyectos.filter { $0.commit == nil && aqui.suyo($0) == nil }.map(\.nombre)
            var fallos: [String] = []
            for (n, p) in faltan.enumerated() {
                proyectos = .trayendo(p.nombre, n + 1, faltan.count)
                // Si uno falla, los demás siguen.
                do { try await llevar(p, de: de, a: a, tiene: aqui.suyo(p)?.refs ?? []) } catch { fallos.append("\(p.nombre): \(error.localizedDescription)") }
            }
            proyectos = fallos.isEmpty ? .alDia(alli.proyectos.count - sinTraer.count) : .fallo(fallos.joined(separator: "\n"))
        } catch { proyectos = .fallo(error.localizedDescription) }
    }
    /// Para enseñarla en Ajustes aunque no haya otro sitio del que traer nada.
    public func mirarCarpeta(en a: Extremo) async { if let c = try? await a.api.traslados().carpeta { carpeta = c } }
    /// Elige dónde van los proyectos y lleva ahí los que ya hubiera copiado Orquesta, con sus sesiones. Lo que venga después también va ahí.
    public func elegirCarpeta(_ ruta: String, en a: Extremo) async throws {
        if let t = trayendo { await t.value }
        let antes = proyectos
        proyectos = .cambiando
        do { carpeta = try await a.api.elegirCarpeta(ruta); proyectos = .sinMirar } catch { proyectos = antes; throw error }
    }
    /// Deja en el destino un proyecto, al día. Devuelve cómo se llama allí.
    @discardableResult public func asegurar(_ id: String, de: Extremo, a: Extremo) async throws -> String {
        let (alli, aqui) = try await mirar(de, a)
        guard let p = alli.proyectos.first(where: { $0.id == id }) else { throw FalloTraslado("Ese proyecto ya no está en \(de.nombre)") }
        guard let c = p.commit else { throw FalloTraslado("«\(p.nombre)» no usa git o aún no tiene ningún commit: así no se puede llevar a \(a.nombre)") }
        if let y = aqui.suyo(p), y.commit == c || y.refs.contains(c) { return y.id }
        if aqui.sinCarpeta { throw FalloTraslado("Elige antes dónde van los proyectos, en Ajustes › Este Mac") }
        trayendoUno = p.nombre; defer { trayendoUno = nil }
        return try await llevar(p, de: de, a: a, tiene: aqui.suyo(p)?.refs ?? [])
    }
    private func mirar(_ de: Extremo, _ a: Extremo) async throws -> (ResumenTraslados, ResumenTraslados) {
        async let x = resumen(de), y = resumen(a)
        let r = try await (x, y)
        guard r.0.formato == r.1.formato else { throw FalloTraslado("\(de.nombre) y \(a.nombre) tienen versiones que no se entienden: actualiza las dos en Ajustes › Versión") }
        return r
    }
    private func resumen(_ e: Extremo) async throws -> ResumenTraslados {
        do { return try await e.api.traslados() }
        // Un motor de antes no conoce esta ruta.
        catch ErrorAPI.servidor { throw FalloTraslado("Actualiza \(e.nombre) para poder llevar cosas de un sitio a otro") }
        catch { throw FalloTraslado("\(e.nombre): \(error.localizedDescription)") }
    }
    @discardableResult private func llevar(_ p: ResumenTraslados.Proyecto, de: Extremo, a: Extremo, tiene: [String]) async throws -> String {
        let q = try await de.api.empaquetar(proyecto: p.id, tiene: tiene)
        defer { Task { try? await de.api.tirarTraslado(q.id) } }
        let e = try await copiar(q, de: de, a: a) { _ in }
        return try await a.api.recibir(e, de: de.nombre, a: a.nombre).proyecto?.id ?? p.id
    }

    // ---------- sesiones ----------
    /// Mueve una sesión. `ocupada` dice si aún trabaja: mientras, espera, salvo que se pida pararla. `llegada`, si ya se ve en el destino.
    public func mover(_ s: Sesion, de: Extremo, a: Extremo, parando: Bool = false, ocupada: @escaping @MainActor () -> Bool, llegada: @escaping @MainActor () -> Bool) async throws {
        guard sesiones[s.id] == nil else { return }
        sesiones[s.id] = EnMarcha(a: a.nombre, paso: parando || !ocupada() ? .preparando : .esperando)
        let t = Task { try await llevar(s, de: de, a: a, parando: parando, ocupada: ocupada) }
        tareas[s.id] = t
        defer { sesiones[s.id] = nil; tareas[s.id] = nil }
        do { try await t.value } catch { if t.isCancelled { return }; throw error }
        // Deja de verse aquí un momento antes de verse allí: hasta entonces, sigue «abriéndola».
        for _ in 0..<100 where !llegada() { try? await Task.sleep(for: .milliseconds(50)) }
    }
    /// La deja donde estaba, si aún se puede.
    public func cancelar(_ id: String) { if sesiones[id]?.paso.cancelable == true { tareas[id]?.cancel() } }

    private func llevar(_ s: Sesion, de: Extremo, a: Extremo, parando: Bool, ocupada: @MainActor () -> Bool) async throws {
        if !parando { while ocupada() { try await Task.sleep(for: .milliseconds(300)) } }
        sesiones[s.id]?.paso = .preparando
        // Primero lo que puede fallar sin haberla parado: el destino, la cuenta y su proyecto.
        let aqui = try await resumen(a)
        guard aqui.claude.sesion != false else { throw FalloTraslado("Claude Code no tiene la sesión iniciada en \(a.nombre)") }
        var tiene: [String] = []
        if let p = s.projectId, p != idChats {
            let suyo = try await asegurar(p, de: de, a: a)
            tiene = try await resumen(a).proyectos.first { $0.id == suyo }?.refs ?? []
        }
        try Task.checkCancellation()
        let q = try await de.api.empaquetar(sesion: s.id, tiene: tiene, parar: parando)
        var entrada: String?
        do {
            sesiones[s.id]?.paso = .copiando(0)
            let e = try await copiar(q, de: de, a: a, llega: { e in
                entrada = e
                apuntar { $0.append(Pendiente(sesion: s.id, paquete: q.id, entrada: e, nombre: a.nombre, de: de.api.base, a: a.api.base)) }
            }) { sesiones[s.id]?.paso = .copiando($0) }
            try Task.checkCancellation()
            sesiones[s.id]?.paso = .abriendo
            _ = try await a.api.recibir(e, de: de.nombre, a: a.nombre)
        } catch {
            // Sigue donde estaba, como si nada. En otra tarea, porque esta puede estar cancelada.
            let e = entrada
            await Task { try? await de.api.tirarTraslado(q.id); if let e { try? await a.api.tirarTraslado(e) } }.value
            apuntar { $0.removeAll { $0.paquete == q.id } }
            throw error
        }
        apuntar { l in for n in l.indices where l[n].paquete == q.id { l[n].lista = true } }
        guard let p = pendientes.first(where: { $0.paquete == q.id }) else { return }
        try await rematar(p, de: de.api, a: a.api)
    }
    /// Los dos últimos pasos: el origen la suelta y el destino la activa. Se pueden repetir las veces que haga falta.
    private func rematar(_ p: Pendiente, de: ClienteAPI, a: ClienteAPI) async throws {
        do {
            try await insistir { try await de.confirmarTraslado(p.paquete, a: p.nombre) }
            try await insistir { try await a.activarTraslado(p.entrada) }
        } catch let e as ErrorAPI {
            guard case .servidor = e else { throw FalloTraslado("Ha llegado a \(p.nombre), pero se ha cortado la conexión. Se terminará de mover sola al volver") }
            // Ha seguido en el origen: lo que llegó sobra.
            apuntar { $0.removeAll { $0 == p } }
            try? await a.tirarTraslado(p.entrada)
            throw e
        }
        apuntar { $0.removeAll { $0 == p } }
    }
    /// Al conectar con los dos sitios: lo que se quedó a falta del último paso.
    public func terminarPendientes(_ apis: [ClienteAPI]) async {
        for p in pendientes where sesiones[p.sesion] == nil {
            guard let de = apis.first(where: { $0.base == p.de }), let a = apis.first(where: { $0.base == p.a }) else { continue }
            if p.lista { try? await rematar(p, de: de, a: a); continue }
            // No llegó entera: el origen la suelta. Si no contesta, se deja para la próxima vez.
            do { try await de.tirarTraslado(p.paquete) } catch ErrorAPI.servidor { /* ya no la tenía bloqueada */ } catch { continue }
            try? await a.tirarTraslado(p.entrada)
            apuntar { $0.removeAll { $0 == p } }
        }
    }

    // ---------- la copia ----------
    /// Baja el paquete de un sitio y lo sube al otro, por partes. Si una parte falla por la red, se repite.
    private func copiar(_ q: Paquete, de: Extremo, a: Extremo, llega: (String) -> Void = { _ in }, avance: (Double) -> Void) async throws -> String {
        let e = try await a.api.nuevaEntrada(q)
        llega(e)
        var i = 0
        while i < q.bytes {
            try Task.checkCancellation()
            let fin = min(i + parte, q.bytes), desde = i
            let d = try await insistir { try await de.api.trozo(q.id, desde: desde, hasta: fin) }
            try await insistir { try await a.api.subirTrozo(d, a: e, desde: desde) }
            i = fin; avance(Double(i) / Double(q.bytes))
        }
        return e
    }
    private func insistir<T: Sendable>(_ que: @MainActor () async throws -> T) async throws -> T {
        for n in 1...3 {
            do { return try await que() } catch ErrorAPI.sinConexion(let m) { if n == 3 { throw ErrorAPI.sinConexion(m) }; try await Task.sleep(for: respiro * n) }
        }
        fatalError("inalcanzable")
    }
}

extension ClienteAPI {
    public func traslados() async throws -> ResumenTraslados { try await pedir("/api/traslados") }
    /// A otro disco se copia entero: puede tardar.
    public func elegirCarpeta(_ ruta: String) async throws -> Carpeta { try await pedir("/api/traslados/carpeta", "POST", ["ruta": .texto(ruta)], espera: 1800) }
    public func empaquetar(proyecto: String, tiene: [String]) async throws -> Paquete { try await pedir("/api/traslados", "POST", ["proyecto": .texto(proyecto), "tiene": .lista(tiene.map { .texto($0) })], espera: 300) }
    /// La para, la bloquea y hace su paquete.
    public func empaquetar(sesion: String, tiene: [String], parar: Bool) async throws -> Paquete { try await pedir("/api/traslados", "POST", ["sesion": .texto(sesion), "tiene": .lista(tiene.map { .texto($0) }), "parar": .bool(parar)], espera: 300) }
    func trozo(_ id: String, desde: Int, hasta: Int) async throws -> Data {
        let d = try await bajar("/api/traslados/\(id)/archivo", desde: desde, hasta: hasta)
        guard d.count == hasta - desde else { throw ErrorAPI.sinConexion("La copia se ha cortado") }
        return d
    }
    func nuevaEntrada(_ p: Paquete) async throws -> String { (try await pedir("/api/traslados/entrada", "POST", ["bytes": .numero(Double(p.bytes)), "sha256": .texto(p.sha256)]) as ConID).id }
    func subirTrozo(_ d: Data, a id: String, desde: Int) async throws { try await subirCrudo("/api/traslados/\(id)?desde=\(desde)", d) }
    func recibir(_ id: String, de: String, a: String) async throws -> Recibido { try await pedir("/api/traslados/\(id)/recibir", "POST", ["de": .texto(de), "a": .texto(a)], espera: 300) }
    func confirmarTraslado(_ id: String, a: String) async throws { _ = try await pedir("/api/traslados/\(id)/confirmar", "POST", ["a": .texto(a)]) as JSON }
    func activarTraslado(_ id: String) async throws { _ = try await pedir("/api/traslados/\(id)/activar", "POST", [:], espera: 120) as JSON }
    func tirarTraslado(_ id: String) async throws { _ = try await pedir("/api/traslados/\(id)", "DELETE") as JSON }
}
