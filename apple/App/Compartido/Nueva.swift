import OrquestaKit
import OrquestaUI
import SwiftUI

/// Empezar una sesión: dónde, con qué agente, con qué permisos y el primer mensaje.
struct NuevaVista: View {
    let proyecto: String?
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    @AppStorage("nuevaAgente") private var agente = "claude"
    @AppStorage("nuevaModo") private var permisos = "auto"
    @State private var donde = idChats
    @State private var rama = true
    @State private var agentes: [Agente] = []
    @State private var ocupado = false
    @FocusState private var enfocado: Bool

    var body: some View {
        let clave = app.claveBorrador + "/nueva", texto = Binding { app.borradores[clave] } set: { app.borradores[clave] = $0 }
        let reales = proyectosVisibles(tienda.proyectos, []), elegido = agentes.first { $0.id == agente }, listo = !ocupado && elegido?.installed != false && !texto.wrappedValue.allSatisfy(\.isWhitespace)
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text("¿Qué hacemos?").font(Letra.titulo).foregroundStyle(Tono.fuerte)
                Escribir(texto: texto, pista: "Cuéntale el encargo") { _ in if listo { empezar(texto) } }.focused($enfocado).padding(.horizontal, 14).padding(.vertical, 12).frame(minHeight: 92, alignment: .top)
                    .background(Tono.alzado, in: .rect(cornerRadius: 15)).overlay { RoundedRectangle(cornerRadius: 15).strokeBorder(Tono.borde2) }.contentShape(.rect).onTapGesture { enfocado = true }
                VStack(spacing: 0) {
                    fila("Dónde") { Picker("Dónde", selection: $donde) { ForEach(reales) { Text($0.name).tag($0.id) }; Text("Chat suelto, sin proyecto").tag(idChats) } }
                    Divider()
                    fila("Agente") { Picker("Agente", selection: $agente) { if agentes.isEmpty { Text(nombreAgente(agente)).tag(agente) }; ForEach(agentes) { Text($0.installed ? $0.label : "\($0.label) (no instalado)").tag($0.id) } } }
                    if agente == "claude" { Divider(); fila("Permisos") { MenuModos(modos: modosClaude, actual: modo(permisos)) { permisos = $0 } } }
                    if donde != idChats { Divider(); Toggle(isOn: $rama) { VStack(alignment: .leading, spacing: 2) { Text("Rama propia y pull request"); Text("Trabaja en una copia aparte y te abre una pull request para que la revises. Si la carpeta no usa git, trabaja en ella.").font(Letra.nota).foregroundStyle(Tono.t2) } }.toggleStyle(.switch).padding(.vertical, 10) }
                }.font(Letra.boton).padding(.horizontal, 14).background(Tono.s1, in: .rect(cornerRadius: 12)).overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(Tono.borde) }
                if elegido?.loggedIn == false { Text("\(elegido!.label) no tiene la sesión iniciada en el servidor: hazlo desde la web, en Servidor › Agentes.").font(Letra.nota).foregroundStyle(Tono.aviso) }
                Button(ocupado ? "Empezando…" : "Empezar") { empezar(texto) }.buttonStyle(Boton(.principal)).disabled(!listo).accessibilityIdentifier("empezar")
            }.padding(20).frame(maxWidth: 560).frame(maxWidth: .infinity)
        }
        .background(Tono.fondo).navigationTitle("Nueva sesión")
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        #endif
        .onAppear { donde = proyecto ?? reales.first?.id ?? idChats; if esMac { enfocado = true } }
        .task { agentes = (try? await tienda.api.agentes()) ?? [] }
    }
    private func fila(_ t: String, @ViewBuilder _ c: () -> some View) -> some View { HStack { Text(t); Spacer(); c().labelsHidden().tint(Tono.t2).fixedSize() }.frame(minHeight: 42) }
    private func empezar(_ texto: Binding<String>) {
        ocupado = true
        var o: [String: JSON] = ["projectId": .texto(donde), "prompt": .texto(texto.wrappedValue.trimmingCharacters(in: .whitespacesAndNewlines)), "agent": .texto(agente)]
        if donde != idChats, rama { o["branch"] = "auto" }
        if agente == "claude" { o["mode"] = .texto(permisos) }
        Task {
            await tienda.hacer { let s = try await $0.crearSesion(.objeto(o)); texto.wrappedValue = ""; app.sustituir(por: .sesion(s.id)) }
            ocupado = false
        }
    }
}
