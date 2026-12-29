import OrquestaKit
import OrquestaUI
import SwiftUI

/// iPhone y iPad: pestañas, cada una con su pila.
struct Principal: View {
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    var body: some View {
        @Bindable var app = app
        let teNecesitan = tienda.ordenadas.count { tienda.indicador($0) == .teNecesita }
        TabView(selection: $app.seccion) {
            Tab(Seccion.sesiones.rawValue, systemImage: "bubble.left.and.bubble.right", value: Seccion.sesiones) { pila(.sesiones) { ListaSesiones() } }.badge(teNecesitan)
            Tab(Seccion.bots.rawValue, systemImage: "music.note", value: Seccion.bots) { pila(.bots) { ListaBotsVista() } }
            Tab(Seccion.ajustes.rawValue, systemImage: "gearshape", value: Seccion.ajustes) { NavigationStack { AjustesVista().navigationTitle("Ajustes").navigationBarTitleDisplayMode(.inline) } }
        }
    }
    private func pila(_ s: Seccion, @ViewBuilder _ lista: () -> some View) -> some View {
        NavigationStack(path: Binding { app.pilas[s] ?? [] } set: { app.pilas[s] = $0 }) {
            lista().background(Tono.fondo).navigationTitle(s.rawValue).navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .principal) { MenuServidor() }
                    if s == .sesiones { ToolbarItem(placement: .primaryAction) { Button("Nueva sesión", systemImage: "plus") { app.abrir(.nueva(nil)) }.tint(Tono.texto) } }
                }
                .navigationDestination(for: Pantalla.self) { p in
                    // En el chat, el sitio de las pestañas es para escribir.
                    Group { switch p { case .sesion(let id): if let s = app.sitio(de: id) { ChatVista(id: id).environment(s.tienda).id("\(id) \(s.esMac)") }; case .nueva(let pr): NuevaVista(proyecto: pr) } }.toolbarVisibility(.hidden, for: .tabBar)
                }
        }
    }
}
