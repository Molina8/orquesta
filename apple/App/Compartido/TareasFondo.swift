import OrquestaKit
import OrquestaUI
import SwiftUI

/// Lo que sigue en marcha cuando el agente ya ha contestado: qué es, desde cuándo y lo último que ha escrito.
struct TareasFondo: View {
    let s: Sesion
    @State private var todas = false
    var body: some View {
        let una = s.bgTasks == 1, vistas = todas || s.tareas.count <= 4 ? s.tareas : Array(s.tareas.prefix(3))
        VStack(alignment: .leading, spacing: 0) {
            let titulo = Text(una ? "1 tarea en segundo plano" : "\(s.bgTasks) tareas en segundo plano").fontWeight(.semibold)
            let luego = Text("\(nombreAgente(s.agent)) sigue solo cuando \(una ? "termine" : "terminen")").font(Letra.nota).foregroundStyle(Tono.t2)
            // Si no caben en una línea (iPhone), una debajo de la otra.
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline, spacing: 9) { titulo.fixedSize(); luego.fixedSize() }
                VStack(alignment: .leading, spacing: 1) { titulo; luego }
            }.padding(.horizontal, 12).padding(.vertical, 9)
            ForEach(vistas) { t in Divider().overlay(Tono.borde); FilaTarea(sesion: s.id, t: t) }
            if vistas.count < s.tareas.count {
                Divider().overlay(Tono.borde)
                Button { todas = true } label: { Text("Ver \(s.tareas.count - vistas.count) más").font(Letra.nota).foregroundStyle(Tono.t2).padding(.leading, 38).padding(.vertical, 9).frame(maxWidth: .infinity, alignment: .leading).contentShape(.rect) }.buttonStyle(.plain)
            }
        }
        .font(Letra.boton).frame(maxWidth: .infinity, alignment: .leading)
        .background(Tono.s1, in: .rect(cornerRadius: 12)).overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(Tono.borde) }
    }
}

private struct FilaTarea: View {
    let sesion: String, t: TareaFondo
    @Environment(Tienda.self) private var tienda
    @State private var abierta = false
    @State private var r: SalidaTarea?
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button { withAnimation(.easeOut(duration: 0.15)) { abierta.toggle() } } label: {
                HStack(spacing: 10) {
                    PuntoEstado(.trabaja).frame(width: 16)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(t.titulo).fontWeight(.medium).foregroundStyle(Tono.texto)
                        Text(t.detalle(r)).font(r?.ultima?.isEmpty == false ? Letra.mono : Letra.nota).foregroundStyle(Tono.t2)
                    }.lineLimit(1)
                    Spacer(minLength: 0)
                    if let desde = r?.desde { TimelineView(.periodic(from: .now, by: 1)) { _ in Text(lleva(ahoraMs - desde)) }.font(Letra.nota).monospacedDigit().foregroundStyle(Tono.t2).fixedSize() }
                    Icono("right", 14).foregroundStyle(Tono.t3).rotationEffect(.degrees(abierta ? 90 : 0))
                }.padding(.horizontal, 12).padding(.vertical, 8).contentShape(.rect)
            }.buttonStyle(.plain).accessibilityIdentifier("tarea-" + t.titulo).accessibilityValue(abierta ? "Desplegado" : "Plegado")
            if abierta {
                VStack(alignment: .leading, spacing: 4) {
                    if let c = t.comando, !c.isEmpty { Text("Comando").font(Letra.nota).foregroundStyle(Tono.t2); Salida(texto: c, fondo: Tono.fondo, alto: 90) }
                    Text("Salida").font(Letra.nota).foregroundStyle(Tono.t2); Salida(texto: salida, fondo: Tono.fondo, porElFinal: true, alto: 170)
                }.padding(.leading, 38).padding(.trailing, 12).padding(.bottom, 11)
            }
        }
        // Se actualiza sola: a menudo si está abierta, y plegada solo lo justo para enseñar la última línea.
        .task(id: abierta) {
            while !Task.isCancelled {
                if let x = try? await tienda.api.tarea(sesion, t.id, max: abierta ? 16000 : 600) { r = x }
                try? await Task.sleep(for: .seconds(abierta ? 3 : 8))
            }
        }
    }
    private var salida: String {
        guard let r else { return "Cargando…" }
        let texto = r.texto.trimmingCharacters(in: .newlines)
        if !texto.isEmpty { return (r.recortada ? "…\n" : "") + texto }
        return r.ruta != nil ? "Aún no ha escrito nada. Aquí irá saliendo lo que escriba." : "Esta tarea no deja una salida que se pueda leer desde aquí."
    }
}
