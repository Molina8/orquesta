import AppKit
import OrquestaKit
import OrquestaUI
import SwiftUI

/// La barra de arriba (`.titlebar` de la web), con el semáforo del Mac dentro: servidor, sesiones o bots, y qué hay abierto.
struct Cabecera: View {
    @Binding var lateral: Bool
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    @Environment(\.openSettings) private var abrirAjustes
    /// A pantalla completa no hay semáforo al que hacerle sitio.
    @State private var completa = false
    static let alto: CGFloat = 52

    var body: some View {
        HStack(spacing: 0) {
            HStack(spacing: 8) {
                Button { lateral.toggle() } label: { Icono("sidebar", 16).suave(lado: 28) }.buttonStyle(.plain).help("Mostrar u ocultar la lista (⌃⌘S)").accessibilityLabel("Barra lateral").accessibilityIdentifier("lateral")
                MenuServidor()
                Modos()
            }.padding(.leading, completa ? 12 : 84).padding(.trailing, 10).frame(minWidth: anchoLateral, alignment: .leading).fixedSize()
            HStack(spacing: 0) { titulo }.padding(.leading, 18).frame(maxWidth: .infinity, alignment: .leading)
            HStack(spacing: 6) {
                if app.abierta != nil { Button { app.seccion = .sesiones; app.abrir(.nueva(nil)) } label: { Icono("plus", 16).suave(lado: 28) }.buttonStyle(.plain).help("Nueva sesión (⌘N)").accessibilityLabel("Nueva sesión") }
                Button { abrirAjustes() } label: { Icono("settings", 16).suave(lado: 28) }.buttonStyle(.plain).help("Ajustes (⌘,)").accessibilityLabel("Ajustes")
            }.padding(.horizontal, 12)
        }
        .foregroundStyle(Tono.t2).frame(height: Self.alto)
        .background { Tono.lateral; Agarre() }
        .overlay(alignment: .bottom) { Tono.borde.frame(height: 1) }
        .onReceive(NotificationCenter.default.publisher(for: NSWindow.willEnterFullScreenNotification)) { _ in completa = true }
        .onReceive(NotificationCenter.default.publisher(for: NSWindow.willExitFullScreenNotification)) { _ in completa = false }
    }

    @ViewBuilder private var titulo: some View {
        if case .sesion(let id) = app.abierta, let s = tienda.sesion(id) {
            let bot = tienda.bots?.first { $0.id == s.batutaId }
            HStack(spacing: 9) {
                if let bot { Muneco(bot, pose: .reposo, lado: 24) } else { IconoSesion(s, punto: nil, lado: 20) }
                Text(s.name).font(Letra.de(13.5, .medium)).foregroundStyle(Tono.texto).lineLimit(1).contentShape(.rect)
                    .modifier(MenuSesion(s: s, sitio: .propio)).help("Renombrar, fijar, archivar…").accessibilityIdentifier("mas").layoutPriority(1)
                if bot == nil, let p = tienda.proyectos.first(where: { $0.id == s.projectId }) { Text("· \(p.name)").font(Letra.de(13.5)).foregroundStyle(Tono.t3).lineLimit(1).allowsHitTesting(false) }
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 5) { Text(nombreAgente(s.agent)); Text("·").foregroundStyle(Tono.t3); Text(cuentaSesion(s)) }.fixedSize()
                        .font(Letra.nota.weight(.medium)).foregroundStyle(Tono.t2).padding(.horizontal, 8).padding(.vertical, 3).background(Tono.s1, in: .rect(cornerRadius: 7)).overlay { RoundedRectangle(cornerRadius: 7).strokeBorder(Tono.s2) }
                        .help("Agente y cuenta con los que trabaja esta sesión")
                    Color.clear.frame(width: 0, height: 0)
                }
            }
        } else if case .nueva = app.abierta { Text("Nueva sesión").font(Letra.de(13.5, .medium)).foregroundStyle(Tono.texto).allowsHitTesting(false) }
    }

    /// Código o bots (`.modo`). Si un bot te necesita mientras estás en lo otro, lo dice el punto azul.
    private struct Modos: View {
        @Environment(ModeloApp.self) private var app
        @Environment(Tienda.self) private var tienda
        var body: some View {
            HStack(spacing: 2) {
                boton(.sesiones, "codigo", "Sesiones: proyectos y chats (⌘1)")
                boton(.bots, "bot", "Bots (⌘2)").overlay(alignment: .topTrailing) {
                    if app.seccion != .bots, tienda.sesiones.contains(where: { $0.batutaId != nil && (!$0.pending.isEmpty || $0.estado == .teNecesita) }) { Circle().fill(Tono.punto(.pregunta)).frame(width: 7, height: 7).padding(.top, 4).padding(.trailing, 6).allowsHitTesting(false).accessibilityLabel("Alguno te necesita") }
                }
            }.padding(2).background(Tono.s1, in: .rect(cornerRadius: 10)).overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(Tono.borde) }
        }
        private func boton(_ s: Seccion, _ icono: String, _ ayuda: String) -> some View {
            Button { app.seccion = s } label: { Icono(icono, 18).foregroundStyle(app.seccion == s ? Tono.texto : Tono.t3).frame(width: 36, height: 28).background(app.seccion == s ? Tono.s3 : .clear, in: .rect(cornerRadius: 8)).contentShape(.rect) }
                .buttonStyle(.plain).help(ayuda).accessibilityLabel(s.rawValue).accessibilityIdentifier("modo-\(s.rawValue)").accessibilityAddTraits(app.seccion == s ? .isSelected : [])
        }
    }
}

/// Lo que queda libre en la barra se comporta como la de cualquier ventana: arrastrar la mueve y el doble clic hace lo que tengas elegido en
/// Ajustes del Sistema › Escritorio y Dock (agrandar, minimizar o nada).
private struct Agarre: NSViewRepresentable {
    func makeNSView(context: Context) -> NSView { Vista() }
    func updateNSView(_ v: NSView, context: Context) {}
    private final class Vista: NSView {
        override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
        override func mouseDown(with event: NSEvent) {
            guard event.clickCount == 2 else { window?.performDrag(with: event); return }
            switch UserDefaults.standard.string(forKey: "AppleActionOnDoubleClick") {
            case "None": break
            case "Minimize": window?.performMiniaturize(nil)
            default: window?.performZoom(nil)
            }
        }
    }
}

/// Una barra de herramientas vacía da al semáforo el alto de la nuestra: queda centrado en ella sin moverlo a mano.
struct Ventana: NSViewRepresentable {
    func makeNSView(context: Context) -> NSView { Vista() }
    func updateNSView(_ v: NSView, context: Context) {}
    private final class Vista: NSView {
        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            guard let window else { return }
            let b = NSToolbar(identifier: "orquesta")
            b.allowsUserCustomization = false
            window.toolbar = b; window.toolbarStyle = .unified
            window.titlebarAppearsTransparent = true; window.titleVisibility = .hidden; window.titlebarSeparatorStyle = .none
            // A pantalla completa esa barra vacía taparía la nuestra.
            let n = NotificationCenter.default
            n.removeObserver(self)
            n.addObserver(self, selector: #selector(entra), name: NSWindow.willEnterFullScreenNotification, object: window)
            n.addObserver(self, selector: #selector(sale), name: NSWindow.didExitFullScreenNotification, object: window)
        }
        @objc private func entra() { window?.toolbar?.isVisible = false }
        @objc private func sale() { window?.toolbar?.isVisible = true }
    }
}
