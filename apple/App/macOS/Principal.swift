import OrquestaKit
import OrquestaUI
import SwiftUI

/// Mac: la lista a la izquierda y el chat a la derecha.
struct Principal: View {
    @Environment(ModeloApp.self) private var app
    @Environment(\.openSettings) private var abrirAjustes
    var body: some View {
        VStack(spacing: 0) { columnas; BarraEstado() }.frame(minWidth: 760, minHeight: 480)
    }
    private var columnas: some View {
        @Bindable var app = app
        return NavigationSplitView {
            VStack(spacing: 8) {
                HStack { MenuServidor(); Spacer() }.padding(.horizontal, 14)
                Selector("Sección", $app.seccion, [(.sesiones, "Sesiones"), (.bots, "Bots")]).padding(.horizontal, 10)
                if app.seccion == .bots { ListaBotsVista() } else { ListaSesiones() }
                HStack { Button { abrirAjustes() } label: { Label("Ajustes", systemImage: "gearshape").font(Letra.fila).foregroundStyle(Tono.t2).contentShape(.rect) }.buttonStyle(.plain); Spacer() }.padding(.horizontal, 14).padding(.bottom, 10)
            }.padding(.top, 4).background(Tono.lateral).navigationSplitViewColumnWidth(min: 230, ideal: 284, max: 420)
        } detail: {
            NavigationStack {
                switch app.abierta {
                case .sesion(let id): ChatVista(id: id).id(id)
                case .nueva(let p): NuevaVista(proyecto: p).id(p)
                case nil: ContentUnavailableView { Label { Text(app.seccion == .bots ? "Elige un bot" : "Elige una sesión") } icon: { Logo().frame(width: 56, height: 56) } }.frame(maxWidth: .infinity, maxHeight: .infinity).background(Tono.fondo)
                }
            }.toolbar { ToolbarItem(placement: .navigation) { Button("Nueva sesión", systemImage: "square.and.pencil") { app.seccion = .sesiones; app.abrir(.nueva(nil)) }.help("Nueva sesión (⌘N)").tint(Tono.texto) } }
        }
    }
}

struct Menus: Commands {
    let app: ModeloApp
    var body: some Commands {
        SidebarCommands()
        CommandGroup(replacing: .newItem) { Button("Nueva sesión") { app.seccion = .sesiones; app.abrir(.nueva(nil)) }.keyboardShortcut("n").disabled(app.tienda == nil) }
        CommandGroup(before: .sidebar) {
            Button("Sesiones") { app.seccion = .sesiones }.keyboardShortcut("1")
            Button("Bots") { app.seccion = .bots }.keyboardShortcut("2")
        }
    }
}

/// Cerrar la ventana no cierra la app: sigue en el Dock, como en la de escritorio de ahora.
final class Delegado: NSObject, NSApplicationDelegate {
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
}
