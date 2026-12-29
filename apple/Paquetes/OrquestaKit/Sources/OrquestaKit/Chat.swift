import Foundation

// Agrupación del chat, portada de web/src/util.ts: los pasos seguidos se juntan en una fila con el qué y el porqué.

private let internas: Set<String> = ["TaskCreate", "TaskUpdate", "TaskList", "TaskGet", "TodoWrite", "ToolSearch", "AskUserQuestion", "EnterPlanMode", "ExitPlanMode", "TaskOutput", "TaskStop"]

enum Categoria: CaseIterable {
    case edita, crea, ejecuta, lee, busca, web, habilidad, mcp, otra // en el orden en que se cuentan
    init(_ n: String) {
        switch n {
        case "Bash", "BashOutput", "KillShell", "Monitor": self = .ejecuta
        case "Read", "NotebookRead": self = .lee
        case "Edit", "MultiEdit", "NotebookEdit": self = .edita
        case "Write": self = .crea
        case "Grep", "Glob", "LS": self = .busca
        case "WebFetch", "WebSearch": self = .web
        case "Skill": self = .habilidad
        default: self = n.hasPrefix("mcp__") ? .mcp : .otra
        }
    }
    func frase(_ n: Int) -> String {
        func c(_ uno: String, _ varios: String) -> String { "\(n) \(n == 1 ? uno : varios)" }
        return switch self {
        case .ejecuta: "ejecutó " + c("comando", "comandos")
        case .lee: "leyó " + c("archivo", "archivos")
        case .edita: "editó " + c("archivo", "archivos")
        case .crea: "creó " + c("archivo", "archivos")
        case .busca: "buscó " + (n == 1 ? "una vez" : "\(n) veces")
        case .web: "consultó " + c("página", "páginas")
        case .habilidad: "usó " + c("habilidad", "habilidades")
        case .mcp: "usó " + c("herramienta", "herramientas")
        case .otra: "hizo " + c("paso", "pasos")
        }
    }
    /// Nombre del icono en OrquestaUI.
    var icono: String { switch self { case .ejecuta: "terminal"; case .lee: "file"; case .edita, .crea: "pencil"; case .busca: "search"; case .web: "globe"; case .habilidad, .mcp: "zap"; case .otra: "list" } }
}

public func archivo(de it: Item) -> String? { it.input["file_path"].cadena ?? it.input["notebook_path"].cadena }

/// Qué hace un paso, en llano. `nombre` traduce el id de una sesión a su nombre.
public func textoPaso(_ it: Item, nombre: (String) -> String? = { _ in nil }) -> String {
    let i = it.input
    func t(_ k: String) -> String { i[k].cadena ?? "" }
    func hija() -> String { let id = t("id"); return id.isEmpty ? "una hija" : "«\(nombre(id) ?? String(id.prefix(8)))»" }
    switch it.name ?? "" {
    case "Bash": return i["description"].si ? t("description") : i["command"].si ? t("command") : "Comando"
    case "BashOutput": return "Leer la salida de un comando en segundo plano"
    case "KillShell": return "Parar un comando en segundo plano"
    case "Read": return "Leer " + nombreArchivo(t("file_path"))
    case "Edit", "MultiEdit": return "Editar " + nombreArchivo(t("file_path"))
    case "NotebookEdit": return "Editar " + nombreArchivo(t("notebook_path"))
    case "Write": return "Crear " + nombreArchivo(t("file_path"))
    case "Grep": return "Buscar «\(t("pattern"))»" + (i["path"].si ? " en " + nombreArchivo(t("path")) : "")
    case "Glob": return "Buscar archivos " + t("pattern")
    case "WebFetch": return "Leer " + (URL(string: t("url"))?.host() ?? "una página")
    case "WebSearch": return "Buscar en la web «\(t("query"))»"
    case "Skill": return "Habilidad " + (i["skill"].cadena ?? t("name"))
    case "mcp__orquesta__listar_sesiones": return "Mirar cómo van las sesiones hijas"
    case "mcp__orquesta__estado": return "Ver cómo va " + hija()
    case "mcp__orquesta__enviar": return "Escribir a \(hija()): «\(t("mensaje").prefix(60))»"
    case "mcp__orquesta__resultado": return "Leer el resultado de " + hija()
    case "mcp__orquesta__parar": return (i["cerrar"].si ? "Cerrar " : "Parar ") + hija()
    case "mcp__orquesta__avisar": return "Avisarte al móvil: «\(t("mensaje").prefix(80))»"
    case let n where n.hasPrefix("mcp__"): let (servidor, herramienta) = partesMCP(n); return "\(herramienta) · \(servidor)"
    case let n: return n.isEmpty ? "Paso" : n
    }
}
func partesMCP(_ n: String) -> (servidor: String, herramienta: String) {
    let p = n.components(separatedBy: "__")
    return (p.count > 1 ? p[1] : "", p.dropFirst(2).joined(separator: " ").replacingOccurrences(of: "_", with: " "))
}

public struct Grupo: Hashable, Sendable {
    public let pasos: [Item]
    public let resumen, icono: String
    public let mas, menos, fallos: Int
    public let enMarcha: Bool
    public var ultimo: Item { pasos[pasos.count - 1] }
    public var detalle: String { textoPaso(ultimo) }
    init(_ pasos: [Item]) {
        self.pasos = pasos
        var cuenta: [Categoria: Int] = [:], vistos: Set<String> = []
        for p in pasos {
            let c = Categoria(p.name ?? "")
            // Un archivo editado tres veces cuenta como uno.
            if [.lee, .edita, .crea].contains(c), let f = archivo(de: p), !vistos.insert("\(c) \(f)").inserted { continue }
            cuenta[c, default: 0] += 1
        }
        let orden = Categoria.allCases.filter { cuenta[$0] != nil }
        resumen = mayuscula(orden.map { $0.frase(cuenta[$0]!) }.joined(separator: ", "))
        icono = (orden.first ?? .otra).icono
        mas = pasos.reduce(0) { $0 + $1.add }; menos = pasos.reduce(0) { $0 + $1.del }
        fallos = pasos.count { $0.done && $0.error }; enMarcha = pasos.contains { !$0.done }
    }
}
public struct Cierre: Hashable, Sendable { public let turno: Int; public let ms: Double; public let modelo: String?; public let at: Double }

public enum Bloque: Identifiable, Hashable, Sendable {
    case usuario(Item), texto(Item), grupo(Grupo), agente(Item), evento(Item), plan(Item), hija(Item), aviso(Item), cierre(Cierre)
    public var clase: String {
        switch self { case .usuario: "usuario"; case .texto: "texto"; case .grupo: "grupo"; case .agente: "agente"; case .evento: "evento"; case .plan: "plan"; case .hija: "hija"; case .aviso: "aviso"; case .cierre: "cierre" }
    }
    public var id: String {
        switch self {
        case .usuario(let i), .texto(let i), .agente(let i), .evento(let i), .plan(let i), .hija(let i), .aviso(let i): clase + i.id
        case .grupo(let g): "grupo" + g.pasos[0].id
        case .cierre(let c): "cierre\(c.turno)"
        }
    }
}
public struct Turno: Hashable, Sendable { public enum Estado: Sendable { case bien, mal, teNecesita }; public let id: String; public var estado: Estado }

public func agruparChat(_ items: [Item], _ s: Sesion?) -> (bloques: [Bloque], turnos: [Turno]) {
    let items = conMudanzas(items, s)
    var bloques: [Bloque] = [], turnos: [Turno] = [], racha: [Item] = []
    var inicio = 0.0, ultimo = 0.0, modelo: String?, hizoAlgo = false, turno = 0
    func soltar() { if !racha.isEmpty { bloques.append(.grupo(Grupo(racha))); racha = [] } }
    func acabarTurno() {
        soltar()
        if inicio > 0, hizoAlgo, ultimo > inicio { bloques.append(.cierre(Cierre(turno: turno, ms: ultimo - inicio, modelo: modelo, at: ultimo))) }
        hizoAlgo = false
    }
    func marcar(_ e: Turno.Estado) { if !turnos.isEmpty { turnos[turnos.count - 1].estado = e } }
    for it in items {
        if it.kind == .usuario {
            acabarTurno()
            turno += 1; inicio = it.ts
            bloques.append(it.text.hasPrefix("[Orquesta]") ? .aviso(it) : .usuario(it))
            turnos.append(Turno(id: it.id, estado: .bien))
            continue
        }
        if it.event == "mudanza" { acabarTurno(); bloques.append(.evento(it)); continue } // no cuenta como trabajo
        ultimo = max(ultimo, it.ts)
        switch it.kind {
        case .paso:
            switch it.name ?? "" {
            case "Agent", "Task": soltar(); bloques.append(.agente(it)); hizoAlgo = true
            case "ExitPlanMode": soltar(); bloques.append(.plan(it))
            case "mcp__orquesta__crear_sesion": soltar(); bloques.append(.hija(it)); hizoAlgo = true
            case let n where internas.contains(n): break
            default: racha.append(it); hizoAlgo = true; if it.error { marcar(.mal) }
            }
        case .texto: soltar(); bloques.append(.texto(it)); modelo = it.model ?? modelo; hizoAlgo = true
        default: soltar(); bloques.append(.evento(it)); if it.event == "error" { marcar(.mal) }
        }
    }
    if let e = s?.estado, [.trabajando, .teNecesita, .arrancando].contains(e) { soltar() } else { acabarTurno() }
    if s?.estado == .teNecesita { marcar(.teNecesita) }
    return (bloques, turnos)
}

/// La lista de tareas que lleva el agente.
public struct Tarea: Identifiable, Hashable, Sendable {
    public let id: String
    public var titulo: String, haciendo: String?, estado: String
    public var hecha: Bool { estado == "completed" }
    public var ahora: Bool { estado == "in_progress" }
}
public func tareas(de items: [Item]) -> [Tarea] {
    var l: [Tarea] = []
    for it in items where it.kind == .paso {
        let i = it.input
        switch it.name {
        case "TodoWrite" where !i["todos"].elementos.isEmpty:
            l = i["todos"].elementos.enumerated().map { Tarea(id: String($0 + 1), titulo: $1["content"].cadena ?? "", haciendo: $1["activeForm"].cadena, estado: $1["status"].cadena ?? "pending") }
        case "TaskCreate":
            let n = it.output?.firstMatch(of: #/#(\d+)/#).map { String($0.1) }
            l.append(Tarea(id: n ?? String(l.count + 1), titulo: i["subject"].cadena ?? i["description"].cadena ?? "Tarea", haciendo: i["activeForm"].cadena, estado: "pending"))
        case "TaskUpdate":
            guard let id = i["taskId"].id, let n = l.firstIndex(where: { $0.id == id }) else { continue }
            if i["status"].cadena == "deleted" { l.remove(at: n); continue }
            if let e = i["status"].cadena { l[n].estado = e }
            if let t = i["subject"].cadena { l[n].titulo = t }
            if let a = i["activeForm"].cadena { l[n].haciendo = a }
        default: break
        }
    }
    return l
}

/// El párrafo final «**Resumen:** …» se enseña destacado.
public func separarResumen(_ t: String) -> (antes: String, resumen: String?) {
    guard let m = t.firstMatch(of: #/(?:^|\n)\s*(?:\*\*Resumen:?\*\*:?|Resumen:)\s*/#) else { return (t, nil) }
    func limpio(_ s: Substring) -> String { s.trimmingCharacters(in: .whitespacesAndNewlines) }
    return (limpio(t[..<m.range.lowerBound]), limpio(t[m.range.upperBound...]))
}

/// Qué se ejecutó y qué salió, para el detalle de un paso.
public func detallePaso(_ it: Item) -> (cabecera: String?, cuerpo: String) {
    let i = it.input
    let cab: String? = switch it.name ?? "" {
    case "Bash": "$ " + (i["command"].cadena ?? "")
    case "Grep": "grep " + (i["pattern"].cadena ?? "") + (i["path"].cadena.map { " " + $0 } ?? "")
    case "WebFetch": i["url"].cadena
    default: archivo(de: it).map(rutaCorta)
    }
    let cuerpo: String = switch it.name ?? "" {
    case "Edit": diferencias(i)
    case "MultiEdit": i["edits"].elementos.map(diferencias).joined(separator: "\n···\n")
    case "Write": (i["content"].cadena ?? "").components(separatedBy: "\n").prefix(60).map { "+ " + $0 }.joined(separator: "\n")
    case "Read": ""
    default: it.output ?? ""
    }
    return (cab, String(cuerpo.prefix(5000)))
}
func diferencias(_ e: JSON) -> String {
    let a = (e["old_string"].cadena ?? "").components(separatedBy: "\n").map { "− " + $0 }
    return (a + (e["new_string"].cadena ?? "").components(separatedBy: "\n").map { "+ " + $0 }).joined(separator: "\n")
}

// ---------- mensajes enviados que aún no han salido en el chat ----------
public enum ComoEnviar: String, CaseIterable, Sendable { case ahora, cola, parar }
public struct Enviado: Identifiable, Hashable, Sendable {
    public let clave, sesion, texto: String
    public let at: Double
    public let enCola: Bool
    public let como: ComoEnviar
    /// Cuántos mensajes tuyos tenía el chat al enviar; nil si aún no se había cargado.
    public let base: Int?
    public var imagenes: [String] = []
    public var id: String { clave }
}
/// Cada mensaje tuyo nuevo que aparece en el chat retira al provisional más antiguo. No se compara el texto: el agente lo puede guardar distinto.
func asentar(_ bandeja: [Enviado], _ sesion: String, _ items: [Item], _ usados: inout Set<String>) -> [Enviado] {
    let mios = items.filter { $0.kind == .usuario }
    var quitar: Set<String> = []
    for o in bandeja where o.sesion == sesion {
        let nuevos = o.base.map { Array(mios.dropFirst($0)) } ?? mios.filter { $0.ts >= o.at - 5000 }
        guard let m = nuevos.first(where: { !usados.contains($0.id) }) else { break }
        usados.insert(m.id); quitar.insert(o.clave)
    }
    return bandeja.filter { !quitar.contains($0.clave) }
}
