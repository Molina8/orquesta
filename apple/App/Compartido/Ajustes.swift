import OrquestaKit
import OrquestaUI
import SwiftUI

struct AjustesVista: View {
    @Environment(ModeloApp.self) private var app
    @AppStorage("tema") private var tema = Tema.sistema
    @AppStorage("comoEnviar") private var como = ComoEnviar.ahora
    @State private var saliendo: Servidor?
    var body: some View {
        Form {
            Section("General") {
                Picker("Tema", selection: $tema) { Text("El del sistema").tag(Tema.sistema); Text("Claro").tag(Tema.claro); Text("Oscuro").tag(Tema.oscuro) }
                Picker("Enviar mientras trabaja", selection: $como) { ForEach(ComoEnviar.allCases, id: \.self) { Text($0.titulo).tag($0) } }
            }.tint(Tono.t2).filaAjustes()
            Section {
                ForEach(app.servidores.todos) { s in
                    HStack {
                        VStack(alignment: .leading, spacing: 2) { Text(s.nombre); Text(s.base.host() ?? "").font(Letra.nota).foregroundStyle(Tono.t2) }
                        Spacer()
                        if s.id == app.servidores.elegido?.id { Text("En uso").font(Letra.nota).foregroundStyle(Tono.t2) } else { Button("Usar") { app.elegir(s) } }
                        Button("Salir", role: .destructive) { saliendo = s }.foregroundStyle(Tono.error)
                    }.buttonStyle(.borderless).filaAjustes()
                }
                Button("Añadir servidor…") { app.añadiendo = true }
                .filaAjustes()
            } header: { Text("Servidores") } footer: { Text("La app se conecta directamente a cada uno. Al salir, este dispositivo pierde el acceso.").foregroundStyle(Tono.t2) }
            if let t = app.tienda { Section("Uso") { UsoCuentas(cuentas: usoPorCuenta(t.sesiones, t.cuotas, t.gasto)) }.filaAjustes(); Dispositivos().environment(t); Section("Versión") { LabeledContent("App", value: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""); LabeledContent("Servidor", value: t.actualizacion?.current ?? "…") }.filaAjustes() }
        }
        .formStyle(.grouped).scrollContentBackground(.hidden).background(Tono.fondo)
        .alert("¿Salir de «\(saliendo?.nombre ?? "")»?", isPresented: Binding { saliendo != nil } set: { if !$0 { saliendo = nil } }, presenting: saliendo) { s in
            Button("Cancelar", role: .cancel) {}
            Button("Salir", role: .destructive) { Task { await app.salir(s) } }
        } message: { _ in Text("Para volver a entrar hará falta la contraseña.") }
    }
}
/// Quién tiene acceso a este servidor con una app, para poder quitárselo.
private struct Dispositivos: View {
    @Environment(Tienda.self) private var tienda
    @State private var lista: [Dispositivo] = []
    @State private var quitando: Dispositivo?
    var body: some View {
        Section("Dispositivos con acceso") {
            ForEach(lista) { d in
                HStack {
                    VStack(alignment: .leading, spacing: 2) { Text(d.nombre); Text(d.actual ? "Este dispositivo" : d.conectado ? "Conectado" : d.ultimoUso.map { "Último uso: \(hace($0))" } ?? "Sin usar").font(Letra.nota).foregroundStyle(Tono.t2) }
                    Spacer()
                    if !d.actual { Button("Quitar", role: .destructive) { quitando = d }.buttonStyle(.borderless).foregroundStyle(Tono.error) }
                }
            }
        }
        .filaAjustes()
        .task(id: tienda.fase) { await cargar() }
        .alert("¿Quitar el acceso a «\(quitando?.nombre ?? "")»?", isPresented: Binding { quitando != nil } set: { if !$0 { quitando = nil } }, presenting: quitando) { d in
            Button("Cancelar", role: .cancel) {}
            Button("Quitar", role: .destructive) { Task { await tienda.hacer { try await $0.revocar(d.id) }; await cargar() } }
        } message: { _ in Text("Se desconecta al momento y tendrá que volver a entrar con la contraseña.") }
    }
    private func cargar() async { if let l = try? await tienda.api.dispositivos() { lista = l } }
}

/// Elegir servidor, donde va el título de la lista.
struct MenuServidor: View {
    @Environment(ModeloApp.self) private var app
    var body: some View {
        Menu {
            ForEach(app.servidores.todos) { s in Button { app.elegir(s) } label: { if s.id == app.servidores.elegido?.id { Label(s.nombre, systemImage: "checkmark") } else { Text(s.nombre) } } }
            Divider()
            Button("Añadir servidor…") { app.añadiendo = true }
        } label: {
            HStack(spacing: 7) { Logo().frame(width: 20, height: 20); Text(app.servidores.elegido?.nombre ?? "").fontWeight(.semibold).lineLimit(1); if app.tienda?.fase == .caida { Text("sin conexión").font(Letra.nota).foregroundStyle(Tono.aviso) }; Icono("down").font(.system(size: 9, weight: .semibold)).foregroundStyle(Tono.t3) }.font(Letra.fila)
        }.menuStyle(.button).buttonStyle(.plain).accessibilityIdentifier("servidor")
    }
}

private extension View {
    /// Las filas del iPhone, con el fondo de Orquesta; en el Mac, las del sistema.
    func filaAjustes() -> some View {
        #if os(iOS)
        listRowBackground(Tono.alzado)
        #else
        self
        #endif
    }
}
