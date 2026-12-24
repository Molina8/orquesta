import OrquestaKit
import OrquestaUI
import SwiftUI

/// Sin nada abierto (App.tsx › Welcome): la marca, lo que te necesita y por dónde empezar.
struct Inicio: View {
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    var body: some View {
        let l = tienda.sesiones, esperan = l.filter { !$0.pending.isEmpty }, trabajan = l.count { $0.estado == .trabajando }, n = proyectosVisibles(tienda.proyectos, []).count
        ScrollView {
            VStack(spacing: 14) {
                Logo().frame(width: 84, height: 84)
                Rotulo()
                Text("\(trabajan) trabajando · \(esperan.count) te necesitan · \(n == 1 ? "1 proyecto" : "\(n) proyectos")").font(.system(size: 13)).foregroundStyle(Tono.t2)
                ForEach(esperan) { s in
                    Button { app.abrir(.sesion(s.id)) } label: {
                        HStack(spacing: 10) {
                            PuntoEstado(.pregunta); Text(s.name).lineLimit(1); Spacer(minLength: 8)
                            TimelineView(.everyMinute) { _ in Text(hace(s.pending.first?.at)).foregroundStyle(Tono.t2) }
                        }.font(Letra.boton).padding(.horizontal, 14).padding(.vertical, 10).background(Tono.s2, in: .rect(cornerRadius: 9)).overlay { RoundedRectangle(cornerRadius: 9).strokeBorder(Tono.avisoBorde) }.contentShape(.rect)
                    }.buttonStyle(.plain).frame(width: 380)
                }
                HStack(spacing: 8) {
                    Button { app.abrir(.nueva(nil)) } label: { HStack(spacing: 6) { Icono("plus", 14); Text("Nueva sesión") } }.buttonStyle(Boton(.principal))
                    Button { app.abrir(.nueva(idChats)) } label: { HStack(spacing: 6) { Icono("message", 14); Text("Chat suelto") } }.buttonStyle(Boton())
                }.padding(.top, 8)
            }.padding(24).frame(maxWidth: .infinity)
        }.defaultScrollAnchor(.center, for: .alignment).scrollBounceBehavior(.basedOnSize)
    }
}
