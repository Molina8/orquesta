import Foundation

// Modelo, razonamiento y orden de la lista, portados de web/src/util.ts, Composer.tsx y Sidebar.tsx.

public struct Esfuerzo: Identifiable, Hashable, Sendable { public let id, label, pista: String }
public let esfuerzos = [
    Esfuerzo(id: "low", label: "Bajo", pista: "Responde rápido, piensa poco"),
    Esfuerzo(id: "medium", label: "Medio", pista: "Equilibrado; gasta menos uso"),
    Esfuerzo(id: "high", label: "Alto", pista: "Piensa más en tareas difíciles"),
    Esfuerzo(id: "xhigh", label: "Muy alto", pista: "Para problemas complicados"),
    Esfuerzo(id: "max", label: "Máximo", pista: "Todo el razonamiento posible; gasta mucho uso"),
]

/// La familia («opus») a partir de un id o de un nombre visible («claude-opus-5-5», «Opus 5.5»).
public func familia(_ m: String?) -> String? {
    (m ?? "").lowercased().firstMatch(of: #/(opus|sonnet|haiku|[a-z]+)(?=[\s\-]\d|$)/#).map { String($0.1) }
}
public struct ModeloActual: Equatable, Sendable {
    public let alias, nombre: String
    public let esfuerzo: String?
}
/// Lo elegido para la sesión o, si no, lo que dice Claude Code y los ajustes por defecto.
public func modeloActual(elegido: String?, visto: String?, esfuerzo: String?, _ l: [ModeloClaude]) -> ModeloActual {
    let alias = familia(elegido?.isEmpty == false ? elegido : visto) ?? "opus", info = l.first { $0.alias == alias }
    let nombre = visto.flatMap { familia($0) == alias ? $0 : nil } ?? info?.label ?? alias
    return ModeloActual(alias: alias, nombre: nombre, esfuerzo: esfuerzo?.isEmpty == false ? esfuerzo : info?.defaultEffort)
}

public enum Orden: String, CaseIterable, Sendable {
    case manual, reciente, prioridad
    public var titulo: String { switch self { case .manual: "Manual"; case .reciente: "Reciente"; case .prioridad: "Prioridad" } }
    public var pista: String { switch self { case .manual: "En el orden en que los creaste"; case .reciente: "Lo último que se movió, arriba"; case .prioridad: "Arriba lo que te necesita, falló o terminó sin ver" } }
}
extension Indicador {
    /// Prioridad: lo que te necesita, lo que falló, lo terminado sin ver, lo que trabaja, la cola y el resto.
    public var rango: Int { switch self { case .teNecesita: 0; case .fallo: 1; case .porRevisar: 2; case .trabajando, .arrancando: 3; case .enPausa: 4; case .reposo, .cerrada: 5 } }
}
/// Las fijadas van siempre arriba.
public func ordenar(_ l: [Sesion], _ o: Orden, rango: (Sesion) -> Int) -> [Sesion] {
    porClave(l) { s in
        let reciente = -(s.lastActivity ?? 0), fijada = s.pinned ? 0.0 : 1
        return switch o { case .manual: [fijada, s.sort]; case .reciente: [fijada, reciente]; case .prioridad: [fijada, Double(rango(s)), reciente] }
    }
}
public func ordenar(_ ps: [Proyecto], _ l: [Sesion], _ o: Orden, rango: (Sesion) -> Int) -> [Proyecto] {
    let visibles = proyectosVisibles(ps, l)
    if o == .manual { return visibles }
    return porClave(visibles) { p in
        let suyas = l.filter { $0.projectId == p.id }
        return [o == .prioridad ? Double(suyas.map(rango).min() ?? 5) : -(suyas.compactMap(\.lastActivity).max() ?? 0), p.sort]
    }
}
/// Ordena por una lista de números; a igualdad, respeta cómo venían.
private func porClave<T>(_ l: [T], _ clave: (T) -> [Double]) -> [T] {
    l.enumerated().map { ($1, clave($1) + [Double($0)]) }.sorted { $0.1.lexicographicallyPrecedes($1.1) }.map(\.0)
}
