import Foundation

// Lo que manda el motor. Los nombres son los del contrato (api/contrato), para poder comparar. Las horas van en milisegundos.

public struct Proyecto: Decodable, Identifiable, Hashable, Sendable {
    public let id, name: String
    public let path, icon, color: String
    public let sort: Double
    public let collapsed: Bool
    enum K: String, CodingKey { case id, name, path, icon, color, sort, collapsed }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        id = try c.decode(String.self, forKey: .id); name = try c.decode(String.self, forKey: .name)
        path = c.quizas(.path) ?? ""; icon = c.quizas(.icon) ?? "folder"; color = c.quizas(.color) ?? "gray"; sort = c.quizas(.sort) ?? 0
        collapsed = bandera(c, .collapsed)
    }
}
/// Los sí/no de la base de datos llegan como 0 y 1; los demás, como true y false.
func bandera<K: CodingKey>(_ c: KeyedDecodingContainer<K>, _ k: K) -> Bool { (c.quizas(k) as JSON?)?.si ?? false }

/// El grupo de los chats sueltos: para el motor es un proyecto más.
public let idChats = "chats"

public enum EstadoSesion: String, Sendable { case arrancando = "starting", reposo = "idle", trabajando = "working", teNecesita = "needs_you", cerrada = "ended", enPausa = "queued", desconocido }

public struct Pendiente: Decodable, Identifiable, Hashable, Sendable {
    public enum Clase: String, Sendable { case pregunta = "question", permiso = "permission", plan, secreto }
    public let reqId: String
    public let kind: Clase
    public let tool: String
    public let input: JSON
    public let suggestions: [JSON]
    public let at: Double
    public var id: String { reqId }
    enum K: String, CodingKey { case reqId, kind, tool, input, suggestions, at }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        reqId = try c.decode(String.self, forKey: .reqId)
        kind = Clase(rawValue: c.quizas(.kind) ?? "") ?? .permiso
        tool = c.quizas(.tool) ?? ""; input = c.quizas(.input) ?? .nulo; suggestions = c.quizas(.suggestions) ?? []; at = c.quizas(.at) ?? 0
    }
}

public struct EnCola: Decodable, Identifiable, Hashable, Sendable { public let id, text: String }
public struct TareaFondo: Decodable, Identifiable, Hashable, Sendable {
    public let id: String
    public let tipo, estado, descripcion, comando, agente, herramienta: String?
    public var titulo: String { [descripcion, comando, herramienta].compactMap { $0 }.first { !$0.isEmpty } ?? "Tarea \(id)" }
    /// De qué clase es, dicho en llano.
    public var clase: String {
        let t = tipo ?? "tarea"
        return (["shell": "Comando", "subagent": "Subagente", "monitor": "Vigilancia", "workflow": "Flujo", "teammate": "Compañero", "cloud session": "Sesión en la nube", "MCP task": "Herramienta"][t] ?? t) + (agente.map { " · " + $0 } ?? "")
    }
    /// La segunda línea: lo último que ha escrito o, si aún no hay nada, qué es.
    public func detalle(_ r: SalidaTarea?) -> String {
        if let u = r?.ultima, !u.isEmpty { return u }
        return r?.ruta != nil ? clase + " · aún no ha escrito nada" : clase
    }
}
/// Lo que se sabe de una tarea en segundo plano al preguntar por ella. Un motor anterior no dice desde cuándo ni lo último.
public struct SalidaTarea: Decodable, Hashable, Sendable {
    public let ruta, ultima: String?
    public let texto: String
    public let recortada: Bool
    public let desde: Double?
    public init(ruta: String?, ultima: String?, texto: String, recortada: Bool, desde: Double?) { self.ruta = ruta; self.ultima = ultima; self.texto = texto; self.recortada = recortada; self.desde = desde }
}
public struct Opcion: Decodable, Identifiable, Hashable, Sendable {
    public let id, label: String
    public init(id: String, label: String) { self.id = id; self.label = label }
}
public struct ACP: Decodable, Hashable, Sendable {
    public let context: Double?
    public let models, modes: [Opcion]
    public let model, mode, name: String?
    enum K: String, CodingKey { case context, models, modes, model, mode, name }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        context = c.quizas(.context); model = c.quizas(.model); mode = c.quizas(.mode); name = c.quizas(.name)
        models = (try? c.lista(.models)) ?? []; modes = (try? c.lista(.modes)) ?? []
    }
}
public struct LineaEstado: Decodable, Hashable, Sendable { public let model: String?; public let context: Double? }
public struct Rama: Decodable, Hashable, Sendable { public let branch: String; public let base: String? }
public struct Congelada: Decodable, Hashable, Sendable { public let desde: Double?; public let motivo: String? }

public struct Sesion: Decodable, Identifiable, Hashable, Sendable {
    public let id: String
    /// El de la lista unida puede no ser el de su motor (Sitios.swift).
    public internal(set) var projectId: String?
    public let parentId: String?
    public let name, cwd: String
    public let estado: EstadoSesion
    public let alive: Bool
    public let createdAt: Double
    public let lastActivity, seenAt, stoppedAt: Double?
    public let mode, model, effort: String?
    public let statusline: LineaEstado?
    public let bgTasks: Int
    public let tareas: [TareaFondo]
    public let asleep, pinned, retenida: Bool
    public let rama: Rama?
    public let sort: Double
    public let role, origin, batutaId, rutina: String?
    public let pending: [Pendiente]
    public let queue: [EnCola]
    public let congelada: Congelada?
    public let agent: String
    public let provider: String?
    public let acp: ACP?
    /// Por dónde ha pasado, y si la están moviendo ahora.
    public let mudanzas: [Mudanza]
    public let moviendo: Bool

    enum K: String, CodingKey { case id, projectId, parentId, name, cwd, status, alive, createdAt, lastActivity, seenAt, stoppedAt, mode, model, effort, statusline, bgTasks, tareas, asleep, pinned, retenida, rama, sort, role, origin, batutaId, rutina, pending, queue, congelada, agent, provider, acp, mudanzas, moviendo }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        id = try c.decode(String.self, forKey: .id); name = try c.decode(String.self, forKey: .name)
        cwd = c.quizas(.cwd) ?? ""; estado = EstadoSesion(rawValue: c.quizas(.status) ?? "") ?? .desconocido
        projectId = c.quizas(.projectId); parentId = c.quizas(.parentId); alive = bandera(c, .alive)
        createdAt = c.quizas(.createdAt) ?? 0; lastActivity = c.quizas(.lastActivity); seenAt = c.quizas(.seenAt); stoppedAt = c.quizas(.stoppedAt)
        mode = c.quizas(.mode); model = c.quizas(.model); effort = c.quizas(.effort); statusline = c.quizas(.statusline)
        bgTasks = c.quizas(.bgTasks) ?? 0; tareas = (try? c.lista(.tareas)) ?? []; asleep = bandera(c, .asleep); pinned = bandera(c, .pinned); retenida = bandera(c, .retenida)
        rama = c.quizas(.rama); sort = c.quizas(.sort) ?? 0; role = c.quizas(.role); origin = c.quizas(.origin); batutaId = c.quizas(.batutaId); rutina = c.quizas(.rutina)
        pending = (try? c.lista(.pending)) ?? []; queue = (try? c.lista(.queue)) ?? []; congelada = c.quizas(.congelada)
        agent = c.quizas(.agent) ?? "claude"; provider = c.quizas(.provider); acp = c.quizas(.acp)
        mudanzas = (try? c.lista(.mudanzas)) ?? []; moviendo = bandera(c, .moviendo)
    }
    public var ocupada: Bool { estado == .trabajando || estado == .teNecesita }
    /// El chat de un bot (no una de sus rutinas).
    public var esChatDeBot: Bool { batutaId != nil && rutina == nil && parentId == nil }
}

public struct Item: Decodable, Identifiable, Hashable, Sendable {
    public enum Clase: String, Sendable { case usuario = "user", texto = "assistant", paso = "tool", evento = "event" }
    public struct Agente: Decodable, Hashable, Sendable { public let tokens, durationMs, tools: Double?; public let type: String? }
    public let id: String
    public let ts: Double
    public let kind: Clase
    public let text: String
    public let images: [String]
    public let model, name, output, event: String?
    public let input, meta: JSON
    public let done, error: Bool
    public let add, del: Int
    public let agent: Agente?
    enum K: String, CodingKey { case id, ts, kind, text, images, model, name, output, event, input, meta, done, error, add, del, agent }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        id = try c.decode(String.self, forKey: .id); ts = c.quizas(.ts) ?? 0
        let k = try c.decode(String.self, forKey: .kind)
        guard let clase = Clase(rawValue: k) else { throw DecodingError.dataCorruptedError(forKey: .kind, in: c, debugDescription: k) }
        kind = clase; text = c.quizas(.text) ?? ""; images = c.quizas(.images) ?? []
        model = c.quizas(.model); name = c.quizas(.name); output = c.quizas(.output); event = c.quizas(.event)
        input = c.quizas(.input) ?? .nulo; meta = c.quizas(.meta) ?? .nulo
        done = c.quizas(.done) ?? false; error = c.quizas(.error) ?? false; add = c.quizas(.add) ?? 0; del = c.quizas(.del) ?? 0; agent = c.quizas(.agent)
    }
    /// La línea «Movida de taller a Este Mac», que no está en la conversación.
    init(mudanza m: Mudanza, id: String) {
        self.id = id; ts = m.at; kind = .evento; text = "Movida de \(m.de) a \(m.a)"; event = "mudanza"
        images = []; model = nil; name = nil; output = nil; input = .nulo; meta = .nulo; done = true; error = false; add = 0; del = 0; agent = nil
    }
}

public struct Sistema: Decodable, Hashable, Sendable { public let cpu, ram, ramUsed, ramTotal: Double? }
public struct Freno: Decodable, Hashable, Sendable { public let on: Bool; public let reason: String? }
public struct Uso: Decodable, Hashable, Sendable {
    public var h5, d7, r5, r7, at: Double?
    public init(h5: Double? = nil, d7: Double? = nil, r5: Double? = nil, r7: Double? = nil, at: Double? = nil) { self.h5 = h5; self.d7 = d7; self.r5 = r5; self.r7 = r7; self.at = at }
}
public struct Cuotas: Decodable, Hashable, Sendable {
    public let claude, antigravity: Uso?
    public init(claude: Uso? = nil, antigravity: Uso? = nil) { self.claude = claude; self.antigravity = antigravity }
}
public struct Actualizacion: Decodable, Hashable, Sendable { public let current: String; public let latest: String?; public let newer: Bool?; public let error: String? }

public struct EstadoMotor: Decodable, Sendable {
    public let machine: String
    public let projects: [Proyecto]
    public let sessions: [Sesion]
    public let system: Sistema?
    public let brake: Freno?
    public let cuotas: Cuotas?
    public let gasto: [String: Gasto]?
    public let update: Actualizacion?
    enum K: String, CodingKey { case machine, projects, sessions, system, brake, cuotas, gasto, update }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        machine = c.quizas(.machine) ?? ""; projects = try c.lista(.projects); sessions = try c.lista(.sessions)
        system = c.quizas(.system); brake = c.quizas(.brake); cuotas = c.quizas(.cuotas); gasto = c.quizas(.gasto); update = c.quizas(.update)
    }
}

// ---------- respuestas de la API ----------
public struct Version: Decodable, Sendable { public let contrato: Int; public let version: String? }
public struct DispositivoNuevo: Decodable, Sendable { public let id, token: String; public let version: String? }
public struct Dispositivo: Decodable, Identifiable, Hashable, Sendable {
    public let id, nombre: String
    public let creado: Double
    public let ultimoUso: Double?
    public let actual, conectado: Bool
}
public struct ListaDispositivos: Decodable, Sendable { public let dispositivos: [Dispositivo] }
public struct ModeloClaude: Decodable, Identifiable, Hashable, Sendable {
    public let alias, label: String
    public let defaultEffort: String?
    public var id: String { alias }
}
public struct ListaModelos: Decodable, Sendable { public let models: [ModeloClaude] }
public struct Agente: Decodable, Identifiable, Hashable, Sendable {
    public let id, label: String
    public let installed: Bool
    public let loggedIn: Bool?
}
public struct ListaAgentes: Decodable, Sendable { public let agents: [Agente] }
public struct TramoItems: Decodable, Sendable {
    public let items: [Item]
    public let antes: Int
    enum K: String, CodingKey { case items, antes }
    public init(from d: Decoder) throws { let c = try d.container(keyedBy: K.self); items = try c.lista(.items); antes = c.quizas(.antes) ?? 0 }
}
public struct RutinaBot: Decodable, Identifiable, Hashable, Sendable { public let id, nombre: String; public let days, time: String?; public let enabled: Double? }
/// Un bot (en el motor, «batuta»).
public struct Bot: Decodable, Identifiable, Hashable, Sendable {
    public let id, nombre, rol, forma, color: String
    public let proyectos: [String]
    public let chatId, grupo: String?
    public let fijada: Bool
    public let sort: Double
    public let tareas: [RutinaBot]
    enum K: String, CodingKey { case id, nombre, rol, forma, color, proyectos, chatId = "chat_id", grupo, fijada, sort, tareas }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        id = try c.decode(String.self, forKey: .id); nombre = try c.decode(String.self, forKey: .nombre)
        rol = c.quizas(.rol) ?? ""; forma = c.quizas(.forma) ?? ""; color = c.quizas(.color) ?? ""; proyectos = c.quizas(.proyectos) ?? []
        chatId = c.quizas(.chatId); grupo = c.quizas(.grupo); fijada = bandera(c, .fijada); sort = c.quizas(.sort) ?? 0; tareas = (try? c.lista(.tareas)) ?? []
    }
}
public struct ListaBots: Decodable, Sendable {
    public let batutas: [Bot]
    enum K: String, CodingKey { case batutas }
    public init(from d: Decoder) throws { batutas = try d.container(keyedBy: K.self).lista(.batutas) }
}
struct ConID: Decodable { let id: String }

// ---------- mensajes de /ws ----------
public enum Evento: Decodable, Sendable {
    case estado(EstadoMotor), proyectos([Proyecto]), sesiones([Sesion])
    case foto(id: String, items: [Item], antes: Int), items(id: String, items: [Item]), borrador(id: String, texto: String?)
    case bots, sistema(Sistema, Freno?), cuotas(Cuotas), gasto([String: Gasto]), actualizacion(Actualizacion), aviso(id: String?, texto: String), externo, pong
    /// De una versión del motor más nueva que la app: se ignora.
    case desconocido(String)

    enum K: String, CodingKey { case t, list, id, items, antes, text, system, brake, cuotas, gasto, update }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        let t = try c.decode(String.self, forKey: .t)
        switch t {
        case "state": self = .estado(try EstadoMotor(from: d))
        case "projects": self = .proyectos(try c.lista(.list))
        case "sessions": self = .sesiones(try c.lista(.list))
        case "snapshot": self = .foto(id: try c.decode(String.self, forKey: .id), items: try c.lista(.items), antes: c.quizas(.antes) ?? 0)
        case "items": self = .items(id: try c.decode(String.self, forKey: .id), items: try c.lista(.items))
        case "borrador": self = .borrador(id: try c.decode(String.self, forKey: .id), texto: c.quizas(.text))
        case "batutas": self = .bots
        case "system": self = .sistema(try c.decode(Sistema.self, forKey: .system), c.quizas(.brake))
        case "cuotas": self = .cuotas(try c.decode(Cuotas.self, forKey: .cuotas))
        case "gasto": self = .gasto(c.quizas(.gasto) ?? [:])
        case "update": self = .actualizacion(try c.decode(Actualizacion.self, forKey: .update))
        case "notice": self = .aviso(id: c.quizas(.id), texto: c.quizas(.text) ?? "")
        case "externo": self = .externo
        case "pong": self = .pong
        default: self = .desconocido(t)
        }
    }
}
