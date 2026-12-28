import OrquestaKit
import SwiftUI

/// El Markdown del chat. No carga nada de internet: las imágenes de fuera salen como enlaces.
public struct MarkdownVista: View, Equatable {
    let texto: String
    /// Aún se está escribiendo: se cierra lo que queda a medias.
    let vivo: Bool
    public init(_ texto: String, vivo: Bool = false) { self.texto = texto; self.vivo = vivo }
    public var body: some View { BloquesMD(bloques: leerMarkdown(vivo ? cerrarMarkdown(texto) : texto)).font(Letra.chat).textSelection(.enabled) }
}

private struct BloquesMD: View {
    let bloques: [BloqueMD]
    var hueco: CGFloat = 11
    var body: some View {
        VStack(alignment: .leading, spacing: hueco) { ForEach(Array(bloques.enumerated()), id: \.offset) { BloqueVistaMD(bloque: $1) } }.frame(maxWidth: .infinity, alignment: .leading)
    }
}
private struct BloqueVistaMD: View {
    let bloque: BloqueMD
    var body: some View {
        switch bloque {
        case .titulo(let n, let t): Text(conEstilo(t)).font(n == 1 ? Letra.titulo : n == 2 ? Letra.chat.weight(.bold) : Letra.chat.weight(.semibold)).foregroundStyle(Tono.fuerte).padding(.top, 4).accessibilityAddTraits(.isHeader)
        case .parrafo(let t): Text(conEstilo(t)).lineSpacing(Letra.interlinea)
        case .lista(let l):
            VStack(alignment: .leading, spacing: 5) {
                ForEach(Array(l.puntos.enumerated()), id: \.offset) { n, p in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        if let hecho = p.hecho { Image(systemName: hecho ? "checkmark.square" : "square").foregroundStyle(Tono.t2).accessibilityLabel(hecho ? "Hecho" : "Por hacer") }
                        else { Text(l.desde.map { "\($0 + n)." } ?? "•").foregroundStyle(Tono.t3).monospacedDigit() }
                        BloquesMD(bloques: p.bloques, hueco: 5)
                    }
                }
            }.padding(.leading, 4)
        case .cita(let b): BloquesMD(bloques: b).foregroundStyle(Tono.t2).padding(.leading, 12).overlay(alignment: .leading) { Rectangle().fill(Tono.borde2).frame(width: 2) }
        case .codigo(let lengua, let c): Codigo(lengua: lengua, codigo: c)
        case .tabla(let cab, let filas, let lados): Tabla(cabecera: cab, filas: filas, lados: lados)
        case .linea: Divider()
        }
    }
}
private struct Codigo: View {
    let lengua, codigo: String
    @State private var copiado = false
    @State private var encima = false
    var body: some View {
        ScrollView(.horizontal) { Text(codigo).font(Letra.mono).lineSpacing(2).foregroundStyle(Tono.texto).fixedSize().padding(.horizontal, 12).padding(.vertical, 11) }.scrollIndicators(.never)
            .frame(maxWidth: .infinity, alignment: .leading).background(Tono.s1, in: .rect(cornerRadius: 9)).overlay { RoundedRectangle(cornerRadius: 9).strokeBorder(Tono.borde) }
            // Como la web, sin cabecera: «Copiar» sale al pasar por encima (en el iPhone, siempre).
            .overlay(alignment: .topTrailing) {
                Button(copiado ? "Copiado" : "Copiar") { copiar(codigo); copiado = true; Task { try? await Task.sleep(for: .seconds(1.5)); copiado = false } }.buttonStyle(.plain)
                    .font(Letra.menuda).foregroundStyle(Tono.t2).padding(.horizontal, 7).padding(.vertical, 3).background(Tono.alzado, in: .rect(cornerRadius: 6)).padding(6).opacity(siempre || encima || copiado ? 1 : 0)
                    .accessibilityLabel(lengua.isEmpty ? "Copiar el código" : "Copiar el código \(lengua)")
            }
            .onHover { encima = $0 }
    }
    #if os(iOS)
    private let siempre = true
    #else
    private let siempre = false
    #endif
}
private struct Tabla: View {
    let cabecera: [[Trozo]], filas: [[[Trozo]]], lados: [Lado]
    var body: some View {
        // Si no cabe, se desplaza de lado.
        ScrollView(.horizontal) { Rejilla(cabecera: cabecera, filas: filas, lados: lados) }.scrollIndicators(.never).scrollBounceBehavior(.basedOnSize, axes: .horizontal)
    }
}
struct Rejilla: View {
    let cabecera: [[Trozo]], filas: [[[Trozo]]], lados: [Lado]
    private func celda(_ t: [Trozo], _ n: Int) -> some View {
        let l: HorizontalAlignment = switch lados.indices.contains(n) ? lados[n] : .izquierda { case .izquierda: .leading; case .centro: .center; case .derecha: .trailing }
        return AnchoTope(tope: 320) { Text(conEstilo(t)).multilineTextAlignment(l == .trailing ? .trailing : l == .center ? .center : .leading) }.padding(.horizontal, 10).padding(.vertical, 6)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: Alignment(horizontal: l, vertical: .top)).overlay { Rectangle().strokeBorder(Tono.borde2, lineWidth: 0.5) }.gridColumnAlignment(l)
    }
    var body: some View {
        Grid(alignment: .topLeading, horizontalSpacing: 0, verticalSpacing: 0) {
            GridRow { ForEach(Array(cabecera.enumerated()), id: \.offset) { celda($1, $0).background(Tono.s1) } }.fontWeight(.semibold)
            ForEach(Array(filas.enumerated()), id: \.offset) { _, f in GridRow { ForEach(Array(f.enumerated()), id: \.offset) { celda($1, $0) } } }
        }.font(Letra.boton).overlay { Rectangle().strokeBorder(Tono.borde2, lineWidth: 0.5) }
    }
}
/// Un texto a lo ancho hasta un tope; si no cabe, parte línea. Mide el alto con el ancho que tendrá de verdad: con
/// `frame(maxWidth:)`, dentro de un desplazamiento horizontal contaba una sola línea y las filas se pisaban.
private struct AnchoTope: Layout {
    let tope: CGFloat
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard let v = subviews.first else { return .zero }
        let ancho = min(tope, v.sizeThatFits(.unspecified).width.rounded(.up))
        return CGSize(width: ancho, height: v.sizeThatFits(ProposedViewSize(width: ancho, height: nil)).height)
    }
    func placeSubviews(in b: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(at: b.origin, proposal: ProposedViewSize(width: b.width, height: nil))
    }
}

func conEstilo(_ t: [Trozo]) -> AttributedString {
    t.reduce(into: AttributedString()) { r, x in
        var a = AttributedString(x.texto), i: InlinePresentationIntent = []
        if x.estilos.contains(.negrita) { i.insert(.stronglyEmphasized) }
        if x.estilos.contains(.cursiva) { i.insert(.emphasized) }
        if x.estilos.contains(.tachado) { i.insert(.strikethrough) }
        if x.estilos.contains(.codigo) { i.insert(.code); a.backgroundColor = Tono.codigoFondo; a.foregroundColor = Tono.codigo }
        if !i.isEmpty { a.inlinePresentationIntent = i }
        if let e = x.enlace, let u = URL(string: e) { a.link = u; a.foregroundColor = Tono.trabajo }
        r += a
    }
}

@MainActor public func copiar(_ t: String) {
    #if canImport(UIKit)
    UIPasteboard.general.string = t
    #else
    NSPasteboard.general.clearContents(); NSPasteboard.general.setString(t, forType: .string)
    #endif
}
