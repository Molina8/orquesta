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
            HStack(spacing: 4) {
                if let s = app.sesionAbierta { BotonesPanel(s: s) }
                else if app.abierta != nil { Button { app.seccion = .sesiones; app.abrir(.nueva(nil)) } label: { Icono("plus", 16).suave(lado: 28) }.buttonStyle(.plain).help("Nueva sesión (⌘N)").accessibilityLabel("Nueva sesión") }
                Button { abrirAjustes() } label: { Icono("settings", 16).suave(lado: 28) }.buttonStyle(.plain).help("Ajustes (⌘,)").accessibilityLabel("Ajustes")
            }.padding(.horizontal, 12)
        }
        .foregroundStyle(Tono.t2).frame(height: Self.alto)
        .background { Tono.lateral.contentShape(.rect).gesture(WindowDragGesture()).allowsWindowActivationEvents(true) }
        .overlay(alignment: .bottom) { Tono.borde.frame(height: 1) }
        .onReceive(NotificationCenter.default.publisher(for: NSWindow.willEnterFullScreenNotification)) { _ in completa = true }
        .onReceive(NotificationCenter.default.publisher(for: NSWindow.willExitFullScreenNotification)) { _ in completa = false }
    }

    @ViewBuilder private var titulo: some View {
        if case .sesion(let id) = app.abierta, let s = tienda.sesion(id) {
            let bot = tienda.bots?.first { $0.id == s.batutaId }
            HStack(spacing: 9) {
                if let bot { Muneco(bot, pose: .reposo, lado: 24) } else { IconoSesion(s, punto: nil, lado: 20) }
                Text(s.name).font(.system(size: 13.5, weight: .medium)).foregroundStyle(Tono.texto).lineLimit(1).contentShape(.rect)
                    .modifier(MenuSesion(s: s, sitio: .propio)).help("Renombrar, fijar, archivar…").accessibilityIdentifier("mas").layoutPriority(1)
                if bot == nil, let p = tienda.proyectos.first(where: { $0.id == s.projectId }) { Text("· \(p.name)").font(.system(size: 13.5)).foregroundStyle(Tono.t3).lineLimit(1) }
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 5) { Text(nombreAgente(s.agent)); Text("·").foregroundStyle(Tono.t3); Text(cuentaSesion(s)) }.fixedSize()
                        .font(Letra.nota.weight(.medium)).foregroundStyle(Tono.t2).padding(.horizontal, 8).padding(.vertical, 3).background(Tono.s1, in: .rect(cornerRadius: 7)).overlay { RoundedRectangle(cornerRadius: 7).strokeBorder(Tono.s2) }
                        .help("Agente y cuenta con los que trabaja esta sesión")
                    Color.clear.frame(width: 0, height: 0)
                }
            }
        } else if case .nueva = app.abierta { Text("Nueva sesión").font(.system(size: 13.5, weight: .medium)).foregroundStyle(Tono.texto) }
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

/// Varias sesiones a la vez y los paneles de la derecha (`.tb-right`).
private struct BotonesPanel: View {
    let s: Sesion
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    @State private var cambios = 0
    var body: some View {
        let visto = panel(app.panel, para: s), lado = app.acompañan
        Group {
            if s.esChatDeBot { encargos(visto == .encargos) }
            Menu {
                if lado.count < 3 {
                    let otras = tienda.sesiones.filter { x in x.id != s.id && !lado.contains { $0.id == x.id } }.sorted { ($0.estado == .cerrada ? 1 : 0, -($0.lastActivity ?? 0)) < ($1.estado == .cerrada ? 1 : 0, -($1.lastActivity ?? 0)) }
                    Section(otras.isEmpty ? "No hay otras sesiones" : lado.isEmpty ? "Abrir al lado" : "Añadir otra al lado") {
                        ForEach(otras) { x in Button { app.dividir(con: x.id) } label: { Text(x.name); Text(tienda.proyectos.first { $0.id == x.projectId }?.name ?? rutaCorta(x.cwd)) } }
                    }
                }
                if !lado.isEmpty { Divider(); Button("Cerrar la vista dividida") { app.alLado = [] } }
            } label: { Icono("split", 16).foregroundStyle(lado.isEmpty ? Tono.t2 : Tono.texto).suave(marcado: !lado.isEmpty, lado: 28).accessibilityElement(children: .ignore).accessibilityLabel("Ver varias sesiones a la vez") }
                .menuStyle(.button).buttonStyle(.plain).menuIndicator(.hidden).fixedSize().help("Ver varias sesiones a la vez").accessibilityLabel("Ver varias sesiones a la vez").accessibilityIdentifier("dividir")
            boton(.terminal, visto); boton(.cambios, visto, cambios); boton(.archivos, visto); boton(.web, visto)
        }
        // Cuántos archivos ha tocado, al día mientras miras.
        .task(id: "\(s.id) \(s.estado) \(app.enPrimerPlano)") {
            while !Task.isCancelled, app.enPrimerPlano {
                if let c = try? await tienda.api.cambios(s.id), !Task.isCancelled { cambios = c.repo ? c.files.count : 0 }
                try? await Task.sleep(for: .seconds(10))
            }
        }
        .onChange(of: s.id) { cambios = 0 }
    }
    private func boton(_ p: PanelLado, _ visto: PanelLado?, _ cuenta: Int = 0) -> some View {
        Button { app.alternar(p) } label: {
            HStack(spacing: 4) { Icono(p.icono, 16); if cuenta > 0 { Text("\(cuenta)").font(Letra.nota.weight(.medium)).monospacedDigit() } }
                .padding(.horizontal, cuenta > 0 ? 6 : 0).frame(minWidth: 28).foregroundStyle(visto == p ? Tono.texto : Tono.t2).modifier(FondoBoton(marcado: visto == p))
        }.buttonStyle(.plain).help(p.titulo).accessibilityLabel(p.titulo).accessibilityIdentifier("panel-\(p.rawValue)").accessibilityAddTraits(visto == p ? .isSelected : [])
    }
    private func encargos(_ marcado: Bool) -> some View {
        let l = encargosEnMarcha(tienda.sesiones, chat: s.id, tienda.ultimos), espera = s.batutaId.map { !esperas(de: $0, chat: s.id, en: tienda.sesiones).isEmpty } ?? false
        return Button { app.alternar(.encargos) } label: {
            HStack(spacing: 4) { Icono("bot", 16); if !l.isEmpty { Text("\(l.count)").font(Letra.nota.weight(.medium)).monospacedDigit() } }
                .padding(.horizontal, l.isEmpty ? 0 : 6).frame(minWidth: 28).foregroundStyle(marcado ? Tono.texto : Tono.t2).modifier(FondoBoton(marcado: marcado))
                .overlay(alignment: .topTrailing) { if let p = espera ? .pregunta : l.first?.indicador.punto { Circle().fill(Tono.punto(p)).frame(width: 7, height: 7).padding(3).allowsHitTesting(false) } }
        }.buttonStyle(.plain).help("Encargos y rutinas").accessibilityLabel("Encargos y rutinas").accessibilityIdentifier("panel-encargos").accessibilityAddTraits(marcado ? .isSelected : [])
    }
    private struct FondoBoton: ViewModifier {
        let marcado: Bool
        @State private var encima = false
        func body(content: Content) -> some View { content.frame(height: 28).background(marcado ? Tono.s2 : encima ? Tono.s1 : .clear, in: .rect(cornerRadius: 8)).contentShape(.rect).onHover { encima = $0 } }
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
