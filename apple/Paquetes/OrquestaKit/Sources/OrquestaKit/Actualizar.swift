import Foundation

/// ¿Es `a` una versión posterior a `b`? «1.10.0» va detrás de «1.9.2».
public func esPosterior(_ a: String, a b: String) -> Bool {
    func trozos(_ v: String) -> [Int] { v.split(separator: ".").prefix(3).map { Int($0) ?? 0 } }
    return trozos(b).lexicographicallyPrecedes(trozos(a))
}

/// Lo que se abre en la Terminal para actualizar la app del Mac: lanza el guion que lleva dentro (scripts/actualizar-mac.sh).
public func ordenActualizar(guion: String, codigo: String, app: String) -> String {
    func q(_ s: String) -> String { "'" + s.replacingOccurrences(of: "'", with: #"'\''"#) + "'" }
    return "#!/bin/bash\nclear\nORQ_CODIGO=\(q(codigo)) ORQ_APP=\(q(app)) exec /bin/bash \(q(guion))\n"
}
