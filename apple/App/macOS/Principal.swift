import OrquestaKit
import OrquestaUI
import SwiftUI

/// Mac: la misma ventana que en Windows (App.tsx › DesktopShell). Arriba, la barra; a la izquierda, la lista; en el centro, uno o
/// varios chats; a la derecha, el panel; abajo, el estado.
struct Principal: View {
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    @AppStorage("lateral") private var lateral = true
    @State private var ancho: CGFloat = 1180
    var body: some View {
        let principal = app.sesionAbierta, lado = app.acompañan, clase = principal.flatMap { panel(app.panel, para: $0) }
        VStack(spacing: 0) {
            Cabecera(lateral: $lateral).zIndex(1)
            HStack(spacing: 0) {
                if lateral { Group { if app.seccion == .bots { ListaBotsVista().padding(.top, 8) } else { ListaSesiones() } }.frame(width: anchoLateral).frame(maxHeight: .infinity).background(Tono.lateral, ignoresSafeAreaEdges: []) }
                Group {
                    switch app.abierta {
                    case .sesion(let id): if let principal, let r = app.reparto { Dividida(r: r, activa: principal.id) } else { ChatVista(id: id) }
                    case .nueva(let p): NuevaVista(proyecto: p).id(p)
                    case nil: if app.seccion == .bots { EligeBot() } else { Inicio() }
                    }
                }.frame(maxWidth: .infinity, maxHeight: .infinity).background(Tono.fondo, ignoresSafeAreaEdges: [])
                    // Sin ningún chat a la vista, soltar una sesión la abre.
                    .modifier(SueltaSimple(activo: principal == nil))
                if let principal, let clase { PanelVista(s: principal, clase: clase).frame(width: anchoPanel(clase)) }
            }
            BarraEstado()
        }
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { ancho = $0 }
        .ignoresSafeArea(.container, edges: .top).frame(minWidth: 820, minHeight: 480).background(Ventana())
        // De qué chats se reciben los mensajes: del principal y de los que tiene al lado.
        .onChange(of: principal?.id, initial: true) { _, id in tienda.mirar(id, visible: app.enPrimerPlano) }
        .onChange(of: app.enPrimerPlano) { _, si in tienda.mirar(app.sesionAbierta?.id, visible: si) }
        .onChange(of: lado.map(\.id), initial: true) { _, l in tienda.acompañar(l) }
        // Al cambiar de servidor, la tienda es otra y empieza sin mirar nada.
        .onChange(of: ObjectIdentifier(tienda)) { tienda.mirar(app.sesionAbierta?.id, visible: app.enPrimerPlano); tienda.acompañar(app.acompañan.map(\.id)) }
        .onChange(of: principal.map { $0.esChatDeBot && !encargosEnMarcha(tienda.sesiones, chat: $0.id, tienda.ultimos).isEmpty } ?? false, initial: true) { _, hay in if hay { app.abrirEncargosSolo() } }
    }
    /// Los anchos de la web, sin dejar nunca al chat sin sitio.
    private func anchoPanel(_ c: PanelLado) -> CGFloat {
        let quiere: CGFloat = app.panelAncho ? min(ancho * 0.6, 1000) : c == .encargos ? 340 : 500
        return max(300, min(quiere, ancho - (lateral ? anchoLateral : 0) - max(340, min(app.reparto?.minimo.width ?? 0, 2 * Reparto.minimo.width))))
    }
}

private struct EligeBot: View {
    var body: some View { VStack(spacing: 14) { Logo().frame(width: 84, height: 84); Text("Elige un bot").font(Letra.titulo) } }
}

struct Menus: Commands {
    let app: ModeloApp
    @AppStorage("lateral") private var lateral = true
    var body: some Commands {
        CommandGroup(replacing: .newItem) { Button("Nueva sesión") { app.seccion = .sesiones; app.abrir(.nueva(nil)) }.keyboardShortcut("n").disabled(app.tienda == nil) }
        CommandGroup(before: .sidebar) {
            Button(lateral ? "Ocultar la barra lateral" : "Mostrar la barra lateral") { lateral.toggle() }.keyboardShortcut("s", modifiers: [.command, .control])
            Button("Sesiones") { app.seccion = .sesiones }.keyboardShortcut("1")
            Button("Bots") { app.seccion = .bots }.keyboardShortcut("2")
            Divider()
            ForEach([PanelLado.terminal, .cambios, .archivos, .web], id: \.self) { p in
                Toggle(p.titulo, isOn: Binding { app.panel == p } set: { _ in app.alternar(p) }).keyboardShortcut(p.tecla, modifiers: [.command, .option]).disabled(app.sesionAbierta == nil)
            }
            Divider()
        }
    }
}

/// Cerrar la ventana no cierra la app: sigue en el Dock, como en la de escritorio de ahora.
final class Delegado: NSObject, NSApplicationDelegate {
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
}
