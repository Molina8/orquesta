import Foundation
import Observation

/// Todo lo que se sabe de un servidor, al día por /ws. Las pantallas leen de aquí y actúan por aquí.
@MainActor @Observable public final class Tienda {
    public enum Fase: Sendable { case conectando, conectada, caida, sinAcceso }
    public struct Aviso: Identifiable, Equatable, Sendable {
        public let id = UUID(); public let texto: String; public let malo: Bool; public let sesion: String?
        public init(texto: String, malo: Bool, sesion: String? = nil) { self.texto = texto; self.malo = malo; self.sesion = sesion }
    }

    public private(set) var fase = Fase.conectando
    /// Ya ha llegado el estado alguna vez: lo que se ve puede estar viejo, pero no vacío.
    public private(set) var lista = false
    public private(set) var maquina = ""
    public private(set) var proyectos: [Proyecto] = []
    public private(set) var sesiones: [Sesion] = []
    public private(set) var bots: [Bot]?
    public private(set) var items: [String: [Item]] = [:]
    public private(set) var antes: [String: Int] = [:]
    public private(set) var ultimos: [String: Item] = [:]
    public private(set) var escribiendo: [String: String] = [:]
    public private(set) var bandeja: [Enviado] = []
    public private(set) var sistema: Sistema?
    public private(set) var freno: Freno?
    public private(set) var cuotas: Cuotas?
    public private(set) var gasto: [String: Gasto] = [:]
    public private(set) var actualizacion: Actualizacion?
    public enum PuestaAlDia: Equatable, Sendable { case quieta, buscando, enMarcha, fallo(String) }
    /// Cómo va buscar o instalar la versión nueva del servidor.
    public private(set) var puestaAlDia = PuestaAlDia.quieta
    public private(set) var modelos: [ModeloClaude] = []
    public var aviso: Aviso?

    @ObservationIgnored public let api: ClienteAPI
    @ObservationIgnored private let vivo: EnVivo
    @ObservationIgnored private var escucha: Task<Void, Never>?
    @ObservationIgnored private var usados: Set<String> = []
    @ObservationIgnored private var cargando: Set<String> = []
    @ObservationIgnored private var mirando: String?
    /// La que se sigue en vivo, esté o no la app delante.
    @ObservationIgnored private var siguiendo: String?

    public init(api: ClienteAPI, abre: any AbreCanales = WebSocketReal()) { self.api = api; vivo = EnVivo(api.peticionEnVivo(), abre: abre) }

    // ---------- conexión ----------
    public func arrancar() {
        guard escucha == nil else { return }
        escucha = Task { [weak self, vivo] in
            await vivo.arrancar()
            for await s in vivo.sucesos { guard let self else { return }; self.recibir(s) }
        }
    }
    public func parar() { escucha?.cancel(); escucha = nil; Task { [vivo] in await vivo.parar() } }
    public func despertar() { Task { [vivo] in await vivo.despertar() } }
    private func recibir(_ s: Suceso) {
        switch s {
        case .conectado: fase = .conectada
        case .caido: fase = .caida
        case .sinAcceso: fase = .sinAcceso
        case .evento(let e): aplicar(e)
        }
    }
    /// La sesión que hay en pantalla: se reciben sus mensajes y se marca como vista.
    public func mirar(_ id: String?, visible: Bool = true) {
        mirando = visible ? id : nil; siguiendo = id
        Task { [vivo] in await vivo.seguir(id.map { [$0] } ?? []); await vivo.mirar(id, visible: visible) }
        marcarVista()
    }
    /// Un chat se va de la pantalla. Si ya se mira otro, no se toca: SwiftUI pone el nuevo antes de quitar el viejo.
    public func dejar(_ id: String) { if siguiendo == id { mirar(nil) } }
    private func marcarVista() {
        guard let id = mirando, let s = sesion(id), let p = s.stoppedAt, p > (s.seenAt ?? 0) else { return }
        Task { [api] in try? await api.accion(id, "seen") }
    }

    func aplicar(_ e: Evento) {
        switch e {
        case .estado(let x):
            avisarCambios(x.sessions)
            maquina = x.machine; proyectos = x.projects; sesiones = x.sessions; sistema = x.system
            freno = x.brake ?? freno; cuotas = x.cuotas ?? cuotas; gasto = x.gasto ?? gasto; actualizacion = x.update ?? actualizacion
            lista = true; marcarVista(); recargarBots(); cargarModelos()
        case .proyectos(let l): proyectos = l
        case .sesiones(let l): avisarCambios(l); sesiones = l; marcarVista()
        case .foto(let id, let l, let n):
            // Si aún escribe, el motor manda lo que lleva justo después de la foto.
            escribiendo[id] = nil; items[id] = l; antes[id] = n; ultimos[id] = l.last; retirar(id)
        case .items(let id, let nuevos):
            var l = items[id] ?? []
            var donde = Dictionary(l.enumerated().map { ($1.id, $0) }) { a, _ in a }
            for it in nuevos { if let n = donde[it.id] { l[n] = it } else { donde[it.id] = l.count; l.append(it) } }
            items[id] = l; ultimos[id] = l.last; retirar(id)
        case .borrador(let id, let t): escribiendo[id] = t?.isEmpty == false ? t : nil
        case .bots: recargarBots()
        case .sistema(let s, let f): sistema = s; freno = f ?? freno
        case .cuotas(let c): cuotas = c
        case .gasto(let g): gasto = g
        case .actualizacion(let a): actualizacion = a
        case .aviso(let id, let t):
            // Lo de «te está esperando» ya lo dicen el punto y la tarjeta.
            if !t.isEmpty, t.firstMatch(of: #/(?i)waiting for your input|needs your (?:permission|attention)/#) == nil { aviso = Aviso(texto: t, malo: false, sesion: id) }
        case .externo, .pong, .desconocido: break
        }
    }
    private func avisarCambios(_ nuevas: [Sesion]) {
        guard lista else { return }
        let antes = Dictionary(sesiones.map { ($0.id, $0.estado) }) { a, _ in a }
        for s in nuevas where s.id != mirando {
            guard let a = antes[s.id], a != s.estado else { continue }
            if s.estado == .teNecesita { aviso = Aviso(texto: "\(s.name) te necesita", malo: false, sesion: s.id) }
            else if s.estado == .reposo, a == .trabajando, s.parentId == nil { aviso = Aviso(texto: "\(s.name) ha terminado", malo: false, sesion: s.id) }
        }
    }
    private func retirar(_ id: String) { bandeja = asentar(bandeja, id, items[id] ?? [], &usados) }
    public func recargarBots() { Task { if let b = try? await api.bots() { bots = b } } }

    private func cargarModelos() { guard modelos.isEmpty else { return }; Task { if let m = try? await api.modelos() { modelos = m } } }

    // ---------- consultas ----------
    public func sesion(_ id: String?) -> Sesion? { id.flatMap { i in sesiones.first { $0.id == i } } }
    public func indicador(_ s: Sesion) -> Indicador { s.estado == .cerrada ? .cerrada : OrquestaKit.indicador(s, ultimo: ultimos[s.id]) }
    /// Las de los proyectos, sin los trabajos de los bots; las fijadas, arriba.
    public var ordenadas: [Sesion] { sesiones.filter { $0.batutaId == nil }.sorted { $0.pinned == $1.pinned ? $0.sort < $1.sort : $0.pinned } }

    // ---------- acciones ----------
    public func fallar(_ e: any Error) { aviso = Aviso(texto: e.localizedDescription, malo: true, sesion: nil) }
    /// Hace algo y, si falla, lo dice. Devuelve si ha ido bien.
    @discardableResult public func hacer(_ que: (ClienteAPI) async throws -> Void) async -> Bool {
        do { try await que(api); return true } catch { if error as? ErrorAPI == .sinAcceso { fase = .sinAcceso }; fallar(error); return false }
    }
    @discardableResult public func accion(_ s: Sesion, _ cual: String, _ cuerpo: JSON = [:]) async -> Bool { await hacer { try await $0.accion(s.id, cual, cuerpo) } }

    public func buscarActualizacion() async {
        guard puestaAlDia != .enMarcha, puestaAlDia != .buscando else { return }
        puestaAlDia = .buscando
        do { let a = try await api.actualizacion(buscar: true); actualizacion = a; puestaAlDia = a.error.map { PuestaAlDia.fallo($0) } ?? .quieta } catch { puestaAlDia = .fallo(error.localizedDescription) }
    }
    /// Actualiza el servidor y espera a que vuelva con la versión nueva, que llega sola al reconectar.
    public func actualizarServidor() async {
        guard puestaAlDia != .enMarcha, let antes = actualizacion?.current else { return }
        puestaAlDia = .enMarcha
        do { try await api.actualizar() } catch { puestaAlDia = .fallo(error.localizedDescription); return }
        let fin = Date.now.addingTimeInterval(5 * 60)
        while actualizacion?.current == antes, Date.now < fin { try? await Task.sleep(for: .milliseconds(200)) }
        puestaAlDia = actualizacion?.current == antes ? .fallo("Está tardando. Mira ~/.orquesta/actualizacion.log en el servidor.") : .quieta
    }

    /// Envía un mensaje. Si no llega a enviarse devuelve false, para que quien lo escribió no lo pierda.
    public func enviar(_ texto: String, _ adjuntos: [Adjunto] = [], a s: Sesion, como: ComoEnviar) async -> Bool {
        let como = s.ocupada ? como : .ahora
        let o = Enviado(clave: UUID().uuidString, sesion: s.id, texto: texto, at: ahoraMs, enCola: s.ocupada, como: como, base: items[s.id].map { l in l.count { $0.kind == .usuario } }, imagenes: adjuntos.map(\.url))
        if como != .cola { bandeja.append(o) }
        let bien = await accion(s, "send", ["text": .texto(texto), "attachments": .lista(adjuntos.map { .texto($0.path) }), "how": .texto(como.rawValue)])
        if !bien { bandeja.removeAll { $0.clave == o.clave } }
        else { Task { try? await Task.sleep(for: .seconds(120)); bandeja.removeAll { $0.clave == o.clave } } }
        return bien
    }
    public func decidir(_ s: Sesion, _ p: Pendiente, _ cuerpo: [String: JSON]) async -> Bool { await accion(s, "decide", .objeto(cuerpo.merging(["reqId": .texto(p.reqId)]) { a, _ in a })) }
    public func cargarAnteriores(_ id: String) async {
        guard let primero = items[id]?.first, (antes[id] ?? 0) > 0, cargando.insert(id).inserted else { return }
        defer { cargando.remove(id) }
        await hacer { api in
            let r = try await api.anteriores(id, antesDe: primero.id)
            let ya = Set((items[id] ?? []).map(\.id))
            items[id] = r.items.filter { !ya.contains($0.id) } + (items[id] ?? []); antes[id] = r.antes
        }
    }
}
