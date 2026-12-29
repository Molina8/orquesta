import Foundation
import Observation
#if canImport(Security)
import Security
#endif

/// Dónde se guardan los tokens. En el iPhone, el llavero del sistema; en el Mac, un archivo; en los tests, la memoria.
public protocol Llavero: Sendable {
    func leer(_ cuenta: String) throws -> String?
    func guardar(_ token: String, _ cuenta: String) throws
    func borrar(_ cuenta: String) throws
}
public final class LlaveroEnMemoria: Llavero, @unchecked Sendable {
    private let cerrojo = NSLock()
    private var d: [String: String] = [:]
    public init() {}
    public func leer(_ c: String) throws -> String? { cerrojo.withLock { d[c] } }
    public func guardar(_ t: String, _ c: String) throws { cerrojo.withLock { d[c] = t } }
    public func borrar(_ c: String) throws { _ = cerrojo.withLock { d.removeValue(forKey: c) } }
}
/// Un archivo que solo puede leer tu usuario, como las claves de ~/.ssh. Es lo que usa el Mac: allí la app se compila en cada
/// ordenador, sin cuenta de Apple, y para el llavero cada versión es otra app: al actualizarla se perdía el acceso.
public final class LlaveroArchivo: Llavero, @unchecked Sendable {
    private let cerrojo = NSLock()
    private let archivo: URL
    /// De dónde se traen los que aún no están aquí.
    private let anterior: (any Llavero)?
    public init(archivo: URL, anterior: (any Llavero)? = nil) { self.archivo = archivo; self.anterior = anterior }
    public func leer(_ c: String) throws -> String? {
        if let t = cerrojo.withLock({ todos()[c] }) { return t }
        guard let t = try anterior?.leer(c) else { return nil }
        try guardar(t, c)
        return t
    }
    public func guardar(_ t: String, _ c: String) throws { try cambiar { $0[c] = t } }
    public func borrar(_ c: String) throws { try cambiar { $0[c] = nil }; try? anterior?.borrar(c) }
    private func todos() -> [String: String] { (try? JSONDecoder().decode([String: String].self, from: Data(contentsOf: archivo))) ?? [:] }
    private func cambiar(_ que: (inout [String: String]) -> Void) throws {
        try cerrojo.withLock {
            var d = todos(); que(&d)
            let f = FileManager.default, carpeta = archivo.deletingLastPathComponent()
            try f.createDirectory(at: carpeta, withIntermediateDirectories: true)
            // Nace ya privado y se cambia de una vez por el de antes: nunca queda abierto ni a medias.
            var nuevo = carpeta.appendingPathComponent(".\(archivo.lastPathComponent)-\(UUID().uuidString)")
            guard f.createFile(atPath: nuevo.path, contents: try JSONEncoder().encode(d), attributes: [.posixPermissions: 0o600]) else { throw CocoaError(.fileWriteUnknown) }
            #if canImport(Security)
            var v = URLResourceValues(); v.isExcludedFromBackup = true; try? nuevo.setResourceValues(v) // no viaja en las copias de seguridad
            #endif
            guard rename(nuevo.path, archivo.path) == 0 else { try? f.removeItem(at: nuevo); throw CocoaError(.fileWriteUnknown) }
        }
    }
}
#if canImport(Security)
public struct LlaveroSistema: Llavero {
    public struct Fallo: Error, LocalizedError { let codigo: OSStatus; public var errorDescription: String? { "No se pudo usar el llavero (\(codigo))" } }
    let servicio: String
    public init(servicio: String = "Orquesta") { self.servicio = servicio }
    private func consulta(_ c: String) -> [CFString: Any] { [kSecClass: kSecClassGenericPassword, kSecAttrService: servicio, kSecAttrAccount: c] }
    public func leer(_ c: String) throws -> String? {
        var q = consulta(c), r: CFTypeRef?
        q[kSecReturnData] = true; q[kSecMatchLimit] = kSecMatchLimitOne
        let e = SecItemCopyMatching(q as CFDictionary, &r)
        if e == errSecItemNotFound { return nil }
        guard e == errSecSuccess, let d = r as? Data else { throw Fallo(codigo: e) }
        return String(decoding: d, as: UTF8.self)
    }
    public func guardar(_ t: String, _ c: String) throws {
        try borrar(c)
        var q = consulta(c)
        q[kSecValueData] = Data(t.utf8)
        q[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly // no viaja en las copias de seguridad a otro aparato
        let e = SecItemAdd(q as CFDictionary, nil)
        guard e == errSecSuccess else { throw Fallo(codigo: e) }
    }
    public func borrar(_ c: String) throws {
        let e = SecItemDelete(consulta(c) as CFDictionary)
        guard e == errSecSuccess || e == errSecItemNotFound else { throw Fallo(codigo: e) }
    }
}
#endif

public enum Carpetas {
    /// Los datos de la app en este dispositivo.
    public static var datos: URL { FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Orquesta", isDirectory: true) }
}
private func escribir(_ v: some Encodable, _ f: URL) {
    try? FileManager.default.createDirectory(at: f.deletingLastPathComponent(), withIntermediateDirectories: true)
    try? JSONEncoder().encode(v).write(to: f, options: .atomic)
}

/// Lo que está a medio escribir en cada chat: sobrevive a cambiar de pantalla y a cerrar la app.
@MainActor @Observable public final class Borradores {
    private struct Borrador: Codable {
        var texto: String; var at: Date
        var adjuntos: [Adjunto]? // los archivos de antes no lo tienen
        var vacio: Bool { texto.allSatisfy(\.isWhitespace) && (adjuntos ?? []).isEmpty }
    }
    /// Lo que se está subiendo ahora mismo, en cualquier chat.
    public internal(set) var subiendo: [Subida] = []
    private var todos: [String: Borrador] = [:]
    @ObservationIgnored private let archivo: URL
    @ObservationIgnored private var guardando: Task<Void, Never>?
    public init(archivo: URL, ahora: Date = Date()) {
        self.archivo = archivo
        let l = (try? JSONDecoder().decode([String: Borrador].self, from: Data(contentsOf: archivo))) ?? [:]
        todos = l.filter { ahora.timeIntervalSince($0.value.at) < 30 * 86400 }
    }
    public var claves: Set<String> { Set(todos.keys) }
    public subscript(_ clave: String) -> String {
        get { todos[clave]?.texto ?? "" }
        set { cambiar(clave) { $0.texto = newValue } }
    }
    public func adjuntos(_ clave: String) -> [Adjunto] { todos[clave]?.adjuntos ?? [] }
    public func poner(_ a: Adjunto, en clave: String) { cambiar(clave) { b in b.adjuntos = (b.adjuntos ?? []).filter { $0 != a } + [a] } }
    public func quitar(_ a: Adjunto, de clave: String) { cambiar(clave) { b in b.adjuntos?.removeAll { $0 == a } } }
    public func vaciar(_ clave: String) { cambiar(clave) { $0.texto = ""; $0.adjuntos = nil } }
    private func cambiar(_ clave: String, _ que: (inout Borrador) -> Void) {
        var b = todos[clave] ?? Borrador(texto: "", at: Date())
        que(&b); b.at = Date()
        if b.vacio, todos[clave] == nil { return }
        todos[clave] = b.vacio ? nil : b
        guardando?.cancel()
        guardando = Task { try? await Task.sleep(for: .milliseconds(300)); if !Task.isCancelled { guardar() } }
    }
    public func guardar() { escribir(todos, archivo) }
}

public struct Servidor: Codable, Identifiable, Hashable, Sendable {
    public let id: String
    public var nombre: String
    public let base: URL
    /// El id de este dispositivo en ese servidor (para quitarle el acceso al salir).
    public var dispositivo: String
}
/// Los servidores de este dispositivo. La app habla directamente con cada uno; los tokens se guardan aparte, nunca en este archivo.
@MainActor @Observable public final class ListaServidores {
    private struct Guardado: Codable { var servidores: [Servidor]; var elegido: String? }
    public private(set) var todos: [Servidor] = []
    private var idElegido: String?
    @ObservationIgnored private let archivo: URL
    @ObservationIgnored private let llavero: any Llavero
    public init(archivo: URL, llavero: any Llavero) {
        self.archivo = archivo; self.llavero = llavero
        if let g = try? JSONDecoder().decode(Guardado.self, from: Data(contentsOf: archivo)) { todos = g.servidores; idElegido = g.elegido }
    }
    /// Este Mac no se elige: va siempre junto al servidor elegido. Solo cuenta como tal si no hay otro.
    public var elegido: Servidor? {
        let otros = todos.filter { $0.base != baseEsteMac }
        return otros.first { $0.id == idElegido } ?? otros.first ?? esteMac
    }
    public var esteMac: Servidor? { todos.first { $0.base == baseEsteMac } }
    public func elegir(_ s: Servidor) { idElegido = s.id; guardar() }
    public func token(_ s: Servidor) -> String? { try? llavero.leer(s.id) }
    @discardableResult public func añadir(nombre: String, base: URL, dispositivo: String, token: String) throws -> Servidor {
        let s = Servidor(id: todos.first { $0.base == base }?.id ?? UUID().uuidString, nombre: nombre, base: base, dispositivo: dispositivo)
        try llavero.guardar(token, s.id)
        if let n = todos.firstIndex(where: { $0.id == s.id }) { todos[n] = s } else { todos.append(s) }
        elegir(s)
        return s
    }
    public func renombrar(_ s: Servidor, _ nombre: String) { if let n = todos.firstIndex(where: { $0.id == s.id }), todos[n].nombre != nombre { todos[n].nombre = nombre; guardar() } }
    public func quitar(_ s: Servidor) {
        try? llavero.borrar(s.id)
        todos.removeAll { $0.id == s.id }
        if idElegido == s.id { idElegido = nil }
        guardar()
    }
    private func guardar() { escribir(Guardado(servidores: todos, elegido: idElegido), archivo) }
}
