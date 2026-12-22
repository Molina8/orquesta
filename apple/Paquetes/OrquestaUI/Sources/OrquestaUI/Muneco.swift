import OrquestaKit
import SwiftUI

// Los muñecos de los bots, con los dibujos de web/src/munecos.ts. Cada estado se reconoce por su pose.

private struct Forma {
    let cuerpo: Path
    let ojos: [CGPoint]
    var detras: Path? = nil, detrasRelleno = false, teclas = false
}
@MainActor private let formas: [String: Forma] = [
    "timbal": Forma(cuerpo: Path(ellipseIn: CGRect(x: 12, y: 27, width: 76, height: 62)), ojos: [CGPoint(x: 40, y: 56), CGPoint(x: 60, y: 56)]),
    "corchea": Forma(cuerpo: Path(ellipseIn: CGRect(x: 12, y: 36, width: 68, height: 54)), ojos: [CGPoint(x: 36, y: 61), CGPoint(x: 55, y: 61)], detras: camino(leerTrazo("M71 54 C72 40 72 26 74 12 C86 18 90 28 82 38"))),
    "piano": Forma(cuerpo: Path(roundedRect: CGRect(x: 14, y: 24, width: 72, height: 62), cornerRadius: 22), ojos: [CGPoint(x: 40, y: 50), CGPoint(x: 60, y: 50)], teclas: true),
    "campana": Forma(cuerpo: camino(leerTrazo("M50 13 C31 13 25 33 25 51 C25 63 20 69 15.5 75 C12 79.5 14 84 19.5 84 L80.5 84 C86 84 88 79.5 84.5 75 C80 69 75 63 75 51 C75 33 69 13 50 13 Z")), ojos: [CGPoint(x: 41, y: 49), CGPoint(x: 59, y: 49)], detras: Path(ellipseIn: CGRect(x: 43.5, y: 80.5, width: 13, height: 13)), detrasRelleno: true),
    "triangulo": Forma(cuerpo: camino(leerTrazo("M50 14 C56 14 60 18 63 24 L86 70 C90 80 84 88 74 88 L26 88 C16 88 10 80 14 70 L37 24 C40 18 44 14 50 14 Z")), ojos: [CGPoint(x: 42, y: 64), CGPoint(x: 58, y: 64)]),
]
private let paletas: [String: [UInt32]] = ["ambar": [0xFFD9A0, 0xF5A524, 0xB96708], "lila": [0xE0D2FF, 0x9D7CF5, 0x5E3CC4], "menta": [0xC6F7DC, 0x3FD28A, 0x178A52], "azul": [0xC9DCFF, 0x5B8DEF, 0x2853B5], "coral": [0xFFCFC6, 0xF2735F, 0xB33D2A]]

public struct Muneco: View {
    let forma, color: String, pose: Pose, lado: CGFloat
    public init(_ b: Bot, pose: Pose, lado: CGFloat) { forma = b.forma; color = b.color; self.pose = pose; self.lado = lado }
    public var body: some View {
        let f = formas[forma] ?? formas["timbal"]!, c = (paletas[color] ?? paletas["ambar"]!).map { Color(hex: $0) }, tinta = Color(hex: 0x16171B)
        Canvas { ctx, tam in
            ctx.scaleBy(x: tam.width / 100, y: tam.height / 100)
            ctx.fill(Path(ellipseIn: CGRect(x: 23, y: 91.6, width: 54, height: 6.8)), with: .color(.black.opacity(0.22)))
            if let d = f.detras { if f.detrasRelleno { ctx.fill(d, with: .color(c[2])) } else { ctx.stroke(d, with: .color(c[2]), style: StrokeStyle(lineWidth: 6, lineCap: .round, lineJoin: .round)) } }
            let r = f.cuerpo.boundingRect, lado = (r.width + r.height) / 2
            func en(_ x: Double, _ y: Double) -> CGPoint { CGPoint(x: r.minX + r.width * x, y: r.minY + r.height * y) }
            ctx.fill(f.cuerpo, with: .radialGradient(Gradient(stops: [.init(color: c[0], location: 0), .init(color: c[1], location: 0.55), .init(color: c[2], location: 1)]), center: en(0.34, 0.28), startRadius: 0, endRadius: lado * 0.8))
            ctx.stroke(f.cuerpo, with: .color(c[2].opacity(0.55)), style: StrokeStyle(lineWidth: 1.6, lineJoin: .round))
            ctx.fill(f.cuerpo, with: .radialGradient(Gradient(colors: [.white.opacity(0.55), .white.opacity(0)]), center: en(0.32, 0.22), startRadius: 0, endRadius: lado * 0.42))
            if f.teclas { for x in [31, 46.5, 62] { ctx.fill(Path(roundedRect: CGRect(x: x, y: 74, width: 7, height: 8), cornerRadius: 2), with: .color(.black.opacity(0.28))) } }
            let a = f.ojos[0], b = f.ojos[1]
            if pose == .listo || pose == .necesita {
                for x in [a.x - 7, b.x + 7] { ctx.fill(Path(ellipseIn: CGRect(x: x - 4.5, y: a.y + 6.4, width: 9, height: 5.2)), with: .color(Color(hex: 0xFF7A9A).opacity(0.35))) }
            }
            for o in f.ojos {
                var ojo = ctx; ojo.translateBy(x: o.x, y: o.y)
                switch pose {
                case .reposo, .necesita:
                    ojo.fill(Path(roundedRect: CGRect(x: -3.6, y: -5.6, width: 7.2, height: 11.2), cornerRadius: 3.6), with: .color(tinta))
                    ojo.fill(Path(ellipseIn: CGRect(x: -2.5, y: -4.1, width: 2.6, height: 2.6)), with: .color(.white.opacity(0.9)))
                case .trabaja: ojo.fill(Path(roundedRect: CGRect(x: -2.1, y: -1.1, width: 7.2, height: 8), cornerRadius: 3.6), with: .color(tinta))
                case .listo: ojo.stroke(camino(leerTrazo("M-4.6 1.6 Q0 -4.4 4.6 1.6")), with: .color(tinta), style: StrokeStyle(lineWidth: 2.6, lineCap: .round))
                case .falla: ojo.stroke(camino(leerTrazo("M-3.4 -3.4 L3.4 3.4 M3.4 -3.4 L-3.4 3.4")), with: .color(tinta), style: StrokeStyle(lineWidth: 2.4, lineCap: .round))
                }
            }
            if pose == .necesita { ctx.fill(Path(ellipseIn: CGRect(x: (a.x + b.x) / 2 - 2.4, y: a.y + 8.2, width: 4.8, height: 5.6)), with: .color(tinta)) }
            if pose == .trabaja {
                for i in 0..<2 {
                    var nota = ctx; nota.translateBy(x: 80 + Double(i) * 8, y: 30 - Double(i) * 6)
                    nota.stroke(camino(leerTrazo("M3 -1 V-12")), with: .color(Tono.t2), lineWidth: 1.6)
                    nota.rotate(by: .degrees(-20)); nota.fill(Path(ellipseIn: CGRect(x: -3.4, y: -2.6, width: 6.8, height: 5.2)), with: .color(Tono.t2))
                }
            }
        }.frame(width: lado, height: lado).accessibilityHidden(true)
    }
}
