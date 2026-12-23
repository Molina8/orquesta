import Foundation
import Markdown

// El Markdown del chat, reducido a lo que se pinta. Sin interfaz: así se prueba en cualquier máquina.

public enum Estilo: Sendable { case negrita, cursiva, codigo, tachado }
public struct Trozo: Hashable, Sendable {
    public let texto: String
    public let estilos: Set<Estilo>
    public let enlace: String?
    public init(_ texto: String, _ estilos: Set<Estilo> = [], enlace: String? = nil) { self.texto = texto; self.estilos = estilos; self.enlace = enlace }
}
public enum Lado: Sendable { case izquierda, centro, derecha }
public struct Lista: Hashable, Sendable {
    public struct Punto: Hashable, Sendable { public let hecho: Bool?; public let bloques: [BloqueMD] }
    /// Número del primer punto; nil si lleva viñetas.
    public let desde: Int?
    public let puntos: [Punto]
}
public indirect enum BloqueMD: Hashable, Sendable {
    case titulo(Int, [Trozo]), parrafo([Trozo]), lista(Lista), cita([BloqueMD]), codigo(String, String), tabla([[Trozo]], [[[Trozo]]], [Lado]), linea
    public var clase: String { switch self { case .titulo: "titulo"; case .parrafo: "parrafo"; case .lista: "lista"; case .cita: "cita"; case .codigo: "codigo"; case .tabla: "tabla"; case .linea: "linea" } }
}

public func leerMarkdown(_ t: String) -> [BloqueMD] { Document(parsing: t).children.compactMap(bloque) }

private func bloque(_ m: any Markup) -> BloqueMD? {
    switch m {
    case let x as Heading: return .titulo(x.level, trozos(x))
    case let x as Paragraph: return .parrafo(trozos(x))
    case let x as UnorderedList: return .lista(Lista(desde: nil, puntos: x.listItems.map(punto)))
    case let x as OrderedList: return .lista(Lista(desde: Int(x.startIndex), puntos: x.listItems.map(punto)))
    case let x as BlockQuote: return .cita(x.children.compactMap(bloque))
    case let x as CodeBlock: return .codigo(x.language ?? "", x.code.hasSuffix("\n") ? String(x.code.dropLast()) : x.code)
    case let x as Table:
        let n = x.head.childCount
        let lados = (0..<n).map { i -> Lado in switch x.columnAlignments.indices.contains(i) ? x.columnAlignments[i] : nil { case .center: .centro; case .right: .derecha; default: .izquierda } }
        return .tabla(x.head.cells.map { trozos($0) }, x.body.rows.map { $0.cells.map { trozos($0) } }, lados)
    case is ThematicBreak: return .linea
    case let x as HTMLBlock: return .parrafo([Trozo(x.rawHTML.trimmingCharacters(in: .whitespacesAndNewlines))]) // nunca se interpreta
    default: let t = m.format(); return t.isEmpty ? nil : .parrafo([Trozo(t)])
    }
}
private func punto(_ i: ListItem) -> Lista.Punto { .init(hecho: i.checkbox.map { $0 == .checked }, bloques: i.children.compactMap(bloque)) }

private func trozos(_ m: any Markup, _ estilos: Set<Estilo> = [], _ enlace: String? = nil) -> [Trozo] {
    var r: [Trozo] = []
    func pon(_ t: String, _ e: Set<Estilo>) {
        if let u = r.last, u.estilos == e, u.enlace == enlace { r[r.count - 1] = Trozo(u.texto + t, e, enlace: enlace) } else { r.append(Trozo(t, e, enlace: enlace)) }
    }
    for h in m.children {
        switch h {
        case let x as Markdown.Text: pon(x.string, estilos)
        case let x as InlineCode: pon(x.code, estilos.union([.codigo]))
        case is SoftBreak, is LineBreak: pon("\n", estilos)
        case let x as InlineHTML: pon(x.rawHTML, estilos)
        case is Strong: r += trozos(h, estilos.union([.negrita]), enlace)
        case is Emphasis: r += trozos(h, estilos.union([.cursiva]), enlace)
        case is Strikethrough: r += trozos(h, estilos.union([.tachado]), enlace)
        case let x as Link: r += trozos(h, estilos, x.destination ?? enlace)
        case let x as Image: r += trozos(h, estilos, x.source ?? enlace) // como enlace: abrir un chat no debe llamar a otras webs
        default: r += trozos(h, estilos, enlace)
        }
    }
    return r
}

/// Cierra lo que deja abierto un texto a medio escribir y quita las marcas que aún no tienen nada dentro (web/src/borrador.ts).
public func cerrarMarkdown(_ entero: String) -> String {
    let t = entero.replacing(#/(^|\n)[ \t]*(?:[-*+]|\d+[.)]|#{1,6}|>)[ \t]*$/#) { String($0.1) }
    let vallas = t.components(separatedBy: "\n").count { $0.prefixMatch(of: #/[ \t]{0,3}(?:```|~~~)/#) != nil }
    if vallas % 2 == 1 { return t + (t.hasSuffix("\n") ? "" : "\n") + "```" }
    // Solo el último párrafo: la negrita o el código no cruzan una línea en blanco.
    let corte = t.range(of: "\n\n", options: .backwards)?.upperBound ?? t.startIndex
    var p = String(t[corte...]), cola = ""
    while let c = p.last, c.isWhitespace { cola = String(c) + cola; p.removeLast() }
    // Enlaces e imágenes a medias: se ve el texto, nunca una dirección cortada.
    p.replace(#/!\[[^\]\n]*(?:\]\([^)\s]*)?$/#, with: "")
    p.replace(#/\[([^\]\n]*)\]\([^)\s]*$/#) { String($0.1) }
    p.replace(#/\[([^\]\n]*)$/#) { String($0.1) }
    let sinCodigo = p.replacing(#/`[^`]*`/#, with: "").replacing(#/`[^`]*$/#, with: "")
    var cierre = p.count { $0 == "`" } % 2 == 1 ? "`" : ""
    for m in ["~~", "**"] where sinCodigo.components(separatedBy: m).count % 2 == 0 {
        if p.hasSuffix(m) { p.removeLast(m.count) } else { cierre += m }
    }
    return String(t[..<corte]) + p + cierre + cola
}
