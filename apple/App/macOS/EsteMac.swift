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
                fila("Carpeta de proyectos", "~/proyectos") { Button("Abrir en el Finder") { NSWorkspace.shared.open(mac.proyectos) } }
                ForEach(agentes.filter { $0.id == "claude" || $0.installed }) { a in
                    fila(a.label, !a.installed ? "No está instalado" : a.loggedIn == false ? (a.id == "claude" ? "Sin iniciar sesión: abre la Terminal y escribe claude" : "Sin iniciar sesión") : "Con la sesión iniciada") { EmptyView() }
                }
                fila("ego lite", mac.hayEgoLite ? "Instalado: los agentes de este Mac pueden usarlo" : "El navegador para agentes. Al instalarlo, no importes tus datos de Chrome") {
                    if !mac.hayEgoLite { Link("Descargar", destination: URL(string: "https://lite.ego.app")!) }
                }
            }
        } header: { Text("Este Mac") } footer: { Text("Instala el motor de Orquesta en tu carpeta personal, sin contraseña de administrador. Solo se puede usar desde este ordenador.").foregroundStyle(Tono.t2) }
        .buttonStyle(.borderless)
        .task { await mac.mirar() }
        .task(id: mac.estado) { if mac.estado == .enMarcha, let s = app.servidores.esteMac { agentes = (try? await ClienteAPI(base: s.base, token: app.servidores.token(s)).agentes()) ?? [] } }
        .alert("¿Dejar de trabajar en este Mac?", isPresented: $apagando) {
            Button("Cancelar", role: .cancel) {}
            Button("Apagar", role: .destructive) { Task { await apagar() } }
        } message: { Text("Se cierran las sesiones que tenga abiertas. Sus conversaciones y tus archivos no se borran.") }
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
    private func fila(_ titulo: String, _ nota: String, @ViewBuilder _ boton: () -> some View) -> some View {
        HStack { VStack(alignment: .leading, spacing: 2) { Text(titulo); Text(nota).font(Letra.nota).foregroundStyle(Tono.t2) }; Spacer(); boton() }
    }
    private func encender() async {
        error = ""
        guard await mac.encender() else { return }
        guard let clave = mac.clave else { error = "Está en marcha, pero no encuentro su contraseña en ~/.orquesta/config.json"; return }
        do { try await app.entrar(direccion: baseEsteMac.absoluteString, clave: clave, nombre: nombreDispositivo(), usar: false) } catch { self.error = error.localizedDescription }
    }
    private func apagar() async {
        error = ""
        if let s = app.servidores.esteMac { await app.salir(s) }
        _ = await mac.apagar()
    }
}
