#if canImport(CoreGraphics)
import CoreGraphics
#endif
import Foundation

/// Cómo se reparten la ventana los chats que se ven a la vez, como los editores de Visual Studio Code: cada sitio es un chat o
/// un grupo en fila o en columna. Caben los que quieras; si no hay ancho para todos, el conjunto se desplaza.
public indirect enum Reparto: Hashable, Codable, Sendable {
    public enum Eje: String, Codable, Sendable { case fila, columna }
    public enum Lado: Sendable { case izquierda, derecha, arriba, abajo; var eje: Eje { self == .izquierda || self == .derecha ? .fila : .columna }; var antes: Bool { self == .izquierda || self == .arriba } }
    public struct Parte: Hashable, Codable, Sendable { var peso: Double; var de: Reparto }
    /// Lo que separa dos sitios vecinos: se tira de él para agrandar uno.
    public struct Borde: Equatable, Identifiable, Sendable { let camino: [Int], indice: Int; public let eje: Eje, marco: CGRect; let desde: CGFloat, medidas: [CGFloat], minimos: [CGFloat]; public var id: String { "\(camino)-\(indice)" } }
    case chat(String)
    case grupo(Eje, [Parte])

    /// Con menos, un chat se corta.
    public static let minimo = CGSize(width: 300, height: 240)
    /// Pegado al borde de la ventana, se suelta al lado de todos.
    private static let canto: CGFloat = 14

    public var ids: [String] { switch self { case .chat(let id): [id]; case .grupo(_, let l): l.flatMap(\.de.ids) } }
    public var minimo: CGSize {
        guard case .grupo(let eje, let l) = self else { return Self.minimo }
        let m = l.map(\.de.minimo)
        return eje == .fila ? CGSize(width: m.reduce(0) { $0 + $1.width }, height: m.map(\.height).max() ?? 0) : CGSize(width: m.map(\.width).max() ?? 0, height: m.reduce(0) { $0 + $1.height })
    }

    // ---------- cambiarlo ----------
    /// Pone un chat a un lado de otro, partiendo su sitio en dos; sin destino, a un lado de todos. Si ya se veía, se mueve.
    public func poniendo(_ id: String, _ lado: Lado, de otro: String?) -> Reparto {
        if id == otro { return self }
        guard let resto = quitando(id) else { return .chat(id) }
        if let otro, resto.ids.contains(otro) { return resto.partiendo(id, lado, otro).ordenado }
        let suyos: [Parte] = if case .grupo(lado.eje, let l) = resto { l } else { [Parte(peso: 1, de: resto)] }
        let nuevo = Parte(peso: suyos.reduce(0) { $0 + $1.peso } / Double(suyos.count), de: .chat(id))
        return Reparto.grupo(lado.eje, lado.antes ? [nuevo] + suyos : suyos + [nuevo]).ordenado
    }
    private func partiendo(_ id: String, _ lado: Lado, _ otro: String) -> Reparto {
        switch self {
        case .chat(otro): return .grupo(lado.eje, [Parte(peso: 0.5, de: .chat(lado.antes ? id : otro)), Parte(peso: 0.5, de: .chat(lado.antes ? otro : id))])
        case .chat: return self
        case .grupo(let eje, let l): return .grupo(eje, l.map { Parte(peso: $0.peso, de: $0.de.partiendo(id, lado, otro)) })
        }
    }
    public func quitando(_ id: String) -> Reparto? { solo { $0 != id } }
    public func solo(_ vale: (String) -> Bool) -> Reparto? {
        switch self {
        case .chat(let id): return vale(id) ? self : nil
        case .grupo(let eje, let l):
            let quedan = l.compactMap { p in p.de.solo(vale).map { Parte(peso: p.peso, de: $0) } }
            return quedan.isEmpty ? nil : quedan.count == l.count && quedan == l ? self : Reparto.grupo(eje, quedan).ordenado
        }
    }
    /// Pone un chat en el sitio de otro. Si ya se veía, se cambian el sitio.
    public func cambiando(_ a: String, por b: String) -> Reparto {
        switch self {
        case .chat(a): .chat(b)
        case .chat(b): .chat(a)
        case .chat: self
        case .grupo(let eje, let l): .grupo(eje, l.map { Parte(peso: $0.peso, de: $0.de.cambiando(a, por: b)) })
        }
    }
    /// Lo añade donde mejor cabe: parte el sitio más grande, a lo ancho si hay ancho para dos.
    public func añadiendo(_ id: String, en zona: CGRect) -> Reparto {
        guard !ids.contains(id) else { return self }
        guard let g = colocar(en: zona).marcos.reduce(nil as Sitio?, { m, x in m.map { $0.marco.width * $0.marco.height >= x.marco.width * x.marco.height - 1 } == true ? m : x }) else { return .chat(id) }
        return poniendo(id, g.marco.width >= 2 * Self.minimo.width || g.marco.height < 2 * Self.minimo.height ? .derecha : .abajo, de: g.id)
    }
    /// Sin grupos de uno ni grupos dentro de otro igual, y con los pesos sumando 1.
    private var ordenado: Reparto {
        guard case .grupo(let eje, let l) = self else { return self }
        let total = l.reduce(0) { $0 + $1.peso }
        let suyos = l.flatMap { p -> [Parte] in
            let peso = p.peso / total, de = p.de.ordenado
            if case .grupo(eje, let dentro) = de { return dentro.map { Parte(peso: $0.peso * peso, de: $0.de) } }
            return [Parte(peso: peso, de: de)]
        }
        return suyos.count == 1 ? suyos[0].de : .grupo(eje, suyos)
    }

    // ---------- medidas ----------
    public struct Sitio: Equatable, Identifiable, Sendable { public let id: String, marco: CGRect }
    /// Dónde va cada chat y dónde están los bordes de los que se puede tirar.
    public func colocar(en zona: CGRect) -> (marcos: [Sitio], bordes: [Borde]) {
        var marcos: [Sitio] = [], bordes: [Borde] = []
        colocar(zona, [], &marcos, &bordes)
        return (marcos, bordes)
    }
    private func colocar(_ z: CGRect, _ camino: [Int], _ marcos: inout [Sitio], _ bordes: inout [Borde]) {
        guard case .grupo(let eje, let l) = self else { if case .chat(let id) = self { marcos.append(Sitio(id: id, marco: z)) }; return }
        let fila = eje == .fila, minimos = l.map { fila ? $0.de.minimo.width : $0.de.minimo.height }, medidas = Self.repartir(fila ? z.width : z.height, l.map(\.peso), minimos)
        var pos = fila ? z.minX : z.minY
        for (n, p) in l.enumerated() {
            p.de.colocar(fila ? CGRect(x: pos, y: z.minY, width: medidas[n], height: z.height) : CGRect(x: z.minX, y: pos, width: z.width, height: medidas[n]), camino + [n], &marcos, &bordes)
            pos += medidas[n]
            if n < l.count - 1 { bordes.append(Borde(camino: camino, indice: n, eje: eje, marco: fila ? CGRect(x: pos, y: z.minY, width: 0, height: z.height) : CGRect(x: z.minX, y: pos, width: z.width, height: 0), desde: pos - medidas[n], medidas: medidas, minimos: minimos)) }
        }
    }
    /// Según sus pesos, sin que ninguno baje de su mínimo mientras haya sitio.
    private static func repartir(_ total: CGFloat, _ pesos: [Double], _ minimos: [CGFloat]) -> [CGFloat] {
        let suma = minimos.reduce(0, +)
        guard suma < total else { return minimos.map { $0 * total / max(suma, 1) } }
        var fijos = Set<Int>()
        while true {
            let libre = total - fijos.reduce(0) { $0 + minimos[$1] }, peso = pesos.indices.filter { !fijos.contains($0) }.reduce(0) { $0 + pesos[$1] }
            let r: [CGFloat] = pesos.indices.map { fijos.contains($0) ? minimos[$0] : libre * CGFloat(pesos[$0] / max(peso, 1e-9)) }
            let cortos = r.indices.filter { !fijos.contains($0) && r[$0] < minimos[$0] - 0.001 }
            if cortos.isEmpty { return r }
            fijos.formUnion(cortos)
        }
    }
    /// Lleva un borde hasta un punto (x en una fila, y en una columna). Solo cambian los dos vecinos.
    public func moviendo(_ b: Borde, hasta punto: CGFloat) -> Reparto {
        let i = b.indice, dos = b.medidas[i] + b.medidas[i + 1], hueco = dos - b.minimos[i + 1]
        guard hueco > b.minimos[i] else { return self }
        var m = b.medidas
        m[i] = min(max(punto - b.desde, b.minimos[i]), hueco); m[i + 1] = dos - m[i]
        return conPesos(m.map(Double.init), en: b.camino)
    }
    /// Los de ese grupo, todos iguales.
    public func igualando(_ b: Borde) -> Reparto { conPesos(b.medidas.map { _ in 1 }, en: b.camino) }
    private func conPesos(_ pesos: [Double], en camino: [Int]) -> Reparto {
        guard case .grupo(let eje, var l) = self else { return self }
        if let n = camino.first { guard l.indices.contains(n) else { return self }; l[n].de = l[n].de.conPesos(pesos, en: Array(camino.dropFirst())); return .grupo(eje, l) }
        guard pesos.count == l.count else { return self }
        let total = pesos.reduce(0, +)
        return .grupo(eje, zip(l, pesos).map { Parte(peso: $1 / total, de: $0.de) })
    }

    // ---------- soltar ----------
    /// Qué pasa si se suelta ahí: junto a los bordes de un chat, a ese lado; en el centro, en su sitio.
    public func destino(_ p: CGPoint, en zona: CGRect) -> DondeCae? {
        let marcos = colocar(en: zona).marcos
        if marcos.count > 1, zona.contains(p), let l = Self.lado(p, zona, CGSize(width: Self.canto, height: Self.canto)) { return DondeCae(chat: nil, lado: l, marco: Self.mitad(zona, l)) }
        guard let s = marcos.first(where: { $0.marco.contains(p) }) else { return nil }
        let l = Self.lado(p, s.marco, CGSize(width: s.marco.width / 4, height: s.marco.height / 4))
        return DondeCae(chat: s.id, lado: l, marco: l.map { Self.mitad(s.marco, $0) } ?? s.marco)
    }
    private static func lado(_ p: CGPoint, _ z: CGRect, _ margen: CGSize) -> Lado? {
        let l: [(Lado, CGFloat)] = [(.izquierda, (p.x - z.minX) / margen.width), (.derecha, (z.maxX - p.x) / margen.width), (.arriba, (p.y - z.minY) / margen.height), (.abajo, (z.maxY - p.y) / margen.height)]
        return l.min { $0.1 < $1.1 }.flatMap { $0.1 < 1 ? $0.0 : nil }
    }
    private static func mitad(_ z: CGRect, _ l: Lado) -> CGRect {
        let w = z.width / 2, h = z.height / 2
        switch l {
        case .izquierda: return CGRect(x: z.minX, y: z.minY, width: w, height: z.height)
        case .derecha: return CGRect(x: z.minX + w, y: z.minY, width: w, height: z.height)
        case .arriba: return CGRect(x: z.minX, y: z.minY, width: z.width, height: h)
        case .abajo: return CGRect(x: z.minX, y: z.minY + h, width: z.width, height: h)
        }
    }
}
/// Dónde caería lo que se arrastra. Sin chat, al lado de todos; sin lado, en el sitio de ese chat.
public struct DondeCae: Equatable, Sendable {
    public let chat: String?, lado: Reparto.Lado?, marco: CGRect
    public init(chat: String?, lado: Reparto.Lado?, marco: CGRect) { self.chat = chat; self.lado = lado; self.marco = marco }
}
