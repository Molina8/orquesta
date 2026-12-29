import OrquestaKit
import OrquestaUI
import SwiftUI

/// Mac: la misma ventana que en Windows (App.tsx › DesktopShell). Arriba, la barra; a la izquierda, la lista; a la derecha, el chat; abajo, el estado.
struct Principal: View {
    @Environment(ModeloApp.self) private var app
    @AppStorage("lateral") private var lateral = true
    var body: some View {
        VStack(spacing: 0) {
            Cabecera(lateral: $lateral).zIndex(1)
            HStack(spacing: 0) {
                if lateral { Group { if app.seccion == .bots { ListaBotsVista().padding(.top, 8) } else { ListaSesiones() } }.frame(width: anchoLateral).frame(maxHeight: .infinity).background(Tono.lateral, ignoresSafeAreaEdges: []) }
                Group {
                    switch app.abierta {
                    case .sesion(let id): if let s = app.sitio(de: id) { ChatVista(id: id).environment(s.tienda).id("\(id) \(s.esMac)") }
                    case .nueva(let p): NuevaVista(proyecto: p).id(p)
                    case nil: if app.seccion == .bots { EligeBot() } else { Inicio() }
                    }
                }.frame(maxWidth: .infinity, maxHeight: .infinity).background(Tono.fondo, ignoresSafeAreaEdges: [])
            }
            BarraEstado()
        }
        .ignoresSafeArea(.container, edges: .top).frame(minWidth: 820, minHeight: 480).background(Ventana())
        // En un teclado inglés el «+» va con mayúsculas: sin ellas llega un «=».
        .background { Button("Ampliar") { Aumento.actual.acercar() }.keyboardShortcut("=").opacity(0).allowsHitTesting(false).accessibilityHidden(true) }
    }
}

private struct EligeBot: View {
    var body: some View { VStack(spacing: 14) { Logo().frame(width: 84, height: 84); Text("Elige un bot").font(Letra.titulo) } }
}

struct Menus: Commands {
    let app: ModeloApp
    @AppStorage("lateral") private var lateral = true
    private var aumento: Aumento { .actual }
    var body: some Commands {
        CommandGroup(replacing: .newItem) { Button("Nueva sesión") { app.seccion = .sesiones; app.abrir(.nueva(nil)) }.keyboardShortcut("n").disabled(app.tienda == nil) }
        CommandGroup(before: .sidebar) {
            Button(lateral ? "Ocultar la barra lateral" : "Mostrar la barra lateral") { lateral.toggle() }.keyboardShortcut("s", modifiers: [.command, .control])
            Button("Sesiones") { app.seccion = .sesiones }.keyboardShortcut("1")
            Button("Bots") { app.seccion = .bots }.keyboardShortcut("2")
            Divider()
            Button("Tamaño normal") { aumento.normal() }.keyboardShortcut("0").disabled(aumento.escala == 1)
            Button("Ampliar") { aumento.acercar() }.keyboardShortcut("+").disabled(aumento.escala >= Aumento.maximo)
            Button("Reducir") { aumento.alejar() }.keyboardShortcut("-").disabled(aumento.escala <= Aumento.minimo)
            Divider()
        }
    }
}

/// Cerrar la ventana no cierra la app: sigue en el Dock, como en la de escritorio de ahora.
final class Delegado: NSObject, NSApplicationDelegate {
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
}
