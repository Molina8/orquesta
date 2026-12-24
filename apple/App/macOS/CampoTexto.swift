import AppKit
import OrquestaKit
import OrquestaUI
import SwiftUI

/// El cuadro de escribir del Mac. Es un NSTextView propio porque el de SwiftUI no deja pegar fotos ni archivos: solo texto.
struct CampoTexto: NSViewRepresentable {
    @Binding var texto: String
    /// Cada vez que cambia, el cursor vuelve aquí. Al aparecer, también.
    let enfocar: Int
    let intro: @MainActor (ComoEnviar?) -> Void
    let escape: @MainActor () -> Void
    let traer: @MainActor ([Traido]) -> Void

    func makeCoordinator() -> Coordinador { Coordinador(self) }
    func makeNSView(context: Context) -> NSScrollView {
        let t = Caja(frame: .zero)
        t.delegate = context.coordinator
        t.isRichText = false; t.allowsUndo = true; t.drawsBackground = false; t.usesFontPanel = false
        t.isAutomaticQuoteSubstitutionEnabled = false; t.isAutomaticDashSubstitutionEnabled = false // estropean el código
        t.font = .systemFont(ofSize: 15); t.textColor = NSColor(Tono.texto); t.insertionPointColor = NSColor(Tono.texto)
        t.textContainerInset = .zero; t.textContainer?.lineFragmentPadding = 0
        t.isVerticallyResizable = true; t.isHorizontallyResizable = false; t.autoresizingMask = [.width]
        t.textContainer?.widthTracksTextView = true
        t.maxSize = NSSize(width: CGFloat.greatestFiniteMagnitude, height: .greatestFiniteMagnitude)
        t.setAccessibilityIdentifier("mensaje"); t.setAccessibilityLabel("Mensaje")
        let s = NSScrollView()
        s.drawsBackground = false; s.borderType = .noBorder; s.hasVerticalScroller = false; s.hasHorizontalScroller = false
        s.documentView = t
        return s
    }
    func updateNSView(_ s: NSScrollView, context: Context) {
        guard let t = s.documentView as? Caja else { return }
        let c = context.coordinator
        c.campo = self
        t.intro = intro; t.escape = escape; t.traer = traer
        // Mientras se compone una tilde o un carácter, lo que hay en pantalla aún no es lo escrito.
        if t.string != texto, !t.hasMarkedText() { t.string = texto; t.setSelectedRange(NSRange(location: (texto as NSString).length, length: 0)); c.deshacer.removeAllActions() }
        if c.enfocado != enfocar { c.enfocado = enfocar; t.enfocar() }
    }
    final class Coordinador: NSObject, NSTextViewDelegate {
        var campo: CampoTexto
        var enfocado: Int?
        /// Propio: lo que se deshace es solo lo escrito aquí.
        let deshacer = UndoManager()
        init(_ c: CampoTexto) { campo = c }
        func undoManager(for view: NSTextView) -> UndoManager? { deshacer }
        func textDidChange(_ n: Notification) { if let t = n.object as? NSTextView, campo.texto != t.string { campo.texto = t.string } }
    }
}

final class Caja: NSTextView {
    var intro: @MainActor (ComoEnviar?) -> Void = { _ in }
    var escape: @MainActor () -> Void = {}
    var traer: @MainActor ([Traido]) -> Void = { _ in }
    private var pendiente = false

    func enfocar() { if let window { window.makeFirstResponder(self) } else { pendiente = true } }
    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        if window != nil, pendiente { pendiente = false; Task { enfocar() } }
    }

    // ---------- teclas: Intro envía, ⇧Intro hace una línea nueva, ⌥Intro pone en cola, ⌘Intro para y envía y Esc para ----------
    private func atender(_ e: NSEvent) -> Bool {
        if hasMarkedText() { return false }
        let m = e.modifierFlags
        switch e.keyCode {
        case 36, 76:
            if m.contains(.shift) { return false }
            intro(m.contains(.option) ? .cola : m.contains(.command) || m.contains(.control) ? .parar : nil); return true
        case 53: escape(); return true
        default: return false
        }
    }
    override func keyDown(with e: NSEvent) { if !atender(e) { super.keyDown(with: e) } }
    override func performKeyEquivalent(with e: NSEvent) -> Bool {
        if window?.firstResponder === self, e.modifierFlags.contains(.command), e.keyCode == 36 || e.keyCode == 76, atender(e) { return true }
        return super.performKeyEquivalent(with: e)
    }

    // ---------- pegar ----------
    override var readablePasteboardTypes: [NSPasteboard.PasteboardType] { super.readablePasteboardTypes + [.fileURL, .png, .tiff] }
    override func validateUserInterfaceItem(_ i: any NSValidatedUserInterfaceItem) -> Bool {
        if i.action == #selector(paste(_:)), !traidos(.general).isEmpty { return true }
        return super.validateUserInterfaceItem(i)
    }
    override func paste(_ sender: Any?) {
        let l = traidos(.general)
        if l.isEmpty { pasteAsPlainText(sender) } else { traer(l) }
    }
    /// Lo que se arrastra lo recoge el chat entero, no solo el texto (que pegaría la ruta).
    override var acceptableDragTypes: [NSPasteboard.PasteboardType] { [] }
    override func updateDragTypeRegistration() { unregisterDraggedTypes() }
}

/// Los archivos copiados en el Finder o la imagen del portapapeles. Si hay texto (una tabla, un párrafo), manda el texto.
func traidos(_ p: NSPasteboard) -> [Traido] {
    let archivos = p.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL] ?? []
    if !archivos.isEmpty { return archivos.map { .archivo($0) } }
    let t = (p.string(forType: .string) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    // Al copiar una imagen, algunos navegadores añaden su dirección: eso no es texto que quieras pegar.
    guard t.isEmpty || (t.hasPrefix("http") && !t.contains(where: \.isWhitespace)) else { return [] }
    guard let d = p.data(forType: .png) ?? p.data(forType: .tiff).flatMap({ NSBitmapImageRep(data: $0)?.representation(using: .png, properties: [:]) }) else { return [] }
    return [.datos(d, nombrePegado())]
}
