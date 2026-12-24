import AppKit
import OrquestaKit
import OrquestaUI
import SwiftUI
import UniformTypeIdentifiers

/// Los chats que se ven a la vez, repartidos como los editores de Visual Studio Code: se arrastra una sesión de la lista (o la
/// cabecera de un chat) a cualquier lado de otro, y se tira de los bordes para agrandarlos.
struct Dividida: View {
    let r: Reparto, activa: String
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    @State private var cae: DondeCae?
    var body: some View {
        GeometryReader { g in
            let min = r.minimo, varios = r.ids.count > 1
            // Si no caben todos, el conjunto se desplaza en vez de cortarse.
            // La barra de siempre (con ratón) quita sitio; la de trackpad flota.
            let ancho = varios && min.width > g.size.width, alto = varios && min.height > g.size.height, barra: CGFloat = NSScroller.preferredScrollerStyle == .legacy ? 16 : 0
            let t = CGSize(width: ancho ? min.width : g.size.width - (alto ? barra : 0), height: alto ? min.height : g.size.height - (ancho ? barra : 0)), sobra = ancho || alto
            let zona = CGRect(origin: .zero, size: t), (marcos, bordes) = r.colocar(en: zona)
            ScrollViewReader { lector in
                ScrollView(ancho && alto ? [.horizontal, .vertical] : ancho ? .horizontal : .vertical) {
                    Lienzo {
                        ForEach(marcos) { m in
                            if let s = tienda.sesion(m.id) {
                                Hueco(s: s, activo: m.id == activa, varios: varios, marco: m.marco).frame(width: m.marco.width, height: m.marco.height).id(m.id).layoutValue(key: Marco.self, value: m.marco)
                            }
                        }
                        ForEach(bordes) { Tirador(b: $0) }
                        if let cae {
                            RoundedRectangle(cornerRadius: 8).fill(Tono.trabajo.opacity(0.16)).overlay { RoundedRectangle(cornerRadius: 8).strokeBorder(Tono.trabajo.opacity(0.7), lineWidth: 1.5) }.padding(4)
                                .layoutValue(key: Marco.self, value: cae.marco).allowsHitTesting(false).accessibilityHidden(true)
                                .animation(.easeOut(duration: 0.12), value: cae.marco)
                        }
                    }
                    .frame(width: t.width, height: t.height, alignment: .topLeading).coordinateSpace(.named("reparto"))
                    .background { if varios { Clics { p in if let m = marcos.first(where: { $0.marco.contains(p) }) { app.activar(m.id) } } } }
                    .overlay { if app.arrastrada != nil { Receptor { p in
                        let d = app.arrastrada == nil ? nil : p.flatMap { r.destino($0, en: zona) }
                        if d != cae { cae = d }
                        return d != nil
                    } alSoltar: { p in
                        cae = nil
                        guard let id = app.arrastrada, let d = r.destino(p, en: zona) else { return false }
                        app.soltar(id, en: d)
                        return true
                    } alAcabar: { app.arrastrada = nil; cae = nil } } }
                }
                .scrollDisabled(!sobra).scrollIndicators(sobra ? .automatic : .never)
                .onChange(of: activa) { _, id in if sobra { withAnimation { lector.scrollTo(id) } } }
                // La que acaba de llegar, a la vista.
                .onChange(of: r.ids) { antes, ahora in if sobra, let nueva = ahora.first(where: { !antes.contains($0) }) { Task { withAnimation { lector.scrollTo(nueva) } } } }
            }
            .onChange(of: g.size, initial: true) { _, n in app.zona = n }
        }
    }
}

/// Pone cada cosa en su marco. Con `offset` se verían igual, pero VoiceOver y el desplazamiento las buscarían en otro sitio.
private nonisolated struct Marco: LayoutValueKey { static let defaultValue = CGRect.zero }
private struct Lienzo: Layout {
    func sizeThatFits(proposal p: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize { p.replacingUnspecifiedDimensions() }
    func placeSubviews(in b: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for v in subviews { let m = v[Marco.self]; v.place(at: CGPoint(x: b.minX + m.minX, y: b.minY + m.minY), proposal: ProposedViewSize(m.size)) }
    }
}

private struct Hueco: View {
    let s: Sesion, activo: Bool, varios: Bool, marco: CGRect
    var body: some View {
        VStack(spacing: 0) { if varios { CabeceraHueco(s: s, activo: activo) }; ChatVista(id: s.id) }
            .environment(\.estrecho, marco.width < 440)
            .overlay(alignment: .leading) { if marco.minX > 0 { Tono.borde.frame(width: 1) } }
            .overlay(alignment: .top) { if marco.minY > 0 { Tono.borde.frame(height: 1) } }
            .clipped().accessibilityElement(children: .contain).accessibilityIdentifier("hueco-\(s.name)")
    }
}
/// La cabecera de cada chat cuando hay varios (`.pane-head`). La del activo resalta: es el que mandan los botones y el panel.
private struct CabeceraHueco: View {
    let s: Sesion, activo: Bool
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    var body: some View {
        HStack(spacing: 8) {
            HStack(spacing: 8) {
                IconoSesion(s, punto: tienda.indicador(s).punto, lado: 20)
                Text(s.name).font(.system(size: 13.5, weight: .medium)).foregroundStyle(activo ? Tono.texto : Tono.t2).lineLimit(1)
                Spacer(minLength: 0)
            }
            .contentShape(.rect).modifier(Arrastrable(s: s)).help("Arrástrala para moverla de sitio")
            .accessibilityElement(children: .combine).accessibilityAddTraits(activo ? .isSelected : []).accessibilityAction { app.activar(s.id) }.accessibilityIdentifier("cabecera-\(s.name)")
            Button { app.quitar(s.id) } label: { Icono("x", 14).suave(lado: 24) }.buttonStyle(.plain).help("Quitar de la vista dividida").accessibilityLabel("Quitar \(s.name) de la vista dividida").accessibilityIdentifier("quitar-hueco")
        }.foregroundStyle(Tono.t2).padding(.leading, 14).padding(.trailing, 8).frame(height: 38).background(activo ? Tono.s1 : Tono.fondo, ignoresSafeAreaEdges: []).overlay(alignment: .bottom) { Tono.borde.frame(height: 1) }
    }
}
/// El borde entre dos chats: se tira de él; con doble clic, todos iguales.
private struct Tirador: View {
    let b: Reparto.Borde
    @Environment(ModeloApp.self) private var app
    /// El borde como estaba al empezar: las cuentas se hacen siempre desde ahí.
    @State private var inicio: Reparto.Borde?
    @State private var encima = false
    var body: some View {
        let fila = b.eje == .fila, grueso: CGFloat = 9
        ZStack { Color.clear; if encima || inicio != nil { Tono.trabajo.frame(width: fila ? 2 : nil, height: fila ? nil : 2) } }
            .frame(width: fila ? grueso : b.marco.width, height: fila ? b.marco.height : grueso).contentShape(.rect)
            .onHover { encima = $0 }.pointerStyle(fila ? .columnResize : .rowResize)
            .gesture(DragGesture(minimumDistance: 1, coordinateSpace: .named("reparto"))
                .onChanged { g in let i = inicio ?? b; inicio = i; app.mover(i, hasta: fila ? g.location.x : g.location.y) }
                .onEnded { _ in inicio = nil })
            .simultaneousGesture(TapGesture(count: 2).onEnded { app.igualar(b) })
            .accessibilityElement().accessibilityLabel("Borde entre chats").accessibilityIdentifier("borde")
            .layoutValue(key: Marco.self, value: fila ? CGRect(x: b.marco.minX - grueso / 2, y: b.marco.minY, width: grueso, height: b.marco.height) : CGRect(x: b.marco.minX, y: b.marco.minY - grueso / 2, width: b.marco.width, height: grueso))
    }
}

// ---------- arrastrar ----------
extension UTType { static let sesion = UTType(exportedAs: "app.orquesta.sesion") }
struct Arrastrable: ViewModifier {
    let s: Sesion
    @Environment(ModeloApp.self) private var app
    func body(content: Content) -> some View {
        content.onDrag {
            app.arrastrada = s.id
            return NSItemProvider(item: Data(s.id.utf8) as NSData, typeIdentifier: UTType.sesion.identifier)
        } preview: {
            HStack(spacing: 8) { IconoSesion(s, punto: nil, lado: 20); Text(s.name).font(.system(size: 13, weight: .medium)).foregroundStyle(Tono.texto).lineLimit(1) }
                .padding(.horizontal, 10).padding(.vertical, 7).background(Tono.alzado, in: .rect(cornerRadius: 9)).overlay { RoundedRectangle(cornerRadius: 9).strokeBorder(Tono.borde2) }
        }
    }
}
/// Soltar en una pantalla sin chats (inicio, sesión nueva): la abre.
struct SueltaSimple: ViewModifier {
    let activo: Bool
    @Environment(ModeloApp.self) private var app
    @State private var encima = false
    func body(content: Content) -> some View {
        content.overlay { if activo, app.arrastrada != nil { Receptor { p in encima = p != nil && app.arrastrada != nil; return encima } alSoltar: { _ in
            encima = false
            guard let id = app.arrastrada else { return false }
            app.soltar(id, en: nil)
            return true
        } alAcabar: { app.arrastrada = nil; encima = false } } }
        .overlay { if encima { RoundedRectangle(cornerRadius: 8).fill(Tono.trabajo.opacity(0.16)).padding(4).allowsHitTesting(false) } }
    }
}

/// Recibe las sesiones que se sueltan encima. Es de AppKit porque el chat ya acepta archivos, y en SwiftUI eso tapa lo que haya
/// detrás aunque sea de otro tipo. Solo está mientras se arrastra: si no, taparía los botones a VoiceOver.
private struct Receptor: NSViewRepresentable {
    /// Por dónde va lo que se arrastra (nada al salir); dice si ahí se puede soltar.
    let alPasar: (CGPoint?) -> Bool
    let alSoltar: (CGPoint) -> Bool
    let alAcabar: () -> Void
    func makeNSView(context: Context) -> Vista { let v = Vista(); v.registerForDraggedTypes([.init(UTType.sesion.identifier)]); return v }
    func updateNSView(_ v: Vista, context: Context) { v.padre = self }
    static func dismantleNSView(_ v: Vista, coordinator: ()) { v.dejar() }
    final class Vista: NSView {
        var padre: Receptor?
        private var oye: Any?
        /// Mientras se arrastra no llegan estos sucesos: el primero que llegue es que ya se ha soltado, aquí o en otra parte.
        override func viewDidMoveToWindow() {
            dejar()
            guard window != nil else { return }
            oye = NSEvent.addLocalMonitorForEvents(matching: [.mouseMoved, .leftMouseDown, .leftMouseUp, .scrollWheel, .keyDown]) { [weak self] e in self?.acabar(); return e }
        }
        func dejar() { if let oye { NSEvent.removeMonitor(oye) }; oye = nil }
        private func acabar() { let p = padre; Task { p?.alAcabar() } }
        override var isFlipped: Bool { true }
        override func hitTest(_ point: NSPoint) -> NSView? { nil }
        override func draggingEntered(_ i: any NSDraggingInfo) -> NSDragOperation { draggingUpdated(i) }
        override func draggingUpdated(_ i: any NSDraggingInfo) -> NSDragOperation {
            guard padre?.alPasar(convert(i.draggingLocation, from: nil)) == true else { return [] }
            return i.draggingSourceOperationMask.contains(.move) ? .move : .copy
        }
        override func draggingExited(_ i: (any NSDraggingInfo)?) { _ = padre?.alPasar(nil) }
        override func draggingEnded(_ i: any NSDraggingInfo) { _ = padre?.alPasar(nil) }
        override func prepareForDragOperation(_ i: any NSDraggingInfo) -> Bool { true }
        override func performDragOperation(_ i: any NSDraggingInfo) -> Bool { defer { acabar() }; return padre?.alSoltar(convert(i.draggingLocation, from: nil)) ?? false }
    }
}

/// Avisa de dónde se pulsa sin quedarse el clic: el cuadro de escribir es de AppKit y no se lo cuenta a SwiftUI.
private struct Clics: NSViewRepresentable {
    let alPulsar: (CGPoint) -> Void
    func makeNSView(context: Context) -> Vista { Vista() }
    func updateNSView(_ v: Vista, context: Context) { v.alPulsar = alPulsar }
    static func dismantleNSView(_ v: Vista, coordinator: ()) { v.dejar() }
    final class Vista: NSView {
        var alPulsar: (CGPoint) -> Void = { _ in }
        private var oye: Any?
        override var isFlipped: Bool { true }
        override func viewDidMoveToWindow() {
            dejar()
            guard window != nil else { return }
            oye = NSEvent.addLocalMonitorForEvents(matching: .leftMouseDown) { [weak self] e in
                if let self, let w = self.window, e.window === w {
                    let p = self.convert(e.locationInWindow, from: nil)
                    if self.visibleRect.contains(p) { self.alPulsar(p) }
                }
                return e
            }
        }
        func dejar() { if let oye { NSEvent.removeMonitor(oye) }; oye = nil }
    }
}
