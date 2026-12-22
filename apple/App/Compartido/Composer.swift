import OrquestaKit
import OrquestaUI
import SwiftUI

extension ComoEnviar {
    var titulo: String { switch self { case .ahora: "Al momento"; case .cola: "Encolar"; case .parar: "Parar y enviar" } }
    var nota: String { switch self { case .ahora: "Lo lee al terminar el paso que está haciendo"; case .cola: "Espera a que termine del todo"; case .parar: "Interrumpe lo que hace y le manda esto" } }
    var icono: String { switch self { case .ahora: "arrow.up"; case .cola: "clock"; case .parar: "forward.end" } }
}

struct Composer: View {
    let s: Sesion
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    @AppStorage("comoEnviar") private var como = ComoEnviar.ahora
    @FocusState private var enfocado: Bool

    var body: some View {
        let clave = app.claveBorrador + "/" + s.id, texto = Binding { app.borradores[clave] } set: { app.borradores[clave] = $0 }
        let vacio = texto.wrappedValue.allSatisfy(\.isWhitespace)
        VStack(spacing: 8) {
            if s.congelada != nil { Bandeja { HStack { Text("Congelada por el gestor de memoria: seguirá sola cuando haya sitio, o al escribirle."); Spacer(minLength: 4); Button("Descongelar") { hacer("descongelar") } } } }
            if !s.queue.isEmpty, s.estado != .arrancando { Cola(s: s) { t in texto.wrappedValue = vacio ? t : t + "\n" + texto.wrappedValue; enfocado = true } }
            VStack(spacing: 6) {
                Escribir(texto: texto, pista: "Escribe a \(destinatario)") { enviar(texto, $0 ?? como) } parar: { if s.ocupada { hacer("stop") } }.focused($enfocado)
                HStack(spacing: 6) {
                    HStack(spacing: 5) { Marca(s.agent).foregroundStyle(Tono.agente(s.agent)).frame(width: 13, height: 13); Text(s.statusline?.model ?? (nombreModelo(s.model).isEmpty ? nombreAgente(s.agent) : nombreModelo(s.model))).lineLimit(1) }
                    if let c = s.acp?.context ?? s.statusline?.context { Text("\(Int(c.rounded())) %").foregroundStyle(c >= 70 ? Tono.aviso : Tono.t3).monospacedDigit().accessibilityLabel("Contexto usado: \(Int(c.rounded())) %") }
                    Spacer(minLength: 4)
                    Modos(s: s)
                    if s.ocupada, vacio {
                        Button { hacer("stop") } label: { RoundedRectangle(cornerRadius: 2).frame(width: 10, height: 10).frame(width: 32, height: 32).background(Tono.s3, in: .circle) }.buttonStyle(.plain).accessibilityLabel("Parar")
                    } else {
                        if s.ocupada { Menu { Picker("Mientras trabaja", selection: $como) { ForEach(ComoEnviar.allCases, id: \.self) { c in Label { Text(c.titulo); Text(c.nota) } icon: { Image(systemName: c.icono) }.tag(c) } } } label: { Text(como.titulo).foregroundStyle(Tono.trabajo) }.menuStyle(.button).buttonStyle(.plain).fixedSize() }
                        Button { enviar(texto, como) } label: { Image(systemName: s.ocupada ? como.icono : "arrow.up").font(.system(size: 14, weight: .semibold)).foregroundStyle(Tono.fondo).frame(width: 32, height: 32).background(Tono.texto, in: .circle) }
                            .buttonStyle(.plain).opacity(vacio ? 0.35 : 1).disabled(vacio).accessibilityLabel(s.ocupada ? como.titulo : "Enviar").accessibilityIdentifier("enviar")
                    }
                }.font(Letra.nota).foregroundStyle(Tono.t2)
            }
            .padding(.leading, 15).padding(.trailing, 10).padding(.top, 11).padding(.bottom, 9)
            .background(Tono.alzado, in: .rect(cornerRadius: 15)).overlay { RoundedRectangle(cornerRadius: 15).strokeBorder(Tono.borde2) }
            .contentShape(.rect).onTapGesture { enfocado = true }
        }
        .frame(maxWidth: anchoColumna).padding(.horizontal, 14).padding(.top, 6).padding(.bottom, 12)
        .onAppear { if esMac { enfocado = true } }
    }
    /// En el chat de un bot, su nombre; en lo demás, el del agente.
    private var destinatario: String {
        if s.esChatDeBot, let b = tienda.bots?.first(where: { $0.id == s.batutaId }) { return b.nombre }
        return s.agent == "claude" ? "Claude Code" : nombreAgente(s.agent)
    }
    private func hacer(_ a: String) { Task { await tienda.accion(s, a) } }
    private func enviar(_ texto: Binding<String>, _ c: ComoEnviar) {
        let t = texto.wrappedValue.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return }
        texto.wrappedValue = ""
        // Si no llega a enviarse, vuelve al borrador, delante de lo que hayas escrito mientras.
        Task { if await !tienda.enviar(t, a: s, como: c) { texto.wrappedValue = texto.wrappedValue.isEmpty ? t : t + "\n" + texto.wrappedValue } }
    }
}

/// El cuadro de texto. En el Mac, como en la web: Intro envía, ⇧Intro hace una línea nueva, ⌥Intro pone en cola, ⌘Intro para y envía y Esc para.
/// En el iPhone la tecla Intro hace una línea nueva y se envía con el botón.
struct Escribir: View {
    @Binding var texto: String
    let pista: String
    let enviar: (ComoEnviar?) -> Void
    var parar: () -> Void = {}
    var body: some View {
        #if os(macOS)
        // El texto oculto da el alto: el editor crece con lo que escribes hasta un tope.
        Text(texto.isEmpty ? " " : texto + (texto.hasSuffix("\n") ? " " : "")).font(Letra.chat).padding(.horizontal, 5).frame(maxWidth: .infinity, alignment: .leading).fixedSize(horizontal: false, vertical: true).hidden().accessibilityHidden(true)
            .modifier(ConTope(alto: 260))
            .overlay {
                TextEditor(text: $texto).font(Letra.chat).scrollContentBackground(.hidden).scrollIndicators(.never).accessibilityLabel("Mensaje").accessibilityIdentifier("mensaje")
                    .onKeyPress(keys: [.return], phases: .down) { t in
                        if t.modifiers.contains(.shift) { return .ignored }
                        enviar(t.modifiers.contains(.option) ? .cola : t.modifiers.contains(.command) ? .parar : nil); return .handled
                    }
                    .onKeyPress(.escape) { parar(); return .handled }
            }
            .overlay(alignment: .topLeading) { if texto.isEmpty { Text(pista).font(Letra.chat).foregroundStyle(Tono.t3).padding(.leading, 5).allowsHitTesting(false).accessibilityHidden(true) } }
            .padding(.leading, -5)
        #else
        TextField(pista, text: $texto, axis: .vertical).font(Letra.chat).lineLimit(1...8).textFieldStyle(.plain).accessibilityLabel("Mensaje").accessibilityIdentifier("mensaje")
        #endif
    }
}

private struct Bandeja<C: View>: View {
    @ViewBuilder let contenido: C
    var body: some View { contenido.buttonStyle(.borderless).font(Letra.nota).foregroundStyle(Tono.t2).padding(.horizontal, 12).padding(.vertical, 9).frame(maxWidth: .infinity, alignment: .leading).background(Tono.s1, in: .rect(cornerRadius: 12)).overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(Tono.borde) } }
}
private struct Cola: View {
    let s: Sesion, editar: (String) -> Void
    @Environment(Tienda.self) private var tienda
    private var titulo: String {
        if s.estado == .enPausa { return tienda.freno?.on == true ? "En pausa: la memoria va alta y empezará sola cuando baje" : "En pausa: empezará cuando haya hueco" }
        if s.retenida { return "Parada: se enviará cuando se quite el freno" }
        return s.queue.count == 1 ? "En cola: se enviará cuando termine" : "\(s.queue.count) en cola: se enviarán por orden"
    }
    var body: some View {
        Bandeja {
            VStack(alignment: .leading, spacing: 8) {
                HStack { Text(titulo); Spacer(minLength: 4); if s.estado == .enPausa { Button("Empezar ya") { Task { await tienda.accion(s, "start") } } } }
                ForEach(s.queue) { q in
                    HStack(spacing: 10) {
                        Text(q.text).foregroundStyle(Tono.texto).lineLimit(2); Spacer(minLength: 4)
                        if s.estado != .enPausa { Button("Enviar ya") { accion(q, "now") } }
                        Button("Editar") { Task { if await tienda.accion(s, "queue", ["id": .texto(q.id), "action": "remove"]) { editar(q.text) } } }
                        Button { accion(q, "remove") } label: { Icono("x") }.accessibilityLabel("Quitar de la cola")
                    }
                }
            }
        }
    }
    private func accion(_ q: EnCola, _ a: String) { Task { await tienda.accion(s, "queue", ["id": .texto(q.id), "action": .texto(a)]) } }
}

/// El modo de permisos de la sesión.
private struct Modos: View {
    let s: Sesion
    @Environment(Tienda.self) private var tienda
    var body: some View {
        let l = s.acp.map { modosACP($0.modes) } ?? modosClaude, actual = s.acp.map { a in l.first { $0.id == a.mode } } ?? modo(s.mode)
        if let actual { MenuModos(modos: l, actual: actual) { m in Task { await tienda.accion(s, "mode", ["mode": .texto(m)]) } } }
    }
}
struct MenuModos: View {
    let modos: [Modo], actual: Modo, elegir: (String) -> Void
    var body: some View {
        Menu {
            Picker("Permisos", selection: Binding { actual.id } set: { elegir($0) }) { ForEach(modos) { m in VStack { Text(m.label); if !m.pista.isEmpty { Text(m.pista) } }.tag(m.id) } }.pickerStyle(.inline)
        } label: { HStack(spacing: 5) { Circle().fill(Tono.llamado(actual.tono)).frame(width: 7, height: 7); Text(actual.label).lineLimit(1) } }
        .menuStyle(.button).buttonStyle(.plain).fixedSize().accessibilityLabel("Permisos: \(actual.label)")
    }
}
