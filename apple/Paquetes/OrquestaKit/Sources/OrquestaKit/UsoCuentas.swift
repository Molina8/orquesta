import Foundation

// El uso de cada cuenta, portado de usoPorCuenta (web/src/util.ts).

/// Lo gastado con una clave de API, en dólares: hoy, en 30 días y en total.
public struct Gasto: Decodable, Hashable, Sendable {
    public let hoy, mes, total: Double
    public init(hoy: Double, mes: Double, total: Double) { self.hoy = hoy; self.mes = mes; self.total = total }
}

public struct UsoCuenta: Identifiable, Hashable, Sendable {
    public enum Tipo: Sendable { case ventanas, pagoPorUso, sinDatos }
    public struct Ventana: Identifiable, Hashable, Sendable { public let nombre: String; public let valor, reinicio: Double?; public var id: String { nombre } }
    /// El agente o, si se paga por uso, el proveedor de la clave.
    public let id, agente, nombre: String
    public let tipo: Tipo
    public let ventanas: [Ventana]
    public let gasto: Gasto?
    public fileprivate(set) var sesiones = 0
    public var peor: Double { ventanas.compactMap(\.valor).max() ?? 0 }
    /// En la barra de abajo solo sale lo que se está usando.
    public var enBarra: Bool { tipo == .ventanas || sesiones > 0 || (gasto?.hoy ?? 0) > 0 }
}

/// Claude siempre, Antigravity si hay lectura, lo que usen las sesiones abiertas y, al final, las claves con gasto sin sesión.
public func usoPorCuenta(_ sesiones: [Sesion], _ cuotas: Cuotas?, _ gasto: [String: Gasto], ahora: Double = ahoraMs) -> [UsoCuenta] {
    func ventanas(_ agente: String, _ x: Uso?) -> UsoCuenta {
        let u = normalizarUso(x, ahora: ahora), siempre = agente == "claude"
        var v: [UsoCuenta.Ventana] = []
        if siempre || u?.h5 != nil { v.append(.init(nombre: "Ventana de 5 horas", valor: u?.h5, reinicio: u?.r5)) }
        if siempre || u?.d7 != nil { v.append(.init(nombre: "Semana", valor: u?.d7, reinicio: u?.r7)) }
        return UsoCuenta(id: agente, agente: agente, nombre: nombreAgente(agente), tipo: .ventanas, ventanas: v, gasto: nil)
    }
    func clave(_ p: String, _ agente: String) -> UsoCuenta { UsoCuenta(id: p, agente: agente, nombre: nombreProveedor(p), tipo: .pagoPorUso, ventanas: [], gasto: gasto[p]) }
    var l = [ventanas("claude", cuotas?.claude)]
    let agy = ventanas("antigravity", cuotas?.antigravity)
    if !agy.ventanas.isEmpty { l.append(agy) }
    for s in sesiones where s.estado != .cerrada {
        let p = s.provider.flatMap { $0.isEmpty ? nil : $0 }, id = p ?? s.agent
        if !l.contains(where: { $0.id == id }) {
            l.append(p.map { clave($0, s.agent) } ?? UsoCuenta(id: id, agente: s.agent, nombre: nombreAgente(s.agent), tipo: .sinDatos, ventanas: [], gasto: nil))
        }
        l[l.firstIndex { $0.id == id }!].sesiones += 1
    }
    return l + gasto.keys.sorted().filter { p in !l.contains { $0.id == p } }.map { clave($0, "opencode") }
}

/// Cuenta atrás corta: «35m», «2h 48m», «4d 6h».
public func cuentaAtras(_ ts: Double, ahora: Double = ahoraMs) -> String {
    let m = max(0, Int(((ts - ahora) / 60e3).rounded(.down))), d = m / 1440, h = m % 1440 / 60, r = m % 60
    if d > 0 { return h > 0 ? "\(d)d \(h)h" : "\(d)d" }
    if h > 0 { return r > 0 ? "\(h)h \(r)m" : "\(h)h" }
    return "\(r)m"
}
public func dolares(_ n: Double) -> String { "$" + String(format: n < 10 ? "%.2f" : n < 100 ? "%.1f" : "%.0f", n) }
public func tamaño(_ n: Double) -> String {
    n < 1024 ? "\(Int(n)) B" : n < 1_048_576 ? "\(Int((n / 1024).rounded())) KB" : n < 1_073_741_824 ? "\(Int((n / 1_048_576).rounded())) MB" : String(format: "%.1f GB", n / 1_073_741_824)
}
