import AppKit
import OrquestaKit
import OrquestaUI
import SwiftUI

/// Código o un diff: sin partir líneas, con su número al margen, y se puede seleccionar y copiar solo el texto. Es un NSTextView
/// porque un archivo de miles de líneas en SwiftUI no va fluido ni deja seleccionar varias.
struct VisorLineas: NSViewRepresentable {
    let lineas: [LineaDiff]
    /// Con + y − delante y el fondo de su color.
    var marcas = false
    static let alto: CGFloat = 19

    func makeNSView(context: Context) -> NSScrollView {
        let t = Lineas(frame: .zero)
        _ = t.layoutManager // al pedirlo se queda en TextKit 1, que reparte bien líneas de alto fijo
        t.isEditable = false; t.isSelectable = true; t.isRichText = false; t.drawsBackground = false; t.usesFindBar = true
        t.isHorizontallyResizable = true; t.isVerticallyResizable = true; t.autoresizingMask = []
        t.maxSize = NSSize(width: CGFloat.greatestFiniteMagnitude, height: .greatestFiniteMagnitude)
        t.textContainer?.widthTracksTextView = false; t.textContainer?.lineFragmentPadding = 0
        t.textContainer?.size = NSSize(width: CGFloat.greatestFiniteMagnitude, height: .greatestFiniteMagnitude)
        t.textContainerInset = NSSize(width: 58, height: 10)
        t.layoutManager?.allowsNonContiguousLayout = true
        t.setAccessibilityIdentifier("codigo")
        let s = Marco()
        s.drawsBackground = false; s.borderType = .noBorder; s.hasVerticalScroller = true; s.hasHorizontalScroller = true; s.autohidesScrollers = true
        s.documentView = t
        return s
    }
    func updateNSView(_ s: NSScrollView, context: Context) {
        guard let t = s.documentView as? Lineas, t.lineas != lineas || t.marcas != marcas else { return }
        t.lineas = lineas; t.marcas = marcas
        let p = NSMutableParagraphStyle()
        p.minimumLineHeight = Self.alto; p.maximumLineHeight = Self.alto; p.lineBreakMode = .byClipping; p.tabStops = []; p.defaultTabInterval = 28
        let letra = NSFont.monospacedSystemFont(ofSize: 12, weight: .regular)
        // Un salto de línea raro dentro del texto descuadraría los números.
        let raros = CharacterSet(charactersIn: "\r\u{0B}\u{0C}\u{85}\u{2028}\u{2029}")
        let texto = NSMutableAttributedString()
        for (n, l) in lineas.enumerated() {
            let limpio = l.texto.unicodeScalars.contains(where: raros.contains) ? l.texto.components(separatedBy: raros).joined() : l.texto
            texto.append(NSAttributedString(string: limpio + (n < lineas.count - 1 ? "\n" : ""), attributes: [.font: letra, .paragraphStyle: p, .foregroundColor: NSColor(l.clase == .tramo ? Tono.t3 : Tono.texto)]))
        }
        t.textStorage?.setAttributedString(texto)
        t.needsDisplay = true; s.tile()
        t.scroll(.zero)
    }

    /// Que el texto ocupe al menos lo que se ve, para que los fondos lleguen hasta el borde.
    private final class Marco: NSScrollView {
        override func tile() {
            super.tile()
            guard let t = documentView as? NSTextView else { return }
            t.minSize = contentSize
            let quiere = NSSize(width: max(t.frame.width, contentSize.width), height: max(t.frame.height, contentSize.height))
            if quiere != t.frame.size { t.setFrameSize(quiere) }
        }
    }
    private final class Lineas: NSTextView {
        var lineas: [LineaDiff] = []
        var marcas = false
        override func draw(_ zona: NSRect) {
            let alto = VisorLineas.alto, arriba = textContainerInset.height
            let desde = max(0, Int((zona.minY - arriba) / alto)), hasta = min(lineas.count, Int((zona.maxY - arriba) / alto) + 1)
            let letra = NSFont.monospacedDigitSystemFont(ofSize: 11, weight: .regular)
            if desde < hasta {
                for n in desde..<hasta {
                    let l = lineas[n], y = arriba + CGFloat(n) * alto
                    let fondo: Color? = switch l.clase { case .mas: Tono.bien.opacity(0.09); case .menos: Tono.error.opacity(0.09); case .tramo: Tono.s1; case .igual: nil }
                    if let fondo { NSColor(fondo).setFill(); NSRect(x: 0, y: y, width: bounds.width, height: alto).fill(using: .sourceOver) }
                    if let numero = l.numero {
                        let t = NSAttributedString(string: "\(numero)", attributes: [.font: letra, .foregroundColor: NSColor(Tono.t3)])
                        t.draw(at: NSPoint(x: (marcas ? 34 : 46) - t.size().width, y: y + 3))
                    }
                    if marcas, l.clase == .mas || l.clase == .menos { NSAttributedString(string: l.clase == .mas ? "+" : "−", attributes: [.font: letra, .foregroundColor: NSColor(l.clase == .mas ? Tono.bien : Tono.error)]).draw(at: NSPoint(x: 44, y: y + 3)) }
                }
            }
            super.draw(zona)
        }
    }
}
