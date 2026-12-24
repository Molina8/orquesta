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
                    case .sesion(let id): if let principal { Dividida(sesiones: [principal] + lado) } else { ChatVista(id: id) }
                    case .nueva(let p): NuevaVista(proyecto: p).id(p)
                    case nil: if app.seccion == .bots { EligeBot() } else { Inicio() }
                    }
                }.frame(maxWidth: .infinity, maxHeight: .infinity).background(Tono.fondo, ignoresSafeAreaEdges: [])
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
        return max(300, min(quiere, ancho - (lateral ? anchoLateral : 0) - (app.acompañan.isEmpty ? 340 : 2 * Dividida.minimo)))
    }
}

/// Uno, dos o tres chats en columnas; cuatro, en cuadrícula. Si no caben a lo ancho, se apilan.
private struct Dividida: View {
    /// Con menos ancho, un chat se corta.
    static let minimo: CGFloat = 300
    let sesiones: [Sesion]
    @State private var ancho: CGFloat = 800
    var body: some View {
        let columnas = Self.columnas(sesiones.count, ancho)
        Rejilla { ForEach(Array(sesiones.enumerated()), id: \.element.id) { n, s in Hueco(s: s, n: n, columnas: columnas) } }
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { ancho = $0 }
    }
    nonisolated static func columnas(_ n: Int, _ ancho: CGFloat) -> Int { max(1, min(n == 4 ? 2 : n, Int(ancho / 300))) }
    private struct Hueco: View {
        let s: Sesion, n: Int, columnas: Int
        @State private var ancho: CGFloat = 800
        var body: some View {
            VStack(spacing: 0) { if n > 0 { CabeceraHueco(s: s) }; ChatVista(id: s.id) }
                .environment(\.estrecho, ancho < 440)
                .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { ancho = $0 }
                .overlay(alignment: .leading) { if n % columnas > 0 { Tono.borde.frame(width: 1) } }
                .overlay(alignment: .top) { if n >= columnas { Tono.borde.frame(height: 1) } }
                .clipped().accessibilityElement(children: .contain).accessibilityIdentifier("hueco-\(s.name)")
        }
    }
    private struct Rejilla: Layout {
        func sizeThatFits(proposal p: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize { p.replacingUnspecifiedDimensions(by: CGSize(width: 600, height: 400)) }
        func placeSubviews(in b: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
            guard !subviews.isEmpty else { return }
            let c = Dividida.columnas(subviews.count, b.width), filas = (subviews.count + c - 1) / c, alto = b.height / CGFloat(filas)
            for (n, v) in subviews.enumerated() {
                // La última fila, si no está completa, ocupa todo el ancho.
                let fila = n / c, enFila = min(c, subviews.count - fila * c), ancho = b.width / CGFloat(enFila)
                v.place(at: CGPoint(x: b.minX + CGFloat(n % c) * ancho, y: b.minY + CGFloat(fila) * alto), proposal: ProposedViewSize(width: ancho, height: alto))
            }
        }
    }
}
/// La cabecera de las que van al lado (`.pane-head`).
private struct CabeceraHueco: View {
    let s: Sesion
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    var body: some View {
        HStack(spacing: 8) {
            IconoSesion(s, punto: tienda.indicador(s).punto, lado: 20)
            Button { app.abrir(.sesion(s.id)); app.alLado = [] } label: { Text(s.name).font(.system(size: 13.5, weight: .medium)).foregroundStyle(Tono.texto).lineLimit(1) }.buttonStyle(.plain).help("Dejar solo esta")
            Spacer(minLength: 0)
            Button { app.alPrincipal(s.id) } label: { Icono("refresh", 14).suave(lado: 24) }.buttonStyle(.plain).help("Pasarla al sitio principal").accessibilityLabel("Pasar \(s.name) al sitio principal")
            Button { app.alLado.removeAll { $0 == s.id } } label: { Icono("x", 14).suave(lado: 24) }.buttonStyle(.plain).help("Quitar de la vista dividida").accessibilityLabel("Quitar \(s.name) de la vista dividida").accessibilityIdentifier("quitar-hueco")
        }.foregroundStyle(Tono.t2).padding(.leading, 14).padding(.trailing, 8).frame(height: 38).background(Tono.fondo, ignoresSafeAreaEdges: []).overlay(alignment: .bottom) { Tono.borde.frame(height: 1) }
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
