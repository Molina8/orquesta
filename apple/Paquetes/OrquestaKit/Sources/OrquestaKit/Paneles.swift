import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

// Los paneles de la derecha y la vista dividida, portados de web/src/components/Panels.tsx y batutas-util.ts.

public enum PanelLado: String, CaseIterable, Sendable { case encargos, terminal, cambios, archivos, web }
/// Qué panel se ve en esta sesión: el de encargos, solo en el chat de un bot.
public func panel(_ p: PanelLado?, para s: Sesion) -> PanelLado? { p == .encargos && (s.batutaId == nil || s.rutina != nil) ? nil : p }
/// Pone una sesión al lado de la principal: sin repetirla y como mucho tres (se va la más antigua).
public func ponerAlLado(_ l: [String], _ id: String) -> [String] { l.contains(id) ? l : Array((l + [id]).suffix(3)) }

// ---------- cambios ----------
public struct CambiosGit: Decodable, Hashable, Sendable {
    public struct Archivo: Decodable, Hashable, Identifiable, Sendable {
        public let path, status: String
        public let add, del: Int
        public var id: String { path }
        public var nombre: String { nombreArchivo(path) }
        public var carpeta: String { path.split(separator: "/").dropLast().joined(separator: "/") }
    }
    public let repo: Bool
    public let branch: String?
    public let files: [Archivo]
}
struct Diferencia: Decodable { let diff: String }

public struct LineaDiff: Hashable, Sendable {
    public enum Clase: Sendable { case igual, mas, menos, tramo }
    public let clase: Clase, texto: String, numero: Int?
    public init(_ c: Clase, _ t: String, _ n: Int? = nil) { clase = c; texto = t; numero = n }
}
/// Un `git diff` de un archivo, línea a línea y sin las cabeceras.
public func leerDiff(_ d: String) -> [LineaDiff] {
    var r: [LineaDiff] = [], vieja = 0, nueva = 0, dentro = false
    for l in d.components(separatedBy: "\n") {
        if l.hasPrefix("@@"), let m = l.prefixMatch(of: #/@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)/#) {
            vieja = Int(m.1) ?? 0; nueva = Int(m.2) ?? 0; dentro = true
            r.append(LineaDiff(.tramo, m.3.isEmpty ? l : String(m.3)))
        } else if !dentro || l.hasPrefix("\\") { continue } // cabecera, o «\ No newline at end of file»
        else if l.hasPrefix("diff ") { dentro = false }
        else if l.hasPrefix("+") { r.append(LineaDiff(.mas, String(l.dropFirst()), nueva)); nueva += 1 }
        else if l.hasPrefix("-") { r.append(LineaDiff(.menos, String(l.dropFirst()), vieja)); vieja += 1 }
        else if l.hasPrefix(" ") { r.append(LineaDiff(.igual, String(l.dropFirst()), nueva)); nueva += 1; vieja += 1 }
    }
    return r
}

/// Cómo va la rama propia de una sesión.
public struct SituacionRama: Decodable, Hashable, Sendable {
    public struct PR: Decodable, Hashable, Sendable {
        public let number: Int, state, url: String
        public var texto: String { "PR #\(number) " + (state == "MERGED" ? "fusionada" : state == "OPEN" ? "abierta" : "cerrada sin fusionar") }
    }
    public let exists, merged: Bool
    public let branch, base: String
    public let ahead, dirty: Int
    public let cerrable: Bool?
    public let pr: PR?
    public var sePuedeCerrar: Bool { cerrable == true }
    public var texto: String {
        if !exists { return "La carpeta de la rama ya no existe" }
        if ahead == 0, dirty == 0 { return "Igual que \(base)" }
        if merged, dirty == 0 { return "Ya está en \(base)" }
        return [ahead > 0 ? (ahead == 1 ? "1 commit" : "\(ahead) commits") + " por llevar a \(base)" : "", dirty > 0 ? (dirty == 1 ? "1 archivo sin commit" : "\(dirty) archivos sin commit") : ""].filter { !$0.isEmpty }.joined(separator: " · ")
    }
    /// Tiene trabajo que aún no está en la principal.
    public var porLlevar: Bool { !sePuedeCerrar && exists && (ahead > 0 || dirty > 0) && !(merged && dirty == 0) }
    /// Borrarla no pierde nada.
    public var aSalvo: Bool { sePuedeCerrar || (dirty == 0 && (merged || ahead == 0)) }
}

// ---------- archivos ----------
public struct Entrada: Decodable, Hashable, Identifiable, Sendable {
    public let name, rel: String
    public let dir: Bool
    public let size: Double
    public var id: String { rel }
}
public struct TextoArchivo: Decodable, Hashable, Sendable { public let text, reason: String?; public let size: Double }
public func esMarkdown(_ n: String) -> Bool { n.lowercased().hasSuffix(".md") || n.lowercased().hasSuffix(".markdown") }
/// Lo que no es texto y se ve, o se abre, de otra forma.
public func esMedio(_ n: String) -> Bool { esImagen(n) || ["mp4", "webm", "mov", "mp3", "wav", "m4a", "ogg", "pdf"].contains((n as NSString).pathExtension.lowercased()) }
/// Dirección de un archivo del servidor.
public func rutaDescarga(_ p: String) -> String { "/api/file?p=" + seguro(p) }

private let esquemaArchivo = "orquesta-archivo"
/// Un trozo de código del chat que es la ruta de un archivo se puede pulsar: absoluta, o relativa a la carpeta de la sesión.
public func enlaceArchivo(_ t: String) -> URL? {
    guard t.wholeMatch(of: #/(?:\/|~\/)[^\s`'"<>]+/#) != nil || (t.wholeMatch(of: #/[\w.\-]+(?:\/[\w.\-]+)*\.\w{1,6}/#) != nil && t.first?.isNumber != true) else { return nil }
    return URL(string: "\(esquemaArchivo):\(seguro(t))")
}
/// La ruta entera de uno de esos enlaces.
public func archivo(deEnlace u: URL, cwd: String) -> String? {
    guard u.scheme == esquemaArchivo, let t = String(u.absoluteString.dropFirst(esquemaArchivo.count + 1)).removingPercentEncoding, !t.isEmpty else { return nil }
    if t.hasPrefix("~/") { return cwd.firstMatch(of: #/^\/(?:home|Users)\/[^\/]+/#).map { String($0.0) + t.dropFirst() } ?? t }
    return t.hasPrefix("/") ? t : cwd + "/" + t
}

// ---------- vista previa ----------
public struct Puerto: Decodable, Hashable, Identifiable, Sendable {
    public let port: Int, proc, cwd: String, sessions: [String]
    public var id: Int { port }
}
public struct Puertos: Decodable, Hashable, Sendable { public let ports: [Puerto]; public let publicPort, localPort, mainLocal: Int }
/// De dónde sale la vista previa: el puerto que publica el servidor o, entrando por esta misma máquina, el siguiente al de entrada.
public func baseVistaPrevia(_ base: URL, _ d: Puertos) -> URL? {
    guard var c = URLComponents(url: base, resolvingAgainstBaseURL: false) else { return nil }
    c.port = c.port == d.mainLocal ? d.localPort : c.host == "127.0.0.1" ? (c.port ?? 80) + 1 : d.publicPort
    c.path = ""; c.query = nil
    return c.url
}
/// Lo que se añade a tu mensaje al señalar algo en la vista previa.
public func referenciaElemento(puerto: Int, ruta: String, selector: String, html: String) -> String {
    "Elemento de la vista previa (localhost:\(puerto)\(ruta)), selector `\(selector)`:\n```html\n\(html)\n```"
}

// ---------- encargos y rutinas de un bot ----------
public struct Encargo: Hashable, Identifiable, Sendable { public let sesion: Sesion, indicador: Indicador; public var id: String { sesion.id } }
public struct GrupoEncargos: Hashable, Identifiable, Sendable { public let titulo: String, encargos: [Encargo]; public var id: String { titulo } }
private func rangoEncargo(_ i: Indicador) -> Int? { switch i { case .teNecesita: 0; case .fallo: 1; case .trabajando, .arrancando: 2; case .enPausa: 3; case .porRevisar: 4; case .cerrada, .reposo: nil } }
/// Hijas del chat de un bot que siguen en marcha o tienen algo para ti, lo urgente primero.
public func encargosEnMarcha(_ l: [Sesion], chat: String, _ ultimos: [String: Item]) -> [Encargo] {
    l.filter { $0.parentId == chat && $0.estado != .cerrada }.map { Encargo(sesion: $0, indicador: indicador($0, ultimo: ultimos[$0.id])) }
        .filter { e in rangoEncargo(e.indicador) != nil && (e.indicador != .fallo || (e.sesion.seenAt ?? 0) == 0 || (e.sesion.lastActivity ?? 0) > (e.sesion.seenAt ?? 0)) }
        .sorted { (rangoEncargo($0.indicador)!, -($0.sesion.lastActivity ?? 0)) < (rangoEncargo($1.indicador)!, -($1.sesion.lastActivity ?? 0)) }
}
/// El panel «Encargos»: por estado y, al final, durante un día, las que ya terminaron y viste.
public func encargos(_ l: [Sesion], chat: String, _ ultimos: [String: Item], ahora: Double = ahoraMs) -> [GrupoEncargos] {
    let vivas = encargosEnMarcha(l, chat: chat, ultimos), ya = Set(vivas.map(\.id))
    let hechas = l.filter { $0.parentId == chat && !ya.contains($0.id) && ($0.lastActivity ?? 0) >= ahora - 864e5 }.sorted { ($0.lastActivity ?? 0) > ($1.lastActivity ?? 0) }.map { Encargo(sesion: $0, indicador: .cerrada) }
    let titulos = ["Te necesita", "Falló", "Trabajando", "En pausa", "Por revisar"]
    return (titulos.enumerated().map { n, t in GrupoEncargos(titulo: t, encargos: vivas.filter { rangoEncargo($0.indicador) == n }) } + [GrupoEncargos(titulo: "Terminadas", encargos: hechas)]).filter { !$0.encargos.isEmpty }
}

private let diasSemana = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"]
extension RutinaBot {
    private var dias: [Int] { Set((days ?? "").split(separator: ",").compactMap { Int($0) }.filter { (0...6).contains($0) }).sorted { ($0 + 6) % 7 < ($1 + 6) % 7 } }
    public var activa: Bool { (enabled ?? 0) != 0 }
    /// «lun, mié, vie», «laborables», «cada día».
    public var diasCortos: String {
        switch dias.sorted() { case [0, 1, 2, 3, 4, 5, 6]: "cada día"; case [1, 2, 3, 4, 5]: "laborables"; case [0, 6]: "fin de semana"; default: dias.map { diasSemana[$0] }.joined(separator: ", ") }
    }
    /// Cuándo toca la próxima vez: «hoy 09:00», «mañana 09:00», «vie 09:00». Nada si está en pausa o sin días.
    public func proxima(_ ahora: Date = Date(), _ cal: Calendar = .current) -> String? {
        let h = (time ?? "").split(separator: ":").compactMap { Int($0) }
        guard activa, h.count == 2 else { return nil }
        for i in 0..<8 {
            guard let d = cal.date(byAdding: .day, value: i, to: ahora), let hora = cal.date(bySettingHour: h[0], minute: h[1], second: 0, of: d) else { continue }
            let dia = cal.component(.weekday, from: d) - 1
            if dias.contains(dia), hora > ahora { return (i == 0 ? "hoy" : i == 1 ? "mañana" : diasSemana[dia]) + " " + time! }
        }
        return nil
    }
}
