import Foundation

public let zonaEspañola = Locale(identifier: "es_ES")
public var ahoraMs: Double { Date().timeIntervalSince1970 * 1000 }
func mayuscula(_ s: some StringProtocol) -> String { s.prefix(1).uppercased() + s.dropFirst() }
public func minuscula(_ s: String) -> String { s.prefix(1).lowercased() + s.dropFirst() }
/// El último trozo de una ruta.
public func nombreArchivo(_ p: String?) -> String { p?.split(separator: "/").last.map(String.init) ?? p ?? "" }
/// La carpeta sin la parte de tu usuario.
public func rutaCorta(_ p: String) -> String { p.replacing(#/^\/(home|Users)\/[^\/]+/#, with: "~") }

/// "claude-opus-5-5" → "Opus 5.5", sin listas fijas de modelos.
public func nombreModelo(_ id: String?) -> String {
    guard let id, !id.isEmpty else { return "" }
    if let g = id.wholeMatch(of: #/(?i)gpt-([\d.]+)((?:-[a-z]+)*)/#) { return (["GPT-" + g.1] + g.2.split(separator: "-").map { mayuscula($0) }).joined(separator: " ") }
    guard let m = id.firstMatch(of: #/(?i)(?:claude-)?([a-z]+)-(\d+)(?:-(\d{1,2}))?(?!\d)/#) else { return id }
    return mayuscula(m.1) + " " + m.2 + (m.3.map { "." + $0 } ?? "")
}

private func fecha(_ ms: Double, _ formato: String) -> String {
    let f = DateFormatter(); f.locale = zonaEspañola; f.dateFormat = formato
    return f.string(from: Date(timeIntervalSince1970: ms / 1000))
}
public func horaCorta(_ ms: Double) -> String { fecha(ms, "HH:mm") }
/// «ahora», «5 min», «3 h», «ayer», «lun», «4 mar».
public func hace(_ ms: Double?, ahora: Double = ahoraMs) -> String {
    guard let ms, ms > 0 else { return "" }
    let s = ((ahora - ms) / 1000).rounded()
    if s < 45 { return "ahora" }
    if s < 3600 { return "\(Int((s / 60).rounded())) min" }
    if s < 86400 { return "\(Int((s / 3600).rounded())) h" }
    let cal = Calendar.current, d = Date(timeIntervalSince1970: ms / 1000), hoy = Date(timeIntervalSince1970: ahora / 1000)
    if let ayer = cal.date(byAdding: .day, value: -1, to: hoy), cal.isDate(d, inSameDayAs: ayer) { return "ayer" }
    return fecha(ms, s < 6 * 86400 ? "EEE" : "d MMM")
}
/// Cuánto lleva en marcha: «40 s», «12 min», «1 h 5 min».
public func lleva(_ ms: Double) -> String {
    let s = max(1, Int(ms / 1000)), m = s / 60
    return s < 60 ? "\(s) s" : m < 60 ? "\(m) min" : "\(m / 60) h" + (m % 60 > 0 ? " \(m % 60) min" : "")
}
public func duracion(_ ms: Double) -> String {
    let s = max(1, Int((ms / 1000).rounded()))
    if s < 60 { return "\(s) s" }
    let m = s / 60, r = s % 60
    if m < 60 { return r > 0 ? "\(m) min \(r) s" : "\(m) min" }
    return "\(m / 60) h \(m % 60) min"
}
public func tokens(_ n: Double?) -> String { n.map { $0 >= 1000 ? "\(Int(($0 / 1000).rounded()))k tokens" : "\(Int($0)) tokens" } ?? "" }

/// Una lectura de cuota: si una ventana ya se reinició, vale 0 hasta la próxima.
public func normalizarUso(_ x: Uso?, ahora: Double = ahoraMs) -> Uso? {
    guard let x, let at = x.at, at > 0 else { return nil }
    func ventana(_ v: Double?, _ reinicio: Double?, _ dura: Double) -> (Double?, Double?) {
        guard let v else { return (nil, nil) }
        if let reinicio { return reinicio <= ahora ? (0, nil) : (v, reinicio) }
        return (ahora - at < dura ? v : nil, nil)
    }
    let a = ventana(x.h5, x.r5, 5 * 3600e3), b = ventana(x.d7, x.r7, 7 * 864e5)
    return Uso(h5: a.0, d7: b.0, r5: a.1, r7: b.1, at: at)
}
/// «35 min», «2 h 10 min», «3 días».
public func faltan(_ ts: Double, ahora: Double = ahoraMs) -> String {
    let m = max(1, Int(((ts - ahora) / 60e3).rounded()))
    if m < 60 { return "\(m) min" }
    let h = m / 60
    if h < 24 { return m % 60 > 0 ? "\(h) h \(m % 60) min" : "\(h) h" }
    let d = Int((Double(h) / 24).rounded())
    return d == 1 ? "1 día" : "\(d) días"
}

public enum Destino: Equatable, Sendable { case vista(Int), fuera(URL) }
/// Adónde va un enlace del chat: una web local del servidor, a la vista previa; el resto, al navegador. Lo que no es una web no se abre.
public func destinoEnlace(_ s: String) -> Destino? {
    guard let u = URL(string: s), let esquema = u.scheme?.lowercased() else { return nil }
    if esquema == "mailto" { return .fuera(u) }
    guard esquema == "http" || esquema == "https", let host = u.host(), !host.isEmpty else { return nil }
    if ["localhost", "127.0.0.1", "0.0.0.0", "::1", "[::1]"].contains(host), let p = u.port { return .vista(p) }
    return .fuera(u)
}
