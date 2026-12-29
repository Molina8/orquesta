import OrquestaKit
import OrquestaUI
import SwiftUI
#if os(macOS)
import AppKit
#endif

/// Ajustes › Versión: la de la app y la del servidor, cada una con su botón si hay una nueva.
struct VersionAjustes: View {
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    @State private var confirmando = false
    @State private var falloApp = ""
    private let mia = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
    private var nueva: String? { tienda.actualizacion?.latest }
    private var appVieja: Bool { nueva.map { esPosterior($0, a: mia) } ?? false }
    private var servidorViejo: Bool { tienda.actualizacion?.newer == true }
    var body: some View {
        Section("Versión") {
            fila("App", mia, notaApp, malo: !falloApp.isEmpty) {
                #if os(macOS)
                if appVieja { Button("Actualizar") { actualizarApp() }.accessibilityIdentifier("actualizar-app") }
                #endif
            }
            fila("Servidor", tienda.actualizacion?.current ?? "…", notaServidor.0, malo: notaServidor.1) {
                if servidorViejo, tienda.puestaAlDia != .enMarcha { Button("Actualizar") { confirmando = true }.accessibilityIdentifier("actualizar-servidor") }
            }
            if let m = app.local {
                fila("Este Mac", m.actualizacion?.current ?? "…", notaMac(m).0, malo: notaMac(m).1) {}
            }
            if !(appVieja && servidorViejo) {
                Button(tienda.puestaAlDia == .buscando ? "Buscando…" : "Buscar actualizaciones") { Task { await tienda.buscarActualizacion() } }
                    .disabled(tienda.puestaAlDia == .buscando || tienda.puestaAlDia == .enMarcha)
            }
        }
        .buttonStyle(.borderless)
        .alert("¿Actualizar el servidor a la \(nueva ?? "")?", isPresented: $confirmando) {
            Button("Cancelar", role: .cancel) {}
            Button("Actualizar ahora") { Task { await tienda.actualizarServidor() } }
        } message: { Text("Descarga la versión nueva y se reinicia: tarda un minuto. Tus sesiones siguen vivas.") }
    }
    private var notaApp: String? {
        if !falloApp.isEmpty { return falloApp }
        guard appVieja, let nueva else { return nil }
        #if os(macOS)
        return "Hay una versión nueva: \(nueva). Se compila en la Terminal y la app se vuelve a abrir sola."
        #else
        return "Hay una versión nueva: \(nueva). Se instala desde el Mac, con Xcode."
        #endif
    }
    private func notaMac(_ m: Tienda) -> (String, Bool) {
        switch m.puestaAlDia { case .enMarcha: ("Actualizando…", false); case .fallo(let t): (t, true); default: ("Se actualiza solo, detrás del servidor", false) }
    }
    private var notaServidor: (String?, Bool) {
        switch tienda.puestaAlDia {
        case .enMarcha: ("Actualizando… Se reinicia solo y tarda un minuto.", false)
        case .fallo(let t): (t, true)
        default: (servidorViejo ? "Hay una versión nueva: \(nueva ?? "")" : nil, false)
        }
    }
    private func fila(_ titulo: String, _ version: String, _ nota: String?, malo: Bool, @ViewBuilder _ boton: () -> some View) -> some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 2) { Text(titulo); if let nota { Text(nota).font(Letra.nota).foregroundStyle(malo ? Tono.error : Tono.t2).fixedSize(horizontal: false, vertical: true) } }
            Spacer()
            Text(version).foregroundStyle(Tono.t2).monospacedDigit().accessibilityIdentifier("version-\(titulo)")
            boton()
        }
    }
    #if os(macOS)
    /// Abre la Terminal con el guion que va dentro de la app. Se compila de la carpeta de la que salió esta.
    private func actualizarApp() {
        falloApp = ""
        let f = FileManager.default, info = Bundle.main.object(forInfoDictionaryKey: "OrquestaCodigo") as? String
        guard let guion = Bundle.main.path(forResource: "actualizar-mac", ofType: "sh"), let codigo = UserDefaults.standard.string(forKey: "codigo") ?? info else { falloApp = "A esta app le falta el actualizador. Vuelve a compilarla."; return }
        // Abierta desde Xcode no está instalada: va al sitio de siempre.
        let aqui = Bundle.main.bundlePath, app = aqui.contains("/Applications/") ? aqui : "/Applications/Orquesta nativa.app"
        do {
            let carpeta = try f.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true).appendingPathComponent("orquesta-nativa", isDirectory: true)
            try f.createDirectory(at: carpeta, withIntermediateDirectories: true)
            let orden = carpeta.appendingPathComponent("Actualizar Orquesta.command")
            try Data(ordenActualizar(guion: guion, codigo: codigo, app: app).utf8).write(to: orden, options: .atomic)
            try f.setAttributes([.posixPermissions: 0o755], ofItemAtPath: orden.path)
            if !NSWorkspace.shared.open(orden) { falloApp = "No se ha podido abrir la Terminal" }
        } catch { falloApp = error.localizedDescription }
    }
    #endif
}
