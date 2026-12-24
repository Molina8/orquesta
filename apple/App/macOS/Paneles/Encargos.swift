import OrquestaKit
import OrquestaUI
import SwiftUI

/// Las sesiones que ha lanzado un bot desde su chat, por estado, y sus rutinas (Batutas.tsx › EncargosPanel).
struct PanelEncargos: View {
    let s: Sesion
    @Environment(Tienda.self) private var tienda
    var body: some View {
        let grupos = encargos(tienda.sesiones, chat: s.id, tienda.ultimos), vivas = grupos.filter { $0.titulo != "Terminadas" }.flatMap(\.encargos), necesitan = vivas.count { $0.indicador == .teNecesita }
        CabeceraPanel(clase: .encargos, nota: vivas.isEmpty ? "Nada en marcha" : "\(vivas.count) en marcha" + (necesitan > 0 ? " · \(necesitan) te \(necesitan == 1 ? "necesita" : "necesitan")" : "")) {}
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                if grupos.isEmpty { Text("Cuando le pidas algo que toque código, lanzará sesiones de código y las verás aquí con su estado.").font(.system(size: 12.5)).foregroundStyle(Tono.t2).padding(.horizontal, 6).padding(.vertical, 8) }
                ForEach(grupos) { g in
                    titulo(g.titulo, g.encargos.count)
                    ForEach(g.encargos) { FilaEncargo(e: $0) }
                }
                if let b = tienda.bots?.first(where: { $0.id == s.batutaId }) {
                    titulo("Rutinas", b.tareas.count)
                    if b.tareas.isEmpty { Text("Sin rutinas todavía. Pídeselas en el chat.").font(.system(size: 12.5)).foregroundStyle(Tono.t3).padding(.horizontal, 6).padding(.vertical, 4) }
                    ForEach(b.tareas) { FilaRutina(t: $0) }
                }
            }.padding(.horizontal, 10).padding(.bottom, 10)
        }.frame(maxHeight: .infinity)
        PiePanel { Text(grupos.isEmpty ? "Las rutinas se las puedes pedir en el chat («cada lunes a las 9, …»)." : "Pulsa una para abrirla al lado del chat. Las terminadas se van solas al cabo de un día.").font(.system(size: 12.5)).foregroundStyle(Tono.t2) }
    }
    private func titulo(_ t: String, _ n: Int) -> some View {
        HStack(spacing: 8) { Text(t).fontWeight(.semibold).foregroundStyle(Tono.t2); if n > 0 { Text("\(n)").foregroundStyle(Tono.t3) } }.font(.system(size: 12)).padding(.horizontal, 6).padding(.top, 14).padding(.bottom, 4)
    }
}
private struct FilaEncargo: View {
    let e: Encargo
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    var body: some View {
        let s = e.sesion, hecha = e.indicador == .cerrada, proyecto = tienda.proyectos.first { $0.id == s.projectId }
        let que = hecha ? (s.estado == .cerrada ? "Cerrada" : "Terminada") : e.indicador == .porRevisar || e.indicador == .fallo ? e.indicador.texto : subtituloSesion(s, e.indicador)
        Button { app.abrirHija(s.id) } label: {
            HStack(spacing: 9) {
                IconoSesion(s, punto: e.indicador.punto, fondo: Tono.panel).opacity(hecha ? 0.6 : 1)
                VStack(alignment: .leading, spacing: 2) {
                    Text(s.name).font(Letra.fila.weight(.medium)).foregroundStyle(hecha ? Tono.t3 : Tono.texto)
                    Text([proyecto?.name ?? "", que, hecha ? "" : s.rama?.branch ?? ""].filter { !$0.isEmpty }.joined(separator: " · ")).font(Letra.nota).foregroundStyle(hecha ? Tono.t3 : Tono.t2)
                }.lineLimit(1)
                Spacer(minLength: 0)
                if e.indicador != .trabajando, e.indicador != .arrancando { Text(hace(s.lastActivity)).font(Letra.menuda).foregroundStyle(Tono.t3).monospacedDigit() }
            }.padding(.horizontal, 6).padding(.vertical, 5)
        }.buttonStyle(Fila()).accessibilityIdentifier("encargo-\(s.name)")
    }
}
/// A qué hora toca, cuándo es la próxima y cómo fue la última. Al pulsarla se abre la última vez.
private struct FilaRutina: View {
    let t: RutinaBot
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    var body: some View {
        let ultima = tienda.sesiones.filter { $0.rutina == t.id }.max { $0.createdAt < $1.createdAt }, ind = ultima.map { tienda.indicador($0) } ?? .cerrada
        let cuando = "\(t.diasCortos) · \(t.time ?? "")", enMarcha = [.trabajando, .arrancando, .teNecesita, .enPausa].contains(ind)
        let que = enMarcha ? subtituloSesion(ultima!, ind) : !t.activa ? "En pausa · \(cuando)" : t.proxima().map { "Próxima \($0) · \(t.diasCortos)" } ?? cuando
        Button { if let ultima { app.abrirHija(ultima.id) } } label: {
            HStack(spacing: 9) {
                Icono("timer", 14).foregroundStyle(Tono.t2).frame(width: 24, height: 24).background(Tono.s2, in: .rect(cornerRadius: 7))
                    .overlay(alignment: .bottomTrailing) { if let p = ind.punto { Circle().fill(Tono.punto(p)).frame(width: 8, height: 8).overlay { Circle().strokeBorder(Tono.panel, lineWidth: 1).padding(-1) }.offset(x: 2, y: 2) } }
                VStack(alignment: .leading, spacing: 2) { Text(t.nombre).font(Letra.fila.weight(.medium)).foregroundStyle(t.activa ? Tono.texto : Tono.t3); Text(que).font(Letra.nota).foregroundStyle(t.activa ? Tono.t2 : Tono.t3) }.lineLimit(1)
                Spacer(minLength: 0)
                if let ultima { Text(hace(ultima.createdAt)).font(Letra.menuda).foregroundStyle(Tono.t3).monospacedDigit() }
            }.padding(.horizontal, 6).padding(.vertical, 5)
        }.buttonStyle(Fila()).disabled(ultima == nil).help(ultima == nil ? "Aún no se ha hecho ninguna vez" : "Abrir la última vez")
    }
}
