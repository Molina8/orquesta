import AppKit
import OrquestaKit
import OrquestaUI
@preconcurrency import SwiftTerm
import SwiftUI

/// La terminal del agente tal cual, o una nueva en la carpeta del proyecto (Panels.tsx › TerminalPanel).
struct PanelTerminal: View {
    let s: Sesion
    @Environment(Tienda.self) private var tienda
    @Environment(\.colorScheme) private var tema
    /// Lo que has elegido; si no, la del agente mientras esté abierta.
    @State private var elegida: Bool?
    @State private var cerrada = false
    @State private var vuelta = 0
    var body: some View {
        // Los agentes ACP no corren en una terminal.
        let hay = s.alive && s.acp == nil, delAgente = hay && (elegida ?? true), carpeta = tienda.proyectos.first { $0.id == s.projectId }?.path ?? s.cwd
        CabeceraPanel(clase: .terminal, nota: delAgente ? "\(s.agent == "claude" ? "Claude Code" : nombreAgente(s.agent)) tal cual, en tmux" : rutaCorta(carpeta)) {
            if hay { Selector("Terminal", Binding { delAgente } set: { elegida = $0 }, [(true, nombreAgente(s.agent)), (false, "Shell")], estirado: false).padding(.trailing, 4) }
        }
        Consola(peticion: { [api = tienda.api] c, f in api.peticionTerminal(delAgente ? .sesion(s.id) : .proyecto(s.projectId), columnas: c, filas: f) }, oscuro: tema == .dark) { cerrada = true }
            .id("\(delAgente) \(vuelta)").padding(.leading, 10).padding(.top, 8).frame(maxWidth: .infinity, maxHeight: .infinity)
            .onChange(of: delAgente) { cerrada = false }
        if cerrada { PiePanel { Text("La terminal se ha cerrado.").font(.system(size: 13)).foregroundStyle(Tono.t2); Spacer(minLength: 0); Button("Reabrir") { cerrada = false; vuelta += 1 }.buttonStyle(Boton()) } }
    }
}

private struct Consola: NSViewRepresentable {
    let peticion: @MainActor (Int, Int) -> URLRequest
    let oscuro: Bool
    let alCerrarse: @MainActor () -> Void

    func makeCoordinator() -> Enlace { Enlace(alCerrarse) }
    func makeNSView(context: Context) -> TerminalView {
        let t = TerminalView(frame: NSRect(x: 0, y: 0, width: 480, height: 400))
        t.font = .monospacedSystemFont(ofSize: 12.5, weight: .regular)
        t.optionAsMetaKey = false // ⌥ escribe @, # o { en un teclado español
        t.setAccessibilityIdentifier("terminal")
        t.terminalDelegate = context.coordinator
        context.coordinator.empezar(t, peticion)
        return t
    }
    func updateNSView(_ t: TerminalView, context: Context) {
        guard context.coordinator.oscuro != oscuro else { return }
        context.coordinator.oscuro = oscuro
        // SwiftTerm guarda el color ya resuelto, no el que cambia con el tema.
        NSAppearance(named: oscuro ? .darkAqua : .aqua)?.performAsCurrentDrawingAppearance {
            func fijo(_ c: SwiftUI.Color) -> NSColor { NSColor(c).usingColorSpace(.sRGB) ?? .textColor }
            t.nativeBackgroundColor = fijo(Tono.panel); t.nativeForegroundColor = fijo(Tono.texto); t.caretColor = fijo(Tono.texto)
            t.selectedTextBackgroundColor = fijo(Tono.trabajo).withAlphaComponent(0.35)
        }
    }
    static func dismantleNSView(_ t: TerminalView, coordinator: Enlace) { coordinator.parar() }

    /// Une la terminal con el /pty del motor.
    final class Enlace: NSObject, @preconcurrency TerminalViewDelegate {
        var oscuro: Bool?
        private let alCerrarse: @MainActor () -> Void
        private var tarea: Task<Void, Never>?
        private let salida: AsyncStream<String>, boca: AsyncStream<String>.Continuation
        private var medida: (Int, Int)?
        init(_ f: @escaping @MainActor () -> Void) { alCerrarse = f; (salida, boca) = AsyncStream.makeStream() }

        func empezar(_ t: TerminalView, _ peticion: @escaping @MainActor (Int, Int) -> URLRequest) {
            tarea = Task { [weak self, weak t, salida] in
                // Un momento para que la ventana le dé su tamaño: así el programa se pinta ya a la medida.
                try? await Task.sleep(for: .milliseconds(120))
                guard let t, !Task.isCancelled else { return }
                t.window?.makeFirstResponder(t)
                let medida = (t.getTerminal().cols, t.getTerminal().rows)
                self?.medida = medida
                guard let canal = try? await WebSocketReal().abrir(peticion(medida.0, medida.1)) else { self?.alCerrarse(); return }
                // Lo escrito sale en orden, de uno en uno.
                let escribe = Task { for await x in salida { try? await canal.mandar(x) } }
                await withTaskCancellationHandler {
                    while !Task.isCancelled, let x = try? await canal.recibir() { t.feed(text: x) }
                } onCancel: { canal.cerrar() }
                escribe.cancel(); canal.cerrar()
                if !Task.isCancelled { self?.alCerrarse() }
            }
        }
        func parar() { tarea?.cancel(); boca.finish() }

        func send(source: TerminalView, data: ArraySlice<UInt8>) { boca.yield(String(decoding: data, as: UTF8.self)) }
        func sizeChanged(source: TerminalView, newCols: Int, newRows: Int) {
            guard let m = medida, m != (newCols, newRows) else { return }
            medida = (newCols, newRows); boca.yield("\u{0}{\"cols\":\(newCols),\"rows\":\(newRows)}")
        }
        func clipboardCopy(source: TerminalView, content: Data) { if let t = String(data: content, encoding: .utf8), !t.isEmpty { copiar(t) } }
        /// Lo que hay en una terminal lo escribe cualquiera: solo se abren webs.
        func requestOpenLink(source: TerminalView, link: String, params: [String: String]) { if case .fuera(let u) = destinoEnlace(link) { NSWorkspace.shared.open(u) } }
        func setTerminalTitle(source: TerminalView, title: String) {}
        func hostCurrentDirectoryUpdate(source: TerminalView, directory: String?) {}
        func scrolled(source: TerminalView, position: Double) {}
        func rangeChanged(source: TerminalView, startY: Int, endY: Int) {}
    }
}
