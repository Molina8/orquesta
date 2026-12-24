import Foundation

/// Un archivo ya subido al servidor, listo para mandarlo con un mensaje.
public struct Adjunto: Codable, Hashable, Identifiable, Sendable {
    /// Su ruta en el servidor (lo que recibe el agente) y la dirección con la que se ve.
    public let path, url, nombre: String
    public var id: String { path }
    public init(path: String, url: String, nombre: String) { self.path = path; self.url = url; self.nombre = nombre }
}
/// Uno que está subiendo.
public struct Subida: Identifiable, Hashable, Sendable { public let id = UUID(); public let clave, nombre: String }

/// El tope de `readBody` en server/src/index.ts.
public let maximoAdjunto = 60_000_000

public func esImagen(_ nombre: String) -> Bool { ["png", "jpg", "jpeg", "gif", "webp", "heic", "avif", "bmp", "svg"].contains((nombre.split(separator: ".").last ?? "").lowercased()) }

/// Un mensaje en cola llega con sus adjuntos escritos como líneas (`composeText` en server/src/sessions.ts): se separan para enseñarlos bien.
public func separarAdjuntos(_ t: String) -> (String, [Adjunto]) {
    let marca = "[Imagen adjunta: "
    let l = t.components(separatedBy: "\n")
    let a = l.filter { $0.hasPrefix(marca) && $0.hasSuffix("]") }.map { x in
        let p = String(x.dropFirst(marca.count).dropLast())
        return Adjunto(path: p, url: "/api/file?p=" + seguro(p), nombre: nombreArchivo(p))
    }
    return (l.filter { !($0.hasPrefix(marca) && $0.hasSuffix("]")) }.joined(separator: "\n"), a)
}

func seguro(_ s: String) -> String { s.addingPercentEncoding(withAllowedCharacters: .alphanumerics.union(.init(charactersIn: "-_."))) ?? "" }

extension Borradores {
    /// Sube un archivo y lo deja en el borrador donde se puso, aunque mientras tanto te hayas ido a otro chat.
    @discardableResult public func subir(_ datos: Data, nombre: String, en clave: String, sesion: String?, por tienda: Tienda) async -> Bool {
        guard datos.count <= maximoAdjunto else { tienda.aviso = .init(texto: "\(nombre) pasa de 60 MB", malo: true); return false }
        let s = Subida(clave: clave, nombre: nombre)
        subiendo.append(s)
        defer { subiendo.removeAll { $0.id == s.id } }
        do { poner(try await tienda.api.subir(datos, nombre: nombre, sesion: sesion), en: clave); return true }
        catch { tienda.aviso = .init(texto: "No se pudo subir \(nombre): \(error.localizedDescription)", malo: true); return false }
    }
    /// Envía lo que hay en el borrador. Si no llega a enviarse, vuelve a él, delante de lo que hayas escrito mientras.
    @discardableResult public func enviar(_ clave: String, a s: Sesion, como: ComoEnviar, por tienda: Tienda) async -> Bool {
        let t = self[clave].trimmingCharacters(in: .whitespacesAndNewlines), a = adjuntos(clave)
        guard !t.isEmpty || !a.isEmpty else { return false }
        vaciar(clave)
        if await tienda.enviar(t, a, a: s, como: como) { return true }
        devolver(t, a, a: clave)
        return false
    }
    public func devolver(_ t: String, _ a: [Adjunto], a clave: String) {
        self[clave] = [t, self[clave]].filter { !$0.isEmpty }.joined(separator: "\n")
        for x in a { poner(x, en: clave) }
    }
}
