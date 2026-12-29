import OrquestaKit
import OrquestaUI
import SwiftUI

/// La barra de abajo, como en la web (StatusBar.tsx): a la izquierda, el uso de cada cuenta; a la derecha, cómo va la máquina.
struct BarraEstado: View {
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    @State private var detalle = false
    var body: some View {
        // Cada minuto, para que las cuentas atrás avancen.
        TimelineView(.periodic(from: .now, by: 60)) { _ in
            let cuentas = usoPorCuenta(tienda.sesiones, tienda.cuotas, tienda.gasto)
            // Si no cabe, primero se van las barritas y luego las cuentas atrás.
            ViewThatFits(in: .horizontal) {
                fila(cuentas, barras: true, reinicios: true)
                fila(cuentas, barras: false, reinicios: true)
                fila(cuentas, barras: false, reinicios: false)
            }
        }
        .font(Letra.nota).monospacedDigit().foregroundStyle(Tono.t2).lineLimit(1)
        .padding(.horizontal, 14).frame(maxWidth: .infinity, minHeight: 28, maxHeight: 28).clipped()
        .background(Tono.lateral).overlay(alignment: .top) { Tono.borde.frame(height: 1) }
        // Fuera de ViewThatFits: así no se cierra al cambiar de ancho.
        .popover(isPresented: $detalle, attachmentAnchor: .point(.topLeading), arrowEdge: .top) {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Text("Uso por cuenta").font(Letra.nota).foregroundStyle(Tono.t2)
                    UsoCuentas(cuentas: usoPorCuenta(tienda.sesiones, tienda.cuotas, tienda.gasto))
                }.padding(16)
            }.frame(width: 300).frame(maxHeight: 460).foregroundStyle(Tono.texto)
                .accessibilityElement(children: .contain).accessibilityIdentifier("uso-detalle")
        }
    }

    private func fila(_ cuentas: [UsoCuenta], barras: Bool, reinicios: Bool) -> some View {
        HStack(spacing: 18) {
            Button { detalle.toggle() } label: {
                HStack(spacing: 18) { ForEach(cuentas.filter(\.enBarra)) { cuenta($0, barras, reinicios) } }.contentShape(.rect)
            }.buttonStyle(.plain).help("Uso de cada cuenta").accessibilityIdentifier("uso")
            Spacer(minLength: 0)
            maquina
        }
    }
    private func cuenta(_ c: UsoCuenta, _ barras: Bool, _ reinicios: Bool) -> some View {
        HStack(spacing: 7) {
            Marca(c.agente).foregroundStyle(Tono.agente(c.agente)).frame(width: 12, height: 12)
            switch c.tipo {
            case .ventanas:
                if barras { BarraUso(valor: c.peor).frame(width: 44) }
                ForEach(c.ventanas) { v in
                    HStack(spacing: 4) {
                        if v.id != c.ventanas.first?.id { Text("·").foregroundStyle(Tono.t3) }
                        Text(porcentaje(v.valor)).fontWeight(.medium).foregroundStyle(tonoUso(v.valor) ?? Tono.texto)
                        if reinicios, let r = v.reinicio { Text(cuentaAtras(r)) }
                    }
                }
            case .pagoPorUso:
                Text(c.nombre)
                if let g = c.gasto { Text(dolares(g.hoy)).fontWeight(.medium).foregroundStyle(Tono.texto); Text("hoy") }
            case .sinDatos: Text("sin cuota").foregroundStyle(Tono.t3)
            }
        }.fixedSize()
    }
    private var maquina: some View {
        let vivas = tienda.sesiones.count { $0.alive }, trabajando = tienda.sesiones.count { $0.estado == .trabajando || $0.estado == .arrancando }
        return HStack(spacing: 14) {
            if let s = tienda.sistema {
                if let cpu = s.cpu { dato("cpu", porcentaje(cpu)).help("CPU") }
                if let m = s.ramUsed { dato("disk", tamaño(m)).foregroundStyle((s.ram ?? 0) >= 85 ? Tono.aviso : Tono.t2).help("Memoria: \(tamaño(m)) de \(tamaño(s.ramTotal ?? 0))") }
            }
            dato("terminal", trabajando > 0 ? "\(trabajando)/\(vivas)" : "\(vivas)").help("\(vivas) sesiones abiertas, \(trabajando) trabajando")
            ForEach(app.sitios) { s in
                let n = s.tienda.sesiones.count { $0.batutaId == nil }
                dato(s.icono, s.esMac ? "Este Mac · \(s.tienda.fase == .caida ? "sin conexión" : trayendo ?? "\(n)")" : s.nombre)
                    .foregroundStyle(s.tienda.fase == .caida ? Tono.aviso : Tono.t2).help("\(n) sesiones en \(s.nombre)").accessibilityIdentifier(s.esMac ? "estado-mac" : "estado-servidor")
            }
        }.fixedSize()
    }
    private var trayendo: String? { if app.mudanzas.proyectos == .cambiando { "moviendo los proyectos" } else if app.mudanzas.proyectos == .sinElegir { "falta elegir la carpeta de proyectos" } else if case .trayendo(let p, let n, let de) = app.mudanzas.proyectos { "trayendo \(p) (\(n) de \(de))" } else if case .fallo = app.mudanzas.proyectos { "faltan proyectos por traer: mira Ajustes" } else { nil } }
    private func dato(_ icono: String, _ t: String) -> some View { HStack(spacing: 5) { Icono(icono, 13).foregroundStyle(Tono.t3); Text(t) } }
}
