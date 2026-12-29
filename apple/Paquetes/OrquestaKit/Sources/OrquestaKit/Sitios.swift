import Foundation

// Las sesiones trabajan en dos sitios, el servidor y este Mac, y la app las enseña en una sola lista.

/// Una sesión que ha cambiado de sitio: de dónde a dónde y cuándo.
public struct Mudanza: Decodable, Hashable, Sendable {
    public let de, a: String
    public let at: Double
    public init(de: String, a: String, at: Double) { self.de = de; self.a = a; self.at = at }
}

/// Lo de los dos sitios junto. Un proyecto que está en los dos sale una vez.
public struct ListaUnida: Sendable {
    public let proyectos: [Proyecto]
    /// Las sesiones, con el proyecto de la lista unida.
    public let sesiones: [Sesion]
    /// Cómo se llama en el Mac cada proyecto de la lista que también está allí.
    public let enMac: [String: String]
    public init(servidor: (proyectos: [Proyecto], sesiones: [Sesion]), mac: (proyectos: [Proyecto], sesiones: [Sesion])?) {
        guard let mac else { proyectos = servidor.proyectos; sesiones = servidor.sesiones; enMac = [:]; return }
        var lista = servidor.proyectos, deLista: [String: String] = [:]
        for p in mac.proyectos {
            // El mismo: por su identificador o por estar en la misma ruta desde la carpeta personal.
            if let ya = servidor.proyectos.first(where: { $0.id == p.id }) ?? servidor.proyectos.first(where: { !p.path.isEmpty && rutaCorta($0.path) == rutaCorta(p.path) }) { deLista[p.id] = ya.id } else { lista.append(p); deLista[p.id] = p.id }
        }
        let enElMac = Set(mac.sesiones.map(\.id))
        proyectos = lista
        sesiones = servidor.sesiones.filter { !enElMac.contains($0.id) } + mac.sesiones.map { s in
            guard let p = s.projectId, let suyo = deLista[p], suyo != p else { return s }
            var n = s; n.projectId = suyo; return n
        }
        enMac = Dictionary(deLista.map { ($1, $0) }) { a, _ in a }
    }
}

/// Las de los proyectos, sin los trabajos de los bots; las fijadas, arriba.
public func ordenadas(_ l: [Sesion]) -> [Sesion] { l.filter { $0.batutaId == nil }.sorted { $0.pinned == $1.pinned ? $0.sort < $1.sort : $0.pinned } }

/// Los mensajes con una línea en cada cambio de sitio, donde pasó. Lo anterior a lo cargado no se enseña.
func conMudanzas(_ items: [Item], _ s: Sesion?) -> [Item] {
    guard let m = s?.mudanzas, !m.isEmpty else { return items }
    var l = items
    for (n, x) in m.enumerated() {
        if let p = items.first, p.ts > x.at { continue }
        l.insert(Item(mudanza: x, id: "mudanza\(n)"), at: l.firstIndex { $0.ts > x.at } ?? l.count)
    }
    return l
}

/// Por qué una sesión tiene que seguir donde está; si se puede mover, nada. Es lo mismo que comprueba el motor.
public func porQueNoSeMueve(_ s: Sesion, entre todas: [Sesion]) -> String? {
    if s.batutaId != nil { return "Los bots se quedan en el servidor" }
    if s.agent != "claude" || !(s.provider ?? "").isEmpty { return "De momento, solo las de Claude Code con tu suscripción" }
    if let m = s.parentId, todas.contains(where: { $0.id == m }) { return "La dirige otra sesión" }
    if todas.contains(where: { $0.parentId == s.id }) { return "Dirige a otras sesiones" }
    return nil
}
