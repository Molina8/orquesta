import OrquestaKit
import SwiftUI

/// Los colores de web/src/styles.css, en oscuro y en claro.
public enum Tono {
    public static let fondo = Color(0x0E1015, 0xFAFAF9), lateral = Color(0x0B0D11, 0xF2F2F0), panel = Color(0x0C0E12, 0xF5F5F3), alzado = Color(0x16181D, 0xFFFFFF)
    /// Superficies, de más suave a más marcada.
    public static let s1 = velo(0.035, 0.028), s2 = velo(0.065, 0.05), s3 = velo(0.10, 0.085)
    public static let borde = velo(0.065, 0.07), borde2 = velo(0.11, 0.12)
    public static let texto = Color(0xE7E8EA, 0x1B1D21), fuerte = Color(0xFFFFFF, 0x000000), t2 = Color(0x8B9099, 0x6A6F78), t3 = Color(0x5B6069, 0xA1A5AC)
    public static let codigo = Color(0xD3D6DB, 0x2C3036), codigoFondo = velo(0.07, 0.05)
    public static let bien = Color(0x74B58C, 0x2F7D4F), error = Color(0xE5626F, 0xC8364F), aviso = Color(0xE0AE55, 0xA8740C), trabajo = Color(0x7FA3DE, 0x3565BF), cola = Color(0x8C97AB, 0x66718A)
    public static let avisoFondo = Color(0xF5B544, 0xC98A0B).opacity(0.07), avisoBorde = Color(0xF5B544, 0xC98A0B).opacity(0.32)

    static func velo(_ oscuro: Double, _ claro: Double) -> Color { Color(0xFFFFFF, 0x000000, oscuro, claro) }
    /// Por el nombre que usa OrquestaKit para los modos de permisos.
    public static func llamado(_ n: String) -> Color { switch n { case "aviso": aviso; case "trabajo": trabajo; case "cola": cola; case "bien": bien; case "error": error; default: t2 } }
    public static func punto(_ p: Punto) -> Color {
        switch p { case .trabaja: Color(0xE3B64B, 0xC99400); case .pregunta: Color(0x5C92EE, 0x2F6FE4); case .listo: Color(0x62B582, 0x2F8F57); case .falla: error; case .cola: t3 }
    }
    /// Los colores que se pueden elegir para un proyecto.
    public static func proyecto(_ n: String) -> Color {
        let c: UInt32 = ["coral": 0xD97757, "amber": 0xDDAE5A, "green": 0x74B58C, "teal": 0x62B0A8, "blue": 0x7FA3DE, "violet": 0x9C92CC, "pink": 0xD2708F][n] ?? 0x8B9099
        return Color(c, c)
    }
    public static func agente(_ a: String) -> Color { switch a { case "claude": Color(0xD97757, 0xC9623F); case "antigravity": Color(0x3186FF, 0x3186FF); case "codex": Color(0x7A9DFF, 0x5B7FE8); default: t2 } }
}

extension Color {
    /// Un color para el tema oscuro y otro para el claro.
    init(_ oscuro: UInt32, _ claro: UInt32, _ alfaOscuro: Double = 1, _ alfaClaro: Double = 1) {
        #if canImport(UIKit)
        self.init(uiColor: UIColor { t in t.userInterfaceStyle == .dark ? UIColor(Color(hex: oscuro, alfaOscuro)) : UIColor(Color(hex: claro, alfaClaro)) })
        #else
        self.init(nsColor: NSColor(name: nil) { a in a.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(Color(hex: oscuro, alfaOscuro)) : NSColor(Color(hex: claro, alfaClaro)) })
        #endif
    }
    init(hex: UInt32, _ alfa: Double = 1) { self.init(.sRGB, red: Double(hex >> 16 & 255) / 255, green: Double(hex >> 8 & 255) / 255, blue: Double(hex & 255) / 255, opacity: alfa) }
}

/// Cuánto se amplía todo en el Mac con ⌘+ y ⌘−, como en un navegador. Se recuerda. En el iPhone manda el tamaño de texto de Ajustes.
@Observable public final class Aumento: @unchecked Sendable {
    public static let actual = Aumento()
    public static let minimo = 0.8, maximo = 1.5
    private static let clave = "aumento"
    @ObservationIgnored private let guardado: UserDefaults
    public private(set) var escala: Double
    init(_ guardado: UserDefaults = .standard) {
        self.guardado = guardado
        #if os(macOS)
        let g = guardado.double(forKey: Self.clave)
        escala = g == 0 ? 1 : min(Self.maximo, max(Self.minimo, g))
        #else
        escala = 1
        #endif
    }
    public func acercar() { poner(escala + 0.1) }
    public func alejar() { poner(escala - 0.1) }
    public func normal() { poner(1) }
    private func poner(_ e: Double) {
        escala = min(Self.maximo, max(Self.minimo, (e * 10).rounded() / 10))
        guardado.set(escala, forKey: Self.clave)
    }
}

/// Tamaños de letra: en el iPhone siguen el tamaño de texto que hayas elegido en Ajustes; en el Mac son los de la web, por lo ampliada que esté.
public enum Letra {
    #if os(macOS)
    public static var chat: Font { de(15) }
    public static var fila: Font { de(13) }
    public static var nota: Font { de(11.5) }
    public static var menuda: Font { de(11) }
    public static var boton: Font { de(13.5) }
    public static var mono: Font { .system(size: 12.5 * Aumento.actual.escala, design: .monospaced) }
    public static var titulo: Font { de(17, .semibold) }
    /// Lo que se separan las líneas de un párrafo.
    public static var interlinea: CGFloat { 5 * Aumento.actual.escala }
    #else
    public static let chat = Font.callout, fila = Font.callout, nota = Font.footnote, menuda = Font.caption, boton = Font.subheadline, mono = Font.footnote.monospaced()
    public static let titulo = Font.title3.weight(.semibold)
    public static let interlinea: CGFloat = 3
    #endif
    /// Un tamaño suelto que también se amplía.
    public static func de(_ puntos: CGFloat, _ peso: Font.Weight = .regular) -> Font { .system(size: puntos * Aumento.actual.escala, weight: peso) }
}
/// Medidas de la ventana en la web (--side-w y .titlebar).
public var anchoLateral: CGFloat { 284 * Aumento.actual.escala }
/// Ancho de la columna del chat, como en la web.
public var anchoColumna: CGFloat { 700 * Aumento.actual.escala }
