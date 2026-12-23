import Foundation

/// Un trazo SVG reducido a lo que sabe pintar cualquier interfaz. Con esto los muñecos y los logotipos salen de los mismos dibujos que en la web.
public enum OrdenTrazo: Equatable, Sendable {
    case mover(Double, Double), linea(Double, Double), curva(Double, Double, Double, Double, Double, Double), cerrar
}

public func leerTrazo(_ d: String) -> [OrdenTrazo] {
    var l = Lector(d), r: [OrdenTrazo] = []
    var x = 0.0, y = 0.0, ix = 0.0, iy = 0.0, control: (Double, Double)?, orden: Character = " "
    while let c = l.letra() ?? (l.quedaNumero && orden != " " && orden.lowercased() != "z" ? (orden == "M" ? "L" : orden == "m" ? "l" : orden) : nil) {
        orden = c
        let rel = c.isLowercase, ox = rel ? x : 0, oy = rel ? y : 0
        var nuevo: (Double, Double)?
        func n() -> Double? { l.numero() }
        switch c.lowercased() {
        case "m": guard let a = n(), let b = n() else { return r }; x = ox + a; y = oy + b; ix = x; iy = y; r.append(.mover(x, y))
        case "l": guard let a = n(), let b = n() else { return r }; x = ox + a; y = oy + b; r.append(.linea(x, y))
        case "h": guard let a = n() else { return r }; x = ox + a; r.append(.linea(x, y))
        case "v": guard let b = n() else { return r }; y = oy + b; r.append(.linea(x, y))
        case "c", "s":
            var c1 = control.map { (2 * x - $0.0, 2 * y - $0.1) } ?? (x, y)
            if c.lowercased() == "c" { guard let a = n(), let b = n() else { return r }; c1 = (ox + a, oy + b) }
            guard let a = n(), let b = n(), let p = n(), let q = n() else { return r }
            nuevo = (ox + a, oy + b); x = ox + p; y = oy + q
            r.append(.curva(c1.0, c1.1, nuevo!.0, nuevo!.1, x, y))
        case "q":
            guard let a = n(), let b = n(), let p = n(), let q = n() else { return r }
            let cx = ox + a, cy = oy + b, fx = ox + p, fy = oy + q
            r.append(.curva(x + 2 / 3 * (cx - x), y + 2 / 3 * (cy - y), fx + 2 / 3 * (cx - fx), fy + 2 / 3 * (cy - fy), fx, fy)); x = fx; y = fy
        case "a":
            guard let rx = n(), let ry = n(), let giro = n(), let grande = l.marca(), let sentido = l.marca(), let p = n(), let q = n() else { return r }
            let fx = ox + p, fy = oy + q
            r += arco(x, y, rx, ry, giro, grande, sentido, fx, fy); x = fx; y = fy
        case "z": x = ix; y = iy; r.append(.cerrar)
        default: return r // orden que no usan nuestros dibujos
        }
        control = nuevo
    }
    return r
}

private struct Lector {
    private let s: [Character]
    private var i = 0
    init(_ t: String) { s = Array(t) }
    private mutating func saltar() { while i < s.count, s[i].isWhitespace || s[i] == "," { i += 1 } }
    mutating func letra() -> Character? { saltar(); guard i < s.count, s[i].isLetter else { return nil }; i += 1; return s[i - 1] }
    var quedaNumero: Bool { i < s.count && (s[i].isNumber || "+-.".contains(s[i])) }
    mutating func marca() -> Bool? { saltar(); guard i < s.count, s[i] == "0" || s[i] == "1" else { return nil }; i += 1; return s[i - 1] == "1" }
    mutating func numero() -> Double? {
        saltar()
        let ini = i; var punto = false, exponente = false
        while i < s.count {
            let c = s[i]
            if c == "+" || c == "-" { if i != ini, s[i - 1] != "e" { break } }
            else if c == "." { if punto || exponente { break }; punto = true }
            else if c == "e" { if exponente || i == ini { break }; exponente = true }
            else if !c.isNumber { break }
            i += 1
        }
        return Double(String(s[ini..<i]))
    }
}

/// Un arco SVG como curvas de Bézier (una por cada cuarto de vuelta).
private func arco(_ x1: Double, _ y1: Double, _ rxe: Double, _ rye: Double, _ grados: Double, _ grande: Bool, _ sentido: Bool, _ x2: Double, _ y2: Double) -> [OrdenTrazo] {
    var rx = abs(rxe), ry = abs(rye)
    if rx == 0 || ry == 0 { return [.linea(x2, y2)] }
    if x1 == x2, y1 == y2 { return [] }
    let f = grados * .pi / 180, cf = cos(f), sf = sin(f)
    let dx = (x1 - x2) / 2, dy = (y1 - y2) / 2, xp = cf * dx + sf * dy, yp = cf * dy - sf * dx
    let l = xp * xp / (rx * rx) + yp * yp / (ry * ry)
    if l > 1 { rx *= l.squareRoot(); ry *= l.squareRoot() }
    let den = rx * rx * yp * yp + ry * ry * xp * xp
    let k = max(0, (rx * rx * ry * ry - den) / den).squareRoot() * (grande == sentido ? -1 : 1)
    let cxp = k * rx * yp / ry, cyp = -k * ry * xp / rx
    let cx = cf * cxp - sf * cyp + (x1 + x2) / 2, cy = sf * cxp + cf * cyp + (y1 + y2) / 2
    let a0 = atan2((yp - cyp) / ry, (xp - cxp) / rx)
    var da = atan2((-yp - cyp) / ry, (-xp - cxp) / rx) - a0
    if sentido, da < 0 { da += 2 * .pi } else if !sentido, da > 0 { da -= 2 * .pi }
    let n = max(1, Int((abs(da) / (.pi / 2) - 1e-9).rounded(.up))), paso = da / Double(n), t = 4 / 3 * tan(paso / 4)
    func p(_ u: Double, _ v: Double) -> (Double, Double) { (cx + cf * rx * u - sf * ry * v, cy + sf * rx * u + cf * ry * v) }
    return (0..<n).map { i in
        let a = a0 + Double(i) * paso, b = a + paso
        let c1 = p(cos(a) - t * sin(a), sin(a) + t * cos(a)), c2 = p(cos(b) + t * sin(b), sin(b) - t * cos(b)), fin = i == n - 1 ? (x2, y2) : p(cos(b), sin(b))
        return .curva(c1.0, c1.1, c2.0, c2.1, fin.0, fin.1)
    }
}
