import Foundation
import Observation

/// El motor de este ordenador: siempre en el mismo sitio, y nunca visible desde fuera.
public let baseEsteMac = UserDefaults.standard.string(forKey: "baseEsteMac").flatMap { URL(string: $0) } ?? URL(string: "http://127.0.0.1:18110")! // las pruebas ponen otro
/// El nombre de un servidor en la app: el de su máquina, salvo el de este Mac.
public func nombreServidor(_ base: URL, _ maquina: String) -> String { base == baseEsteMac ? "Este Mac" : maquina }

/// Lo que va contando scripts/instalar.sh, línea a línea. Lo demás es ruido de npm y git.
public enum PasoInstalacion: Equatable, Sendable {
    case paso(String), aviso(String), fallo(String), listo
    public init?(_ linea: String) {
        let l = linea.trimmingCharacters(in: .whitespacesAndNewlines)
        func tras(_ p: String) -> String? { l.hasPrefix(p + " ") ? String(l.dropFirst(p.count + 1)) : nil }
        if l == "LISTO" { self = .listo } else if let t = tras("PASO") { self = .paso(t) } else if let t = tras("AVISO") { self = .aviso(t) } else if let t = tras("FALLO") { self = .fallo(t) } else { return nil }
    }
}

#if os(macOS)
/// Encender y apagar «Trabajar en este Mac». El trabajo lo hace scripts/instalar.sh, que va dentro de la app; aquí se lanza y se cuenta cómo va.
@MainActor @Observable public final class EsteMac {
    public enum Estado: Equatable, Sendable { case comprobando, apagado, cambiando(String), enMarcha, fallo(String) }
    public private(set) var estado = Estado.comprobando
    /// Lo que se ha podido instalar a medias, como Claude Code sin conexión.
    public private(set) var aviso: String?
    @ObservationIgnored private let guion: URL?
    @ObservationIgnored private let casa: URL
    @ObservationIgnored private let http: any TransporteHTTP
    public init(guion: URL?, casa: URL = FileManager.default.homeDirectoryForCurrentUser, http: any TransporteHTTP = HTTPReal.compartido) { self.guion = guion; self.casa = casa; self.http = http }

    public var encendido: Bool { switch estado { case .enMarcha, .cambiando: true; default: false } }
    public var ocupado: Bool { switch estado { case .comprobando, .cambiando: true; default: false } }
    public var proyectos: URL { casa.appendingPathComponent("proyectos", isDirectory: true) }
    /// ego lite deja su orden aquí al terminar su bienvenida.
    public var hayEgoLite: Bool { FileManager.default.isExecutableFile(atPath: casa.appendingPathComponent(".local/bin/ego-browser").path) }
    /// La contraseña que se ha puesto el motor de este Mac. Es tuya y está en tu carpeta: no hace falta pedírtela.
    public var clave: String? {
        guard let d = try? Data(contentsOf: casa.appendingPathComponent(".orquesta/config.json")) else { return nil }
        return (try? JSONDecoder().decode(JSON.self, from: d))?["password"].cadena
    }
    private var instalado: Bool { FileManager.default.fileExists(atPath: casa.appendingPathComponent("Library/LaunchAgents/app.orquesta.motor.plist").path) }

    public func mirar() async {
        if case .cambiando = estado { return }
        guard instalado else { estado = .apagado; return }
        let contesta = (try? await ClienteAPI(base: baseEsteMac, token: nil, http: http).version()) != nil
        if case .cambiando = estado { return } // se ha pulsado mientras contestaba
        estado = contesta ? .enMarcha : .fallo("Orquesta está instalada en este Mac, pero no contesta. Vuelve a encenderla.")
    }
    /// Instala lo que falte y lo deja en marcha. Devuelve si ha ido bien.
    public func encender() async -> Bool { await lanzar([], "Preparando…", alAcabar: .enMarcha) }
    /// Para el motor y cierra sus sesiones. No borra nada.
    public func apagar() async -> Bool { await lanzar(["apagar"], "Apagando…", alAcabar: .apagado) }

    private func lanzar(_ args: [String], _ texto: String, alAcabar: Estado) async -> Bool {
        if case .cambiando = estado { return false }
        guard let guion else { estado = .fallo("A esta app le falta el instalador. Vuelve a descargarla."); return false }
        estado = .cambiando(texto); aviso = nil
        let p = Process(), tubo = Pipe()
        p.executableURL = URL(fileURLWithPath: "/bin/bash"); p.arguments = [guion.path] + args
        p.standardOutput = tubo; p.standardError = tubo; p.standardInput = FileHandle.nullDevice
        var listo = false, ultima = "", fallo: String?
        do {
            try p.run()
            for try await l in tubo.fileHandleForReading.bytes.lines {
                switch PasoInstalacion(l) {
                case .paso(let t): estado = .cambiando(t + "…")
                case .aviso(let t): aviso = t
                case .fallo(let t): fallo = t
                case .listo: listo = true
                case nil: if !l.allSatisfy(\.isWhitespace) { ultima = l }
                }
            }
            p.waitUntilExit()
        } catch { fallo = error.localizedDescription }
        if listo, fallo == nil { estado = alAcabar; return true }
        estado = .fallo(fallo ?? "No se ha podido terminar. \(ultima)")
        return false
    }
}
#endif
