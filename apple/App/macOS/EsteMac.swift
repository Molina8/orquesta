import AppKit
import OrquestaKit
import OrquestaUI
import SwiftUI

/// Ajustes › Este Mac: que las sesiones trabajen en este ordenador, con sus archivos, sus programas y su navegador.
struct EsteMacAjustes: View {
    @Environment(ModeloApp.self) private var app
    @State private var apagando = false
    @State private var error = ""
    @State private var agentes: [Agente] = []
    private var mac: EsteMac { app.esteMac }
    var body: some View {
        Section {
            Toggle(isOn: Binding { mac.encendido } set: { si in if si { Task { await encender() } } else { apagando = true } }) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Trabajar en este Mac")
                    Text(detalle).font(Letra.nota).foregroundStyle(falla ? Tono.error : Tono.t2).fixedSize(horizontal: false, vertical: true).accessibilityIdentifier("este-mac-estado")
                }
            }.tint(Tono.t2).disabled(mac.ocupado).accessibilityIdentifier("este-mac")
            if case .enMarcha = mac.estado {
                // Instalado desde la Terminal, o quitado de la lista.
                if app.servidores.esteMac == nil { fila("Tus servidores", "Este Mac aún no está en la lista") { Button("Añadir") { Task { await entrar() } } } }
                if let s = app.servidor { fila("Proyectos de \(s.nombre)", proyectos) { Button("Poner al día") { Task { await app.traerProyectos() } }.disabled(trayendo || app.mudanzas.proyectos == .sinElegir) } }
                if let c = app.mudanzas.carpeta {
                    fila("Carpeta de proyectos", c.elegida ? c.ruta : "Sin elegir") {
                        if c.elegida { Button("Abrir") { NSWorkspace.shared.open(URL(fileURLWithPath: (c.ruta as NSString).expandingTildeInPath, isDirectory: true)) } }
                        Button(c.elegida ? "Cambiar…" : "Elegir…") { app.buscarCarpeta() }.disabled(trayendo).accessibilityIdentifier("cambiar-carpeta")
                    }.accessibilityElement(children: .contain).accessibilityIdentifier("carpeta-proyectos")
                }
                ForEach(agentes.filter { $0.id == "claude" || $0.installed }) { a in
                    fila(a.label, cuenta(a)) { EmptyView() }
                }
                fila("ego lite", mac.hayEgoLite ? "Instalado: los agentes de este Mac pueden usarlo" : "El navegador para agentes. Al instalarlo, no importes tus datos de Chrome") {
                    if !mac.hayEgoLite { Link("Descargar", destination: URL(string: "https://lite.ego.app")!) }
                }
            }
        } header: { Text("Este Mac") } footer: { Text("Instala el motor de Orquesta en tu carpeta personal, sin contraseña de administrador. Al encenderlo se copian aquí los proyectos de tu servidor, y las sesiones nuevas se crean en este Mac; puedes moverlas de un sitio a otro cuando quieras.").foregroundStyle(Tono.t2) }
        .buttonStyle(.borderless)
        .task { await mac.mirar() }
        // Cuando está en marcha y la app ya ha entrado en él, que es un momento después.
        .task(id: mac.estado == .enMarcha ? app.servidores.esteMac?.dispositivo : nil) {
            if mac.estado == .enMarcha, app.mudanzas.carpeta == nil, let m = app.mac { await app.mudanzas.mirarCarpeta(en: m.extremo) }
            await mirarAgentes()
        }
        // Al volver de la Terminal, por si acabas de iniciar sesión.
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in Task { await mirarAgentes() } }
        .alert("¿Dejar de trabajar en este Mac?", isPresented: $apagando) {
            Button("Cancelar", role: .cancel) {}
            Button("Apagar", role: .destructive) { Task { await apagar() } }
        } message: { Text("Se cierran las sesiones que tenga abiertas. Sus conversaciones y tus archivos no se borran.") }
    }
    private var trayendo: Bool { switch app.mudanzas.proyectos { case .trayendo, .cambiando: true; default: false } }
    private var proyectos: String {
        let sin = app.mudanzas.sinTraer
        let t = switch app.mudanzas.proyectos {
        case .sinMirar: "Se copian a este Mac y se ponen al día solos"
        case .sinElegir: "Se copiarán cuando elijas la carpeta"
        case .cambiando: "Llevándolos a la carpeta nueva…"
        case .trayendo(let p, let n, let de): "Trayendo \(p) (\(n) de \(de))…"
        case .alDia(let n): n == 1 ? "1 proyecto copiado y al día" : "\(n) proyectos copiados y al día"
        case .fallo(let e): e
        }
        return t + (sin.isEmpty ? "" : ". No usan git y no se pueden copiar: " + sin.joined(separator: ", "))
    }
    private var falla: Bool { if case .fallo = mac.estado { true } else { !error.isEmpty } }
    private var detalle: String {
        if !error.isEmpty { return error }
        return switch mac.estado {
        case .comprobando: "Comprobando…"
        case .apagado: "Apagado"
        case .cambiando(let t): t
        case .enMarcha: mac.aviso ?? "En marcha"
        case .fallo(let t): t
        }
    }
    private func mirarAgentes() async {
        guard mac.estado == .enMarcha, let s = app.servidores.esteMac else { agentes = []; return }
        let api = ClienteAPI(base: s.base, token: app.servidores.token(s))
        if agentes.isEmpty { agentes = (try? await api.agentes()) ?? [] }
        if let a = try? await api.agentes(comprobar: true) { agentes = a }
    }
    private func cuenta(_ a: Agente) -> String {
        guard a.installed else { return "No está instalado" }
        return switch a.loggedIn {
        case true: "Con la sesión iniciada"
        case false: a.id == "claude" ? "Sin iniciar sesión: abre la Terminal y escribe claude auth login" : "Sin iniciar sesión"
        case nil: "Instalado"
        }
    }
    private func fila(_ titulo: String, _ nota: String, @ViewBuilder _ boton: () -> some View) -> some View {
        HStack { VStack(alignment: .leading, spacing: 2) { Text(titulo); Text(nota).font(Letra.nota).foregroundStyle(Tono.t2).fixedSize(horizontal: false, vertical: true) }; Spacer(); boton() }
    }
    private func encender() async {
        error = ""
        if await mac.encender() { await entrar() }
    }
    private func entrar() async {
        error = ""
        guard let clave = mac.clave else { error = "Está en marcha, pero no encuentro su contraseña en ~/.orquesta/config.json"; return }
        do { try await app.entrar(direccion: baseEsteMac.absoluteString, clave: clave, nombre: nombreDispositivo(), usar: false) } catch { self.error = error.localizedDescription }
    }
    private func apagar() async {
        error = ""
        if let s = app.servidores.esteMac { await app.salir(s) }
        _ = await mac.apagar()
    }
}
