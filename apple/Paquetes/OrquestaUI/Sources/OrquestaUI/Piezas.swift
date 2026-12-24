import SwiftUI

/// Los botones de la web: normal, principal (tinta sobre fondo) y de negar (en rojo).
public struct Boton: ButtonStyle {
    public enum Clase { case normal, principal, negar }
    let clase: Clase
    @Environment(\.isEnabled) private var activo
    public init(_ c: Clase = .normal) { clase = c }
    public func makeBody(configuration c: Configuration) -> some View {
        c.label.font(Letra.boton.weight(.medium)).foregroundStyle(clase == .principal ? Tono.fondo : clase == .negar ? Tono.error : Tono.texto)
            .padding(.horizontal, 14).padding(.vertical, 7)
            #if os(iOS)
            .frame(minHeight: 40)
            #endif
            .background(clase == .principal ? Tono.texto : c.isPressed ? Tono.s3 : Tono.s2, in: .rect(cornerRadius: 8))
            .overlay { if clase != .principal { RoundedRectangle(cornerRadius: 8).strokeBorder(Tono.borde) } }
            .opacity(!activo ? 0.5 : clase == .principal && c.isPressed ? 0.85 : 1).contentShape(.rect)
    }
}
/// Una fila que se pulsa entera, sin adornos hasta que se toca.
public struct Fila: ButtonStyle {
    let elegida: Bool
    @State private var encima = false
    public init(elegida: Bool = false) { self.elegida = elegida }
    public func makeBody(configuration c: Configuration) -> some View {
        c.label.frame(maxWidth: .infinity, alignment: .leading).background(elegida ? Tono.s2 : c.isPressed || encima ? Tono.s1 : .clear, in: .rect(cornerRadius: 7)).contentShape(.rect).onHover { encima = $0 }
    }
}
/// Un botón pequeño de barra (`.tb-btn` y `.chip` de la web): sin fondo hasta que pasas por encima.
public struct Suave: ViewModifier {
    let marcado: Bool, lado: CGFloat?
    @State private var encima = false
    public init(marcado: Bool = false, lado: CGFloat? = nil) { self.marcado = marcado; self.lado = lado }
    public func body(content: Content) -> some View {
        content.padding(.horizontal, lado == nil ? 8 : 0).frame(width: lado, height: lado ?? 28).background(marcado ? Tono.s2 : encima ? Tono.s1 : .clear, in: .rect(cornerRadius: 8)).contentShape(.rect).onHover { encima = $0 }
    }
}
extension View { public func suave(marcado: Bool = false, lado: CGFloat? = nil) -> some View { modifier(Suave(marcado: marcado, lado: lado)) } }

/// Cuánto contexto lleva gastado (`.ring`).
public struct Anillo: View {
    let parte: Double, color: Color
    public init(_ porcentaje: Double, _ color: Color = Tono.t2) { parte = min(1, max(0, porcentaje / 100)); self.color = color }
    public var body: some View {
        Circle().stroke(Tono.s3, lineWidth: 2.4).overlay { Circle().trim(from: 0, to: parte).stroke(color, lineWidth: 2.4).rotationEffect(.degrees(-90)) }.frame(width: 9.6, height: 9.6).padding(1.2).accessibilityHidden(true)
    }
}

/// La tarjeta de lo que espera tu respuesta.
public struct Tarjeta<C: View>: View {
    let icono, titulo, nota: String
    let contenido: C
    public init(_ icono: String, _ titulo: String, _ nota: String = "", @ViewBuilder _ c: () -> C) { self.icono = icono; self.titulo = titulo; self.nota = nota; contenido = c() }
    public var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            HStack(spacing: 7) { Icono(icono); Text(titulo).fontWeight(.semibold); Text(nota).foregroundStyle(Tono.t2).lineLimit(1) }.font(Letra.nota).foregroundStyle(Tono.aviso)
            contenido
        }
        .padding(.horizontal, 15).padding(.vertical, 13).frame(maxWidth: .infinity, alignment: .leading)
        .background(Tono.avisoFondo, in: .rect(cornerRadius: 11)).overlay { RoundedRectangle(cornerRadius: 11).strokeBorder(Tono.avisoBorde) }
    }
}
/// Un campo de texto con el aspecto de la web.
public struct Campo: ViewModifier {
    public func body(content: Content) -> some View {
        content.textFieldStyle(.plain).font(Letra.chat).padding(.horizontal, 12).padding(.vertical, 9).background(Tono.s2, in: .rect(cornerRadius: 9)).overlay { RoundedRectangle(cornerRadius: 9).strokeBorder(Tono.borde) }
    }
}
extension View { public func campo() -> some View { modifier(Campo()) } }

/// Coloca sus hijos en filas, pasando a la siguiente cuando no caben (botones con el texto grande).
public struct EnFilas: Layout {
    let hueco: CGFloat
    public init(hueco: CGFloat = 8) { self.hueco = hueco }
    private func colocar(_ ancho: CGFloat, _ hijos: Subviews) -> (CGSize, [CGPoint]) {
        var x: CGFloat = 0, y: CGFloat = 0, alto: CGFloat = 0, maximo: CGFloat = 0, sitios: [CGPoint] = []
        for h in hijos {
            let t = h.sizeThatFits(.unspecified)
            if x > 0, x + t.width > ancho { x = 0; y += alto + hueco; alto = 0 }
            sitios.append(CGPoint(x: x, y: y)); x += t.width + hueco; alto = max(alto, t.height); maximo = max(maximo, x - hueco)
        }
        return (CGSize(width: maximo, height: y + alto), sitios)
    }
    public func sizeThatFits(proposal p: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize { colocar(p.width ?? .infinity, subviews).0 }
    public func placeSubviews(in b: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for (h, p) in zip(subviews, colocar(b.width, subviews).1) { h.place(at: CGPoint(x: b.minX + p.x, y: b.minY + p.y), proposal: .unspecified) }
    }
}

/// El alto de su contenido, hasta un tope. (`frame(maxHeight:)` no vale: ocupa el tope siempre que haya sitio.)
public struct ConTope: ViewModifier {
    let alto: CGFloat
    public init(alto: CGFloat) { self.alto = alto }
    public func body(content: Content) -> some View { Tope(alto: alto) { content }.clipped() }
    private struct Tope: Layout {
        let alto: CGFloat
        func sizeThatFits(proposal p: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
            guard let t = subviews.first?.sizeThatFits(ProposedViewSize(width: p.width, height: nil)) else { return .zero }
            return CGSize(width: t.width, height: min(t.height, alto))
        }
        func placeSubviews(in b: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) { subviews.first?.place(at: b.origin, proposal: ProposedViewSize(width: b.width, height: nil)) }
    }
}

/// Elegir entre dos o tres cosas, a todo el ancho: el del sistema en el iPhone y uno neutro, como el de la web, en el Mac.
public struct Selector<V: Hashable>: View {
    let titulo: String, opciones: [(V, String)], estirado: Bool
    @Binding var valor: V
    public init(_ titulo: String, _ valor: Binding<V>, _ opciones: [(V, String)], estirado: Bool = true) { self.titulo = titulo; _valor = valor; self.opciones = opciones; self.estirado = estirado }
    public var body: some View {
        #if os(iOS)
        Picker(titulo, selection: $valor) { ForEach(opciones, id: \.0) { Text($0.1).tag($0.0) } }.pickerStyle(.segmented).labelsHidden()
        #else
        HStack(spacing: 2) {
            ForEach(opciones, id: \.0) { v, t in
                Button { valor = v } label: { Text(t).lineLimit(1).fixedSize().font(.system(size: 12.5, weight: v == valor ? .medium : .regular)).foregroundStyle(v == valor ? Tono.texto : Tono.t2).frame(maxWidth: estirado ? .infinity : nil).padding(.horizontal, 9).padding(.vertical, 5).background(v == valor ? Tono.s3 : .clear, in: .rect(cornerRadius: 6)).contentShape(.rect) }
                    .buttonStyle(.plain).accessibilityAddTraits(v == valor ? .isSelected : [])
            }
        }.padding(2).background(Tono.s1, in: .rect(cornerRadius: 8)).overlay { RoundedRectangle(cornerRadius: 8).strokeBorder(Tono.borde) }.accessibilityElement(children: .contain).accessibilityLabel(titulo)
        #endif
    }
}
