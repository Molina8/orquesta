import Foundation

// Estado de las sesiones y de los bots, portado de web/src/util.ts, arbol.ts y batutas-util.ts.

public enum Punto: String, Sendable {
    case trabaja, pregunta, listo, falla, cola
    public var texto: String { switch self { case .trabaja: "Trabajando"; case .pregunta: "Te necesita"; case .listo: "Por revisar"; case .falla: "Falló"; case .cola: "En pausa" } }
}
public enum Indicador: Sendable {
    case trabajando, teNecesita, porRevisar, fallo, arrancando, cerrada, enPausa, reposo
    public var punto: Punto? { switch self { case .trabajando, .arrancando: .trabaja; case .teNecesita: .pregunta; case .porRevisar: .listo; case .fallo: .falla; case .enPausa: .cola; case .cerrada, .reposo: nil } }
    public var texto: String { switch self { case .trabajando: "Trabajando"; case .teNecesita: "Te necesita"; case .porRevisar: "Por revisar"; case .fallo: "Falló"; case .arrancando: "Arrancando"; case .cerrada: "Cerrada"; case .enPausa: "En pausa"; case .reposo: "En reposo" } }
}
public func indicador(_ s: Sesion, ultimo: Item? = nil) -> Indicador {
    if s.estado == .teNecesita || !s.pending.isEmpty { return .teNecesita }
    switch s.estado { case .trabajando: return .trabajando; case .arrancando: return .arrancando; case .enPausa: return .enPausa; default: break }
    if ultimo?.kind == .evento, ultimo?.event == "error" { return .fallo }
    if s.estado == .reposo, let p = s.stoppedAt, p > (s.seenAt ?? 0) { return .porRevisar }
    return .reposo
}

/// Raíces de cada proyecto y, colgando de cada sesión, sus hijas. Una hija solo cuelga de su directora si están en el mismo proyecto.
public struct Arbol: Sendable {
    private var porRaiz: [String: [Sesion]] = [:], porMadre: [String: [Sesion]] = [:]
    public init(_ ordenadas: [Sesion]) {
        let proyecto = Dictionary(ordenadas.map { ($0.id, $0.projectId) }) { a, _ in a }
        for s in ordenadas {
            if let m = s.parentId, let suyo = proyecto[m], suyo == s.projectId { porMadre[m, default: []].append(s) } else { porRaiz[s.projectId ?? "", default: []].append(s) }
        }
    }
    public func raices(_ proyecto: String) -> [Sesion] { porRaiz[proyecto] ?? [] }
    public func hijas(_ sesion: String) -> [Sesion] { porMadre[sesion] ?? [] }
}
/// «Chats» solo si tiene alguna sesión, y al final.
public func proyectosVisibles(_ ps: [Proyecto], _ sesiones: [Sesion]) -> [Proyecto] {
    ps.filter { $0.id != idChats }.sorted { $0.sort < $1.sort } + (sesiones.contains { $0.projectId == idChats } ? ps.filter { $0.id == idChats } : [])
}

private let agentes = ["claude": "Claude", "antigravity": "Antigravity", "codex": "Codex", "opencode": "OpenCode"]
private let cuentasPropias = ["claude": "Tu suscripción", "antigravity": "Cuenta de Google", "codex": "Cuenta de ChatGPT", "opencode": "Modelos de OpenCode"]
private let proveedores = ["anthropic": "Anthropic", "openrouter": "OpenRouter", "xai": "xAI", "openai": "OpenAI"]
public func nombreAgente(_ a: String) -> String { agentes[a] ?? a }
public func nombreProveedor(_ p: String) -> String { proveedores[p] ?? p }
/// Con qué cuenta trabaja una sesión: la del agente o una clave de API.
public func cuentaSesion(_ s: Sesion) -> String { s.provider.flatMap { $0.isEmpty ? nil : nombreProveedor($0) } ?? cuentasPropias[s.agent] ?? "Su cuenta" }
/// Segunda línea de una sesión en reposo: el modelo, la cuenta si es de pago por uso y la rama si es propia.
public func lineaSesion(_ s: Sesion) -> String {
    let m = s.statusline?.model ?? nombreModelo(s.model)
    return [m.isEmpty ? nombreAgente(s.agent) : m, s.provider.map(nombreProveedor) ?? "", s.rama?.branch ?? ""].filter { !$0.isEmpty }.joined(separator: " · ")
}
public func subtituloSesion(_ s: Sesion, _ i: Indicador) -> String {
    if let p = s.pending.first { return titular(p) }
    if i == .trabajando { return "Trabajando…" }
    if i == .arrancando { return "Arrancando…" }
    if s.estado == .enPausa { return "En pausa · empieza cuando haya hueco" }
    if s.asleep { return "Dormida · despierta al escribirle" }
    if s.estado == .cerrada { return "Cerrada" }
    return lineaSesion(s)
}

/// Un modo de permisos. `tono` es el nombre del color en OrquestaUI.
public struct Modo: Identifiable, Hashable, Sendable { public let id, label, pista, tono: String }
public let modosClaude = [
    Modo(id: "manual", label: "Preguntar", pista: "Te pide permiso antes de cambiar nada", tono: "aviso"),
    Modo(id: "acceptEdits", label: "Aceptar ediciones", pista: "Edita archivos sin preguntar; pregunta para comandos", tono: "trabajo"),
    Modo(id: "plan", label: "Plan", pista: "Solo investiga y te propone un plan", tono: "cola"),
    Modo(id: "auto", label: "Auto", pista: "Decide solo y para en lo arriesgado", tono: "bien"),
]
public func modo(_ id: String?) -> Modo {
    modosClaude.first { $0.id == id } ?? (id == "bypassPermissions" ? Modo(id: "bypassPermissions", label: "Sin permisos", pista: "Lo hace todo sin preguntar", tono: "error") : modosClaude[0])
}
/// Los modos que anuncia un agente ACP y, si no lo trae, el «Auto» de Orquesta.
public func modosACP(_ l: [Opcion]) -> [Modo] {
    let igual = ["default": 0, "manual": 0, "accept-edits": 1, "acceptedits": 1, "plan": 2, "auto": 3]
    var r = l.map { o in let m = igual[o.id.lowercased()].map { modosClaude[$0] }; return Modo(id: o.id, label: o.label, pista: m?.pista ?? "", tono: m?.tono ?? "t2") }
    if !r.isEmpty, !r.contains(where: { $0.id == "auto" }) { r.append(modosClaude[3]) }
    return r
}

// ---------- lo que espera tu respuesta ----------
public func resumenPermiso(_ p: Pendiente) -> (titulo: String, detalle: String?) {
    let i = p.input
    func t(_ k: String) -> String { i[k].cadena ?? "" }
    let f = nombreArchivo(t("file_path")), todo = i == .nulo || i == .objeto([:]) ? nil : i.bonito
    if i["pantalla"].si { return (i["titulo"].cadena ?? "Hacer algo que necesita tu permiso", i["detalle"].cadena) }
    switch p.tool {
    case "Bash": return (i["description"].cadena ?? "Ejecutar un comando", i["command"].cadena)
    case "Edit": return ("Editar " + f, t("file_path") + "\n\n" + recortar(diferencias(i), 60))
    case "MultiEdit": return ("Editar " + f, t("file_path") + "\n\n" + recortar(i["edits"].elementos.map(diferencias).joined(separator: "\n···\n"), 60))
    case "Write": return ("Crear o sobrescribir " + f, t("file_path") + "\n\n" + recortar(t("content"), 40))
    case "NotebookEdit": return ("Editar " + nombreArchivo(t("notebook_path")), t("notebook_path"))
    case "WebFetch": return ("Leer una página web", t("url"))
    case "WebSearch": return ("Buscar en la web «\(t("query"))»", nil)
    case "Read": return ("Leer " + f, t("file_path"))
    case let n where n.hasPrefix("mcp__"): let (srv, h) = partesMCP(n); return ("Usar \(h) de \(srv)", todo)
    default: return ("Usar " + p.tool, todo)
    }
}
/// Si se corta, se dice: nadie debe aprobar algo creyendo que lo ha visto entero.
private func recortar(_ t: String, _ n: Int) -> String {
    let l = t.components(separatedBy: "\n")
    return l.count <= n ? t : l.prefix(n).joined(separator: "\n") + "\n… (\(l.count - n) líneas más)"
}
public func titular(_ p: Pendiente) -> String {
    switch p.kind {
    case .pregunta: p.input["questions"].elementos.first?["question"].cadena ?? "Tiene una pregunta"
    case .plan: "Tiene un plan listo para que lo revises"
    case .secreto: "Necesita un secreto: " + (p.input["nombre"].cadena ?? "")
    case .permiso: resumenPermiso(p).titulo
    }
}

/// Lo que vas eligiendo en una tarjeta de preguntas.
public struct Respuestas: Sendable {
    public struct Opcion: Identifiable, Hashable, Sendable {
        public let id, titulo, descripcion: String
        public let recomendada: Bool
    }
    public struct Pregunta: Identifiable, Sendable { public let id: Int; public let texto, cabecera: String; public let varias: Bool; public let opciones: [Opcion] }
    public static let otra = "__otra"
    public let preguntas: [Pregunta]
    public var otras: [Int: String] = [:]
    private var elegidas: [Int: [String]] = [:]
    public init(_ p: Pendiente) {
        preguntas = p.input["questions"].elementos.enumerated().map { n, q in
            Pregunta(id: n, texto: q["question"].cadena ?? "", cabecera: q["header"].cadena ?? "", varias: q["multiSelect"].si, opciones: q["options"].elementos.compactMap { o in
                guard let l = o["label"].cadena else { return nil }
                let limpio = l.replacing(#/(?i)\s*\((?:recomendad[ao]|recommended)\)/#, with: "")
                return Opcion(id: l, titulo: limpio, descripcion: o["description"].cadena ?? "", recomendada: limpio != l)
            })
        }
        for q in preguntas where !q.varias { if let o = q.opciones.first { elegidas[q.id] = [o.id] } }
    }
    public func elegida(_ q: Int, _ o: String) -> Bool { elegidas[q]?.contains(o) ?? false }
    public mutating func pulsar(_ q: Int, _ o: String) {
        guard preguntas.indices.contains(q), preguntas[q].varias else { elegidas[q] = [o]; return }
        if let n = elegidas[q]?.firstIndex(of: o) { elegidas[q]!.remove(at: n) } else { elegidas[q, default: []].append(o) }
    }
    public func paraEnviar() -> [String: String] {
        Dictionary(preguntas.map { q in (q.texto, (elegidas[q.id] ?? []).map { $0 == Self.otra ? otras[q.id] ?? "" : $0 }.filter { !$0.isEmpty }.joined(separator: ", ")) }) { a, _ in a }
    }
}

// ---------- bots ----------
public enum Pose: String, Sendable { case reposo, trabaja, necesita, listo, falla }
public struct EstadoBot: Equatable, Sendable { public let pose: Pose; public let aviso: Int }
/// Sus trabajos y las sesiones hijas que lanzó desde su chat.
public func trabajos(de bot: String, en sesiones: [Sesion]) -> [Sesion] {
    let suyas = Set(sesiones.filter { $0.batutaId == bot }.map(\.id))
    return sesiones.filter { suyas.contains($0.id) || $0.parentId.map(suyas.contains) == true }
}
public func estadoBot(_ trabajos: [Sesion], _ ultimos: [String: Item]) -> EstadoBot {
    let ind = trabajos.map { indicador($0, ultimo: ultimos[$0.id]) }
    let necesita = ind.count { $0 == .teNecesita }
    if necesita > 0 { return .init(pose: .necesita, aviso: necesita) }
    if ind.contains(where: { [.trabajando, .arrancando, .enPausa].contains($0) }) { return .init(pose: .trabaja, aviso: 0) }
    if let u = trabajos.max(by: { ($0.lastActivity ?? 0) < ($1.lastActivity ?? 0) }), indicador(u, ultimo: ultimos[u.id]) == .fallo { return .init(pose: .falla, aviso: 0) }
    return .init(pose: ind.contains(.porRevisar) ? .listo : .reposo, aviso: 0)
}
public func puntoBot(_ trabajos: [Sesion], _ ultimos: [String: Item]) -> Punto? {
    switch estadoBot(trabajos, ultimos).pose {
    case .necesita: .pregunta
    case .trabaja: trabajos.contains { $0.estado == .trabajando || $0.estado == .arrancando } ? .trabaja : .cola
    case .falla: .falla
    case .listo: .listo
    case .reposo: nil
    }
}
/// Fijados arriba, luego los que no tienen grupo y después cada grupo por nombre.
public struct SeccionesBots: Sendable {
    public struct Seccion: Identifiable, Sendable { public let nombre: String; public let bots: [Bot]; public var id: String { nombre } }
    public let fijadas, sueltas: [Bot]
    public let grupos: [Seccion]
    public init(_ bs: [Bot]) {
        func orden(_ l: [Bot]) -> [Bot] { l.sorted { ($0.sort, $0.nombre) < ($1.sort, $1.nombre) } }
        let resto = bs.filter { !$0.fijada }
        fijadas = orden(bs.filter(\.fijada)); sueltas = orden(resto.filter { ($0.grupo ?? "").isEmpty })
        grupos = Set(resto.compactMap(\.grupo)).filter { !$0.isEmpty }.sorted { $0.compare($1, locale: zonaEspañola) == .orderedAscending }.map { g in Seccion(nombre: g, bots: orden(resto.filter { $0.grupo == g })) }
    }
}
/// Lo que espera tu respuesta en los trabajos de un bot, lo más antiguo primero. Sin tarjeta si espera en su terminal.
public struct Espera: Identifiable, Hashable, Sendable {
    public let sesion: Sesion
    public let pendiente: Pendiente?
    public var id: String { sesion.id + (pendiente?.id ?? "") }
    var at: Double { pendiente?.at ?? sesion.lastActivity ?? sesion.createdAt }
}
public func esperas(de bot: String, chat: String, en sesiones: [Sesion]) -> [Espera] {
    trabajos(de: bot, en: sesiones).filter { $0.id != chat && $0.estado != .cerrada }.flatMap { s -> [Espera] in
        s.pending.isEmpty ? (s.estado == .teNecesita ? [Espera(sesion: s, pendiente: nil)] : []) : s.pending.map { Espera(sesion: s, pendiente: $0) }
    }.sorted { $0.at < $1.at }
}
