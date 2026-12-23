import OrquestaKit
import OrquestaUI
import SwiftUI

/// Uso de cada cuenta, con detalle: las ventanas de Claude y Antigravity, y lo gastado con cada clave de API.
struct UsoCuentas: View {
    let cuentas: [UsoCuenta]
    var body: some View {
        ForEach(cuentas) { c in
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 7) {
                    Marca(c.agente).foregroundStyle(Tono.agente(c.agente)).frame(width: 13, height: 13)
                    Text(c.nombre).font(Letra.fila.weight(.medium))
                    Spacer()
                    Text(c.sesiones == 0 ? "sin sesiones" : c.sesiones == 1 ? "1 sesión" : "\(c.sesiones) sesiones").font(Letra.nota).foregroundStyle(Tono.t3)
                }
                ForEach(c.ventanas) { v in
                    VStack(alignment: .leading, spacing: 4) {
                        HStack { Text(v.nombre).foregroundStyle(Tono.t2); Spacer(); Text(porcentaje(v.valor)).fontWeight(.medium).monospacedDigit() }.font(Letra.nota)
                        BarraUso(valor: v.valor ?? 0, normal: Tono.agente(c.agente))
                        Text(v.reinicio.map { "Se reinicia en \(faltan($0))" } ?? (v.valor == nil ? "Aún no hay lectura" : "Ya se ha reiniciado")).font(Letra.menuda).foregroundStyle(Tono.t2)
                    }
                }
                if c.tipo == .pagoPorUso { Text(c.gasto.map { "Hoy \(dolares($0.hoy)) · 30 días \(dolares($0.mes)) · total \(dolares($0.total))" } ?? "Clave de API: pagas por lo que gastas.").font(Letra.nota).foregroundStyle(Tono.t2) }
                if c.tipo == .sinDatos { Text("Todavía no le pasa su cuota a Orquesta.").font(Letra.nota).foregroundStyle(Tono.t2) }
            }
        }
    }
}

func porcentaje(_ v: Double?) -> String { v.map { "\(Int($0.rounded()))%" } ?? "–" }

struct BarraUso: View {
    let valor: Double
    var normal = Tono.t2
    var body: some View {
        GeometryReader { g in
            Capsule().fill(Tono.s3).overlay(alignment: .leading) { Capsule().fill(tonoUso(valor) ?? normal).frame(width: g.size.width * min(1, max(0, valor / 100))) }
        }.frame(height: 4).accessibilityHidden(true)
    }
}
/// Ámbar desde el 80 % y rojo desde el 95 %, como la barra de la web.
func tonoUso(_ v: Double?) -> Color? { guard let v, v >= 80 else { return nil }; return v >= 95 ? Tono.error : Tono.aviso }
