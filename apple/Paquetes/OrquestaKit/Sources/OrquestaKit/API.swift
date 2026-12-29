import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// La versión del contrato que entiende esta app (`CONTRATO` en server/src/dispositivos.ts).
public let contratoConocido = 1

public enum ErrorAPI: Error, Equatable, LocalizedError, Sendable {
    case sinAcceso, claveMala, demasiados(Int), motorAntiguo, appAntigua, noEsOrquesta, sinConexion(String), servidor(Int, String)
    public var errorDescription: String? {
        switch self {
        case .sinAcceso: "Este dispositivo ya no tiene acceso: vuelve a entrar"
        case .claveMala: "La contraseña no es correcta"
        case .demasiados(let s): s > 0 ? "Demasiados intentos: espera \(s) s" : "Demasiados intentos: espera un poco"
        case .motorAntiguo: "La Orquesta de ese servidor es anterior a las apps nativas: actualízala desde la web, en Ajustes › Acerca de"
        case .appAntigua: "Ese servidor es más nuevo que esta app: actualiza la app"
        case .noEsOrquesta: "En esa dirección no hay una Orquesta"
        case .sinConexion(let m): m
        case .servidor(_, let m): m
        }
    }
}

// ---------- direcciones ----------
public enum ErrorDireccion: Error, Equatable, LocalizedError, Sendable {
    case mala, sinCifrar
    public var errorDescription: String? { self == .mala ? "Esa dirección no es válida" : "Usa https: por http la contraseña iría sin cifrar por internet" }
}
/// Completa lo que se escribe a mano. Fuera de tu red solo vale https, porque la contraseña y el token viajan por ahí.
public func normalizarDireccion(_ s: String) throws -> URL {
    let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !t.isEmpty else { throw ErrorDireccion.mala }
    let conEsquema = t.contains("://")
    guard var c = URLComponents(string: conEsquema ? t : "http://" + t), let host = c.host?.lowercased(), !host.isEmpty, c.user == nil, c.password == nil else { throw ErrorDireccion.mala }
    let local = esLocal(host)
    if conEsquema {
        let e = c.scheme?.lowercased()
        guard e == "http" || e == "https" else { throw ErrorDireccion.mala }
        if e == "http", !local { throw ErrorDireccion.sinCifrar }
        c.scheme = e
    } else { c.scheme = local ? "http" : "https" }
    c.host = host; c.path = ""; c.query = nil; c.fragment = nil
    guard let u = c.url else { throw ErrorDireccion.mala }
    return u
}
/// Tu propia red: esta máquina, nombres sin dominio, `.local`, direcciones privadas y las de Tailscale (100.64.0.0/10, que ya va cifrada).
func esLocal(_ host: String) -> Bool {
    if host == "localhost" || host == "::1" || host == "[::1]" || host.hasSuffix(".local") { return true }
    let p = host.split(separator: ".", omittingEmptySubsequences: false)
    if p.count == 4, p.allSatisfy({ UInt8($0) != nil }) {
        let n = p.map { Int($0)! }
        return n[0] == 127 || n[0] == 10 || (n[0] == 192 && n[1] == 168) || (n[0] == 172 && (16...31).contains(n[1])) || (n[0] == 100 && (64...127).contains(n[1]))
    }
    return p.count == 1 && !host.contains(":")
}

// ---------- transporte ----------
public protocol TransporteHTTP: Sendable { func enviar(_ r: URLRequest) async throws -> (Data, HTTPURLResponse) }

/// URLSession sin cookies ni caché en disco, y sin seguir redirecciones: el token no debe acabar en otra dirección.
public final class HTTPReal: NSObject, TransporteHTTP, URLSessionTaskDelegate, @unchecked Sendable {
    public static let compartido = HTTPReal()
    private var sesion: URLSession!
    override init() {
        super.init()
        let c = URLSessionConfiguration.ephemeral
        c.httpShouldSetCookies = false; c.httpCookieStorage = nil; c.urlCache = nil; c.timeoutIntervalForRequest = 30
        sesion = URLSession(configuration: c, delegate: self, delegateQueue: nil)
    }
    public func enviar(_ r: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let (d, resp) = try await sesion.data(for: r)
        guard let h = resp as? HTTPURLResponse else { throw URLError(.badServerResponse) }
        return (d, h)
    }
    public func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void) { completionHandler(nil) }
    func canal(_ r: URLRequest) -> URLSessionWebSocketTask {
        let t = sesion.webSocketTask(with: r)
        t.maximumMessageSize = 64 << 20 // el estado y los chats largos pasan de 1 MB, que es el tope de fábrica
        return t
    }
}

// ---------- cliente ----------
public struct ClienteAPI: Sendable {
    public let base: URL
    let token: String?
    let http: any TransporteHTTP
    public init(base: URL, token: String?, http: any TransporteHTTP = HTTPReal.compartido) { self.base = base; self.token = token; self.http = http }

    private func peticion(_ ruta: String, _ metodo: String, _ cuerpo: JSON?) throws -> URLRequest {
        var r = URLRequest(url: URL(string: base.absoluteString + ruta)!)
        r.httpMethod = metodo
        if let token { r.setValue("Bearer " + token, forHTTPHeaderField: "Authorization") }
        if let cuerpo { r.setValue("application/json", forHTTPHeaderField: "Content-Type"); r.httpBody = try JSONEncoder().encode(cuerpo) }
        return r
    }
    private func datos(_ ruta: String, _ metodo: String = "GET", _ cuerpo: JSON? = nil) async throws -> Data { try await mandar(peticion(ruta, metodo, cuerpo)) }
    private func mandar(_ p: URLRequest) async throws -> Data {
        let (d, r): (Data, HTTPURLResponse)
        do { (d, r) = try await http.enviar(p) }
        catch let e as URLError { throw ErrorAPI.sinConexion(explicar(e)) }
        if (200..<300).contains(r.statusCode) { return d }
        let texto = (try? JSONDecoder().decode(JSON.self, from: d))?["error"].cadena
        switch r.statusCode {
        case 401: throw ErrorAPI.sinAcceso
        case 429: throw ErrorAPI.demasiados(Int(r.value(forHTTPHeaderField: "Retry-After") ?? "") ?? 0)
        default: throw ErrorAPI.servidor(r.statusCode, texto ?? "El servidor respondió \(r.statusCode)")
        }
    }
    /// `espera`: segundos sin noticias antes de darlo por perdido, para lo que tarda en contestar.
    func pedir<T: Decodable>(_ ruta: String, _ metodo: String = "GET", _ cuerpo: JSON? = nil, espera: TimeInterval? = nil) async throws -> T {
        var r = try peticion(ruta, metodo, cuerpo)
        if let espera { r.timeoutInterval = espera }
        let d = try await mandar(r)
        do { return try JSONDecoder().decode(T.self, from: d) } catch { throw ErrorAPI.servidor(200, "El servidor respondió algo que esta app no entiende") }
    }

    /// Un trozo de un archivo, de `desde` a `hasta` sin incluirlo.
    func bajar(_ ruta: String, desde: Int, hasta: Int) async throws -> Data {
        var r = try peticion(ruta, "GET", nil)
        r.setValue("bytes=\(desde)-\(hasta - 1)", forHTTPHeaderField: "Range"); r.timeoutInterval = 120
        return try await mandar(r)
    }
    func subirCrudo(_ ruta: String, _ d: Data) async throws {
        var r = try peticion(ruta, "PUT", nil)
        r.httpBody = d; r.timeoutInterval = 120
        r.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
        _ = try await mandar(r)
    }

    /// Cambia la contraseña por un token de este dispositivo. Antes comprueba que hay una Orquesta que lo entiende: si no, no le manda la contraseña.
    public func entrar(clave: String, nombre: String) async throws -> DispositivoNuevo {
        let v: Version
        do { v = try JSONDecoder().decode(Version.self, from: try await datos("/api/version")) }
        catch ErrorAPI.sinAcceso { throw ErrorAPI.motorAntiguo }
        catch let e as ErrorAPI { if case .servidor = e { throw ErrorAPI.noEsOrquesta }; throw e }
        catch { throw ErrorAPI.noEsOrquesta }
        guard v.contrato <= contratoConocido else { throw ErrorAPI.appAntigua }
        do { return try await pedir("/api/dispositivos", "POST", ["password": .texto(clave), "nombre": .texto(nombre)]) }
        catch ErrorAPI.sinAcceso { throw ErrorAPI.claveMala }
    }
    public func version() async throws -> Version { try await pedir("/api/version") }
    public func dispositivos() async throws -> [Dispositivo] { (try await pedir("/api/dispositivos") as ListaDispositivos).dispositivos }
    public func revocar(_ id: String) async throws { _ = try await datos("/api/dispositivos/" + seguro(id), "DELETE") }
    /// Si hay una versión nueva del servidor. Con `buscar`, se lo vuelve a preguntar a GitHub.
    public func actualizacion(buscar: Bool = false) async throws -> Actualizacion { try await pedir("/api/actualizaciones" + (buscar ? "?force=1" : "")) }
    /// El servidor se baja la versión nueva y se reinicia; las sesiones siguen.
    public func actualizar() async throws { _ = try await datos("/api/actualizaciones/instalar", "POST", [:]) }
    public func bots() async throws -> [Bot] { (try await pedir("/api/batutas") as ListaBots).batutas }
    public func chat(deBot id: String) async throws -> String { (try await pedir("/api/batutas/\(seguro(id))/chat", "POST", [:]) as ConID).id }
    /// `comprobar`: pregunta a cada agente si tiene la sesión iniciada; tarda unos segundos.
    public func agentes(comprobar: Bool = false) async throws -> [Agente] { (try await pedir("/api/agentes" + (comprobar ? "?check=1" : "")) as ListaAgentes).agents }
    public func modelos() async throws -> [ModeloClaude] { (try await pedir("/api/models") as ListaModelos).models }
    /// Sube un archivo tal cual; sin sesión, para una que aún no existe.
    public func subir(_ d: Data, nombre: String, sesion: String?) async throws -> Adjunto {
        var r = try peticion("/api/upload?name=" + seguro(nombre) + (sesion.map { "&session=" + seguro($0) } ?? ""), "POST", nil)
        r.httpBody = d; r.timeoutInterval = 300
        r.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
        let cuerpo = try await mandar(r)
        guard let j = try? JSONDecoder().decode(JSON.self, from: cuerpo), let p = j["path"].cadena, let u = j["url"].cadena else { throw ErrorAPI.servidor(200, "El servidor respondió algo que esta app no entiende") }
        return Adjunto(path: p, url: u, nombre: nombre)
    }
    public func anteriores(_ sesion: String, antesDe item: String) async throws -> TramoItems { try await pedir("/api/sessions/\(seguro(sesion))/items?antes=\(seguro(item))") }
    public func crearSesion(_ o: JSON) async throws -> Sesion { try await pedir("/api/sessions", "POST", o) }
    public func borrarSesion(_ id: String, forzar: Bool) async throws { _ = try await datos("/api/sessions/" + seguro(id) + (forzar ? "?forzar=1" : ""), "DELETE") }
    public func plegar(_ proyecto: String, _ si: Bool) async throws { _ = try await datos("/api/projects/" + seguro(proyecto), "PATCH", ["collapsed": .bool(si)]) }
    /// Una tarea en segundo plano: lo que lleva escrito (el final, hasta `max` caracteres), lo último y desde cuándo corre.
    public func tarea(_ sesion: String, _ id: String, max: Int) async throws -> SalidaTarea { try await pedir("/api/sessions/\(seguro(sesion))/tarea?id=\(seguro(id))&max=\(max)") }
    /// Una acción sobre una sesión: send, stop, decide, rename, pin…
    public func accion(_ sesion: String, _ cual: String, _ cuerpo: JSON = [:]) async throws { _ = try await datos("/api/sessions/\(seguro(sesion))/\(cual)", "POST", cuerpo) }

    /// El token va en la cabecera, nunca en la dirección (acabaría en los registros).
    public func peticionEnVivo() -> URLRequest {
        var c = URLComponents(url: base, resolvingAgainstBaseURL: false)!
        c.scheme = c.scheme == "https" ? "wss" : "ws"; c.path = "/ws"
        var r = URLRequest(url: c.url!)
        if let token { r.setValue("Bearer " + token, forHTTPHeaderField: "Authorization") }
        return r
    }
    /// Una imagen del chat. Solo las de este servidor llevan el token.
    public func peticionArchivo(_ ruta: String) -> URLRequest? {
        guard let u = URL(string: ruta, relativeTo: base)?.absoluteURL else { return nil }
        var r = URLRequest(url: u)
        if let token, u.scheme == base.scheme, u.host() == base.host(), u.port == base.port { r.setValue("Bearer " + token, forHTTPHeaderField: "Authorization") }
        return r
    }
    /// Descarga una imagen de este servidor; las de fuera no se piden.
    public func imagen(_ ruta: String) async throws -> Data {
        guard let r = peticionArchivo(ruta), r.value(forHTTPHeaderField: "Authorization") != nil else { throw ErrorAPI.servidor(0, "Imagen de fuera") }
        let (d, resp) = try await http.enviar(r)
        guard resp.statusCode == 200 else { throw ErrorAPI.servidor(resp.statusCode, "No se pudo cargar la imagen") }
        return d
    }
}

func explicar(_ e: URLError) -> String {
    switch e.code {
    case .notConnectedToInternet: "No hay conexión"
    case .timedOut: "El servidor no responde"
    case .cannotFindHost, .dnsLookupFailed: "No se encuentra ese servidor. Si usas Tailscale, mira que esté encendido en este dispositivo"
    case .cannotConnectToHost: "El servidor está, pero Orquesta no responde en esa dirección"
    case .secureConnectionFailed, .serverCertificateUntrusted, .serverCertificateHasBadDate, .serverCertificateHasUnknownRoot: "La conexión segura con el servidor ha fallado"
    default: "No se pudo conectar con el servidor"
    }
}
