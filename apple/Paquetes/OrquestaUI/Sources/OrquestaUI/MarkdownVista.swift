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
        case .parrafo(let t): Text(conEstilo(t)).lineSpacing(3)
        case .lista(let l):
            VStack(alignment: .leading, spacing: 5) {
                ForEach(Array(l.puntos.enumerated()), id: \.offset) { n, p in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        if let hecho = p.hecho { Image(systemName: hecho ? "checkmark.square" : "square").foregroundStyle(Tono.t2).accessibilityLabel(hecho ? "Hecho" : "Por hacer") }
                        else { Text(l.desde.map { "\($0 + n)." } ?? "•").foregroundStyle(Tono.t2).monospacedDigit() }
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
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text(lengua.isEmpty ? "texto" : lengua)
                Spacer()
                Button(copiado ? "Copiado" : "Copiar") { copiar(codigo); copiado = true; Task { try? await Task.sleep(for: .seconds(1.5)); copiado = false } }.buttonStyle(.plain)
            }.font(Letra.menuda).foregroundStyle(Tono.t2).padding(.horizontal, 12).padding(.vertical, 7)
            ScrollView(.horizontal) { Text(codigo).font(Letra.mono).foregroundStyle(Tono.codigo).fixedSize().padding([.horizontal, .bottom], 12) }.scrollIndicators(.never)
        }.background(Tono.s1, in: .rect(cornerRadius: 9)).overlay { RoundedRectangle(cornerRadius: 9).strokeBorder(Tono.borde) }
    }
}
private struct Tabla: View {
    let cabecera: [[Trozo]], filas: [[[Trozo]]], lados: [Lado]
    private func celda(_ t: [Trozo], _ n: Int) -> some View {
        let l: HorizontalAlignment = switch lados.indices.contains(n) ? lados[n] : .izquierda { case .izquierda: .leading; case .centro: .center; case .derecha: .trailing }
        // Las celdas largas parten línea; la tabla se desplaza de lado si no cabe.
        return Text(conEstilo(t)).frame(maxWidth: 320, alignment: Alignment(horizontal: l, vertical: .top)).fixedSize(horizontal: false, vertical: true).gridColumnAlignment(l)
    }
    var body: some View {
        ScrollView(.horizontal) {
            Grid(alignment: .topLeading, horizontalSpacing: 18, verticalSpacing: 7) {
                GridRow { ForEach(Array(cabecera.enumerated()), id: \.offset) { celda($1, $0) } }.fontWeight(.semibold)
                ForEach(Array(filas.enumerated()), id: \.offset) { _, f in
                    Divider().gridCellUnsizedAxes(.horizontal)
                    GridRow { ForEach(Array(f.enumerated()), id: \.offset) { celda($1, $0) } }
                }
            }.font(Letra.boton).padding(.vertical, 4)
        }.scrollIndicators(.never).scrollBounceBehavior(.basedOnSize, axes: .horizontal)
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
