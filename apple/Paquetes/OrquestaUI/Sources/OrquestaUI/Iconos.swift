import OrquestaKit
import SwiftUI

/// Los nombres de icono de la web (web/src/icons.tsx) con su símbolo de Apple.
public let simbolos: [String: String] = [
    "folder": "folder", "code": "chevron.left.forwardslash.chevron.right", "terminal": "terminal", "globe": "globe", "smartphone": "iphone", "server": "server.rack", "database": "cylinder",
    "cloud": "cloud", "box": "cube", "package": "shippingbox", "layers": "square.3.layers.3d", "puzzle": "puzzlepiece", "plug": "powerplug", "wrench": "wrench.adjustable", "settings": "gearshape", "flask": "flask",
    "rocket": "paperplane", "zap": "bolt", "brain": "brain", "bot": "cpu", "sparkle": "sparkles", "lock": "lock", "chart": "chart.bar", "receipt": "doc.plaintext",
    "cart": "cart", "store": "storefront", "briefcase": "briefcase", "mail": "envelope", "message": "bubble.left", "camera": "camera", "image": "photo",
    "film": "film", "music": "music.note", "headphones": "headphones", "palette": "paintpalette", "book": "book", "news": "newspaper", "school": "graduationcap",
    "timer": "timer", "calendar": "calendar", "home": "house", "lightbulb": "lightbulb", "heart": "heart", "leaf": "leaf", "cake": "birthday.cake", "pizza": "fork.knife",
    "game": "gamecontroller", "gym": "dumbbell", "car": "car", "plane": "airplane",
    "file": "doc.text", "pencil": "pencil", "search": "magnifyingglass", "list": "list.bullet", "shield": "checkmark.shield", "question": "questionmark.bubble", "clock": "clock", "pause": "pause",
    "check": "checkmark", "x": "xmark", "xc": "xmark.circle", "checkc": "checkmark.circle", "alert": "exclamationmark.triangle", "stop": "stop", "compact": "arrow.down.and.line.horizontal.and.arrow.up", "pin": "pin.fill",
    "right": "chevron.right", "down": "chevron.down", "up": "arrow.up", "arrowdown": "arrow.down", "plus": "plus", "play": "play", "archive": "archivebox", "trash": "trash", "user": "person", "batuta": "music.quarternote.3",
    "external": "arrow.up.right", "chats": "bubble.left.and.bubble.right",
]
// Los emojis que se guardaron antes como icono de un proyecto, con su equivalente.
private let emojis = ["📁": "folder", "🗂": "folder", "🎼": "music", "🎧": "headphones", "📸": "camera", "🛒": "cart", "🍰": "cake", "⏱": "timer", "🎬": "film", "🧪": "flask", "🤖": "bot", "📊": "chart", "🧾": "receipt", "💬": "message", "🎨": "palette", "🛠": "wrench", "🌐": "globe", "📱": "smartphone", "🔒": "lock", "📚": "book", "🚀": "rocket", "🧠": "brain", "🏠": "home", "💡": "lightbulb", "⚙️": "settings", "🌱": "leaf", "🍕": "pizza", "🧩": "puzzle", "✉️": "mail", "⚡": "zap", "📦": "package", "☁️": "cloud"]

public struct Icono: View {
    let nombre: String
    public init(_ nombre: String) { self.nombre = nombre }
    public var body: some View { Image(systemName: simbolos[nombre] ?? simbolos[emojis[nombre] ?? ""] ?? "folder").accessibilityHidden(true) }
}

/// Icono de proyecto: el símbolo en su color, sobre su tono suave.
public struct IconoProyecto: View {
    let icono, color: String
    @ScaledMetric private var lado: CGFloat = 20
    public init(_ p: Proyecto) { icono = p.icon; color = p.color }
    public var body: some View {
        Icono(icono).font(.system(size: lado * 0.52, weight: .medium)).foregroundStyle(Tono.proyecto(color)).frame(width: lado, height: lado)
            .background(Tono.proyecto(color).opacity(0.2), in: .rect(cornerRadius: lado * 0.27))
    }
}

/// Un dibujo SVG de lado `caja` (centrado en el origen si `centrado`).
struct FormaSVG: Shape {
    let ordenes: [OrdenTrazo]
    let caja: Double
    func path(in r: CGRect) -> Path { camino(ordenes).applying(CGAffineTransform(translationX: r.minX, y: r.minY).scaledBy(x: r.width / caja, y: r.height / caja)) }
}
func camino(_ l: [OrdenTrazo]) -> Path {
    var p = Path()
    for o in l {
        switch o {
        case .mover(let x, let y): p.move(to: CGPoint(x: x, y: y))
        case .linea(let x, let y): p.addLine(to: CGPoint(x: x, y: y))
        case .curva(let a, let b, let c, let d, let x, let y): p.addCurve(to: CGPoint(x: x, y: y), control1: CGPoint(x: a, y: b), control2: CGPoint(x: c, y: d))
        case .cerrar: p.closeSubpath()
        }
    }
    return p
}
private let trazosMarca = marcas.mapValues(leerTrazo)

/// El logotipo de un agente, de una tinta.
public struct Marca: View {
    let agente: String
    public init(_ agente: String) { self.agente = agente }
    public var body: some View { FormaSVG(ordenes: trazosMarca[agente] ?? trazosMarca["claude"]!, caja: 24).fill(style: FillStyle(eoFill: true)).accessibilityHidden(true) }
}
/// Con qué agente trabaja una sesión y, en la esquina, cómo está.
public struct IconoSesion: View {
    let agente: String, punto: Punto?, cerrada: Bool, fondo: Color
    @ScaledMetric private var lado: CGFloat
    public init(_ s: Sesion, punto: Punto?, lado: CGFloat = 24, fondo: Color = Tono.fondo) { agente = s.agent; cerrada = s.estado == .cerrada; self.punto = cerrada ? nil : punto; _lado = ScaledMetric(wrappedValue: lado); self.fondo = fondo }
    public var body: some View {
        let c = cerrada ? Tono.t3 : Tono.agente(agente)
        Marca(agente).foregroundStyle(c).frame(width: lado * 0.58, height: lado * 0.58).frame(width: lado, height: lado)
            .background(cerrada ? Tono.s1 : c.opacity(0.13), in: .rect(cornerRadius: lado * 0.29))
            .overlay(alignment: .bottomTrailing) { if let punto { PuntoEstado(punto).padding(2).background(fondo, in: .circle).offset(x: 4, y: 4) } }
    }
}

/// Amarillo si trabaja (late), azul si te necesita, verde si terminó y no lo has visto, rojo si falló, a trazos si está en pausa.
public struct PuntoEstado: View {
    let punto: Punto
    @State private var late = false
    @Environment(\.accessibilityReduceMotion) private var quieto
    public init(_ p: Punto) { punto = p }
    public var body: some View {
        Group {
            if punto == .cola { Circle().strokeBorder(Tono.t3, style: StrokeStyle(lineWidth: 1.5, dash: [2, 1.6])) }
            else { Circle().fill(Tono.punto(punto)).opacity(late && punto == .trabaja ? 0.35 : 1) }
        }
        .frame(width: 8, height: 8)
        .animation(punto == .trabaja && !quieto ? .easeInOut(duration: 0.55).repeatForever() : nil, value: late)
        .onAppear { late = !quieto }
        .accessibilityLabel(punto.texto)
    }
}

public struct Logo: View {
    public init() {}
    public var body: some View {
        Canvas { ctx, tam in
            ctx.scaleBy(x: tam.width / 1200, y: tam.height / 1200); ctx.translateBy(x: 600, y: 600)
            // Lo casi blanco se oscurece en el tema claro, como en la web.
            func tinta(_ c: UInt32) -> GraphicsContext.Shading { .color(c == 0xF4F4F2 ? Color(0xF4F4F2, 0x2A2D33) : Color(hex: c)) }
            for (d, c, tramo) in trazosLogo { let p = camino(leerTrazo(d)); ctx.stroke(tramo ? p.trimmedPath(from: 0, to: 0.42) : p, with: tinta(c), style: StrokeStyle(lineWidth: 38, lineCap: .round)) }
            for (x, y, r, c, aro) in circulosLogo {
                let p = Path(ellipseIn: CGRect(x: x - r, y: y - r, width: 2 * r, height: 2 * r))
                if aro { ctx.stroke(p, with: tinta(c), lineWidth: 34) } else { ctx.fill(p, with: tinta(c)) }
            }
        }.aspectRatio(1, contentMode: .fit).accessibilityHidden(true)
    }
}
