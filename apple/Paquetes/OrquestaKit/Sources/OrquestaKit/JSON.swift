import Foundation

/// Un valor JSON sin forma fija: lo que reciben las herramientas de los agentes y lo que manda la app.
public enum JSON: Codable, Hashable, Sendable {
    case nulo, bool(Bool), numero(Double), texto(String), lista([JSON]), objeto([String: JSON])

    public init(from d: Decoder) throws {
        let c = try d.singleValueContainer()
        if c.decodeNil() { self = .nulo }
        else if let v = try? c.decode(Bool.self) { self = .bool(v) }
        else if let v = try? c.decode(Double.self) { self = .numero(v) }
        else if let v = try? c.decode(String.self) { self = .texto(v) }
        else if let v = try? c.decode([JSON].self) { self = .lista(v) }
        else { self = .objeto(try c.decode([String: JSON].self)) }
    }
    public func encode(to e: Encoder) throws {
        var c = e.singleValueContainer()
        switch self {
        case .nulo: try c.encodeNil()
        case .bool(let v): try c.encode(v)
        case .numero(let v): if v == v.rounded(), abs(v) < 1e15 { try c.encode(Int64(v)) } else { try c.encode(v) }
        case .texto(let v): try c.encode(v)
        case .lista(let v): try c.encode(v)
        case .objeto(let v): try c.encode(v)
        }
    }

    public subscript(_ clave: String) -> JSON { if case .objeto(let o) = self { o[clave] ?? .nulo } else { .nulo } }
    public var cadena: String? { if case .texto(let v) = self { v } else { nil } }
    public var elementos: [JSON] { if case .lista(let v) = self { v } else { [] } }
    /// Verdadero de verdad: ni ausente, ni falso, ni vacío.
    public var si: Bool { switch self { case .bool(let v): v; case .texto(let v): !v.isEmpty; case .numero(let v): v != 0; case .nulo: false; default: true } }
    /// Como texto cuando puede ser número o texto (los identificadores de las tareas).
    public var id: String? { if case .numero(let v) = self { String(Int(v)) } else { cadena } }

    public var bonito: String {
        let e = JSONEncoder(); e.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
        return (try? e.encode(self)).map { String(decoding: $0, as: UTF8.self) } ?? ""
    }
}

/// Una lista en la que un elemento ilegible no se lleva por delante a los demás (p. ej. si el motor es más nuevo que la app).
struct Tolerante<T: Decodable>: Decodable {
    var lista: [T] = []
    private struct Nada: Decodable { init(from d: Decoder) throws {} }
    init(from d: Decoder) throws {
        var c = try d.unkeyedContainer()
        while !c.isAtEnd { if let v = try? c.decode(T.self) { lista.append(v) } else { _ = try c.decode(Nada.self) } }
    }
}
extension KeyedDecodingContainer {
    func lista<T: Decodable>(_ k: Key) throws -> [T] { try decodeIfPresent(Tolerante<T>.self, forKey: k)?.lista ?? [] }
    /// Lo que no es imprescindible: si falta o ha cambiado de forma, se queda sin ello en vez de fallar entero.
    func quizas<T: Decodable>(_ k: Key) -> T? { (try? decodeIfPresent(T.self, forKey: k)) ?? nil }
}
extension JSON: ExpressibleByArrayLiteral, ExpressibleByBooleanLiteral, ExpressibleByIntegerLiteral {
    public init(arrayLiteral l: JSON...) { self = .lista(l) }
    public init(booleanLiteral b: Bool) { self = .bool(b) }
    public init(integerLiteral n: Int) { self = .numero(Double(n)) }
}
extension JSON: ExpressibleByDictionaryLiteral, ExpressibleByStringLiteral {
    public init(dictionaryLiteral e: (String, JSON)...) { self = .objeto(Dictionary(e) { $1 }) }
    public init(stringLiteral s: String) { self = .texto(s) }
}
