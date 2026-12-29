import OrquestaKit
import OrquestaUI
import SwiftUI

/// Añadir un servidor o volver a entrar en uno. La contraseña se usa una vez y no se guarda.
struct EntrarVista: View {
    let servidor: Servidor?
    var cancelable = false
    @Environment(ModeloApp.self) private var app
    @State private var direccion = ""
    @State private var clave = ""
    @State private var error = ""
    @State private var entrando = false
    @FocusState private var campo: Int?

    var body: some View {
        Group {
            #if os(macOS)
            // Sin zona desplazable: cabe entera y, abierta como hoja, macOS no deja que el ratón llegue a lo que hay dentro.
            formulario.frame(maxHeight: .infinity).frame(minWidth: 420, minHeight: 420)
            #else
            ScrollView { formulario }.defaultScrollAnchor(.center, for: .alignment).scrollBounceBehavior(.basedOnSize)
            #endif
        }
        .background(Tono.fondo).foregroundStyle(Tono.texto)
        .onAppear { campo = servidor == nil ? 0 : 1 }
    }
    private var formulario: some View {
        VStack(spacing: 12) {
            Logo().frame(width: 64, height: 64)
            Text(servidor == nil ? "Conecta con tu Orquesta" : "Vuelve a entrar en \(servidor!.nombre)").font(Letra.titulo).foregroundStyle(Tono.fuerte).multilineTextAlignment(.center)
            Text(servidor == nil ? "La dirección que abres en el navegador y su contraseña. La app se conecta directamente a tu servidor, sin pasar por ningún otro." : "Este dispositivo ya no tiene acceso. Escribe la contraseña para darle uno nuevo.")
                .font(Letra.boton).foregroundStyle(Tono.t2).multilineTextAlignment(.center).padding(.bottom, 8)
            if servidor == nil {
                TextField("Dirección", text: $direccion, prompt: Text("maquina.tu-red.ts.net")).campo().focused($campo, equals: 0).onSubmit { campo = 1 }.accessibilityIdentifier("direccion")
                    #if os(iOS)
                    .keyboardType(.URL).textInputAutocapitalization(.never).submitLabel(.next)
                    #endif
                    .autocorrectionDisabled()
            }
            SecureField("Contraseña", text: $clave, prompt: Text("Contraseña")).campo().focused($campo, equals: 1).onSubmit(entrar).accessibilityIdentifier("clave")
            if !error.isEmpty { Text(error).font(Letra.boton).foregroundStyle(Tono.error).frame(maxWidth: .infinity, alignment: .leading).accessibilityIdentifier("error") }
            HStack {
                if cancelable { Button("Cancelar") { app.añadiendo = false }.buttonStyle(Boton()).keyboardShortcut(.cancelAction) }
                Button(entrando ? "Entrando…" : "Entrar", action: entrar).buttonStyle(Boton(.principal)).disabled(entrando || clave.isEmpty || (servidor == nil && direccion.isEmpty)).accessibilityIdentifier("entrar")
            }.padding(.top, 6)
            if servidor != nil { OtrosServidores() }
        }
        .frame(maxWidth: 380).padding(24).frame(maxWidth: .infinity)
    }
    private func entrar() {
        guard !entrando, !clave.isEmpty else { return }
        entrando = true; error = ""
        Task {
            do { try await app.entrar(direccion: servidor?.base.absoluteString ?? direccion, clave: clave, nombre: nombreDispositivo()); clave = "" }
            catch { self.error = error.localizedDescription }
            entrando = false
        }
    }
}
/// Si este servidor no deja entrar, poder pasar a otro o quitarlo.
private struct OtrosServidores: View {
    @Environment(ModeloApp.self) private var app
    var body: some View {
        VStack(spacing: 8) {
            ForEach(app.servidores.todos.filter { $0.id != app.servidores.elegido?.id }) { s in Button("Usar \(s.nombre)") { app.elegir(s) } }
            if let s = app.servidores.elegido { Button("Quitar este servidor") { Task { await app.salir(s) } } }
        }.buttonStyle(.plain).font(Letra.boton).foregroundStyle(Tono.t2).padding(.top, 14)
    }
}
@MainActor func nombreDispositivo() -> String {
    #if os(macOS)
    Host.current().localizedName ?? "Mac"
    #else
    UIDevice.current.name
    #endif
}
