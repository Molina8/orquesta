import OrquestaKit
import OrquestaUI
import SwiftUI

extension ComoEnviar {
    var titulo: String { switch self { case .ahora: "Al momento"; case .cola: "Encolar"; case .parar: "Parar y enviar" } }
    var nota: String { switch self { case .ahora: "Lo lee al terminar el paso que está haciendo"; case .cola: "Espera a que termine del todo"; case .parar: "Interrumpe lo que hace y le manda esto" } }
    var icono: String { switch self { case .ahora: "up"; case .cola: "clock"; case .parar: "stop" } }
}

struct Composer: View {
    let s: Sesion
    /// Hay algo encima a punto de soltarse.
    var soltando = false
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    @State private var enfocar = 0
    @Environment(\.estrecho) private var estrecho

    var body: some View {
        let clave = app.claveBorrador + "/" + s.id
        VStack(spacing: 8) {
            if s.congelada != nil { Bandeja { HStack { Text("Congelada por el gestor de memoria: seguirá sola cuando haya sitio, o al escribirle."); Spacer(minLength: 4); Button("Descongelar") { hacer("descongelar") } } } }
            if !s.queue.isEmpty, s.estado != .arrancando { Cola(s: s) { t, a in app.borradores.devolver(t, a, a: clave); enfocar += 1 } }
            CajaEscribir(clave: clave, sesion: s.id, pista: "Escribe a \(destinatario)", soltando: soltando, ocupada: s.ocupada, enfocar: enfocar) { c in
                Task { await app.borradores.enviar(clave, a: s, como: c, por: tienda) }
            } parar: { hacer("stop") } izquierda: {
                ModeloSesion(s: s)
                if let c = s.acp?.context ?? s.statusline?.context {
                    HStack(spacing: 5) { Anillo(c, c >= 70 ? Tono.aviso : Tono.t2); if !estrecho { Text("\(Int(c.rounded()))%").monospacedDigit() } }.padding(.horizontal, 8).help("Contexto usado").accessibilityElement().accessibilityLabel("Contexto usado: \(Int(c.rounded())) %")
                }
            } derecha: { Modos(s: s) }
        }
        .frame(maxWidth: anchoColumna).padding(.horizontal, estrecho ? 10 : 16).padding(.top, 8).padding(.bottom, estrecho ? 10 : 16)
    }
    /// En el chat de un bot, su nombre; en lo demás, el del agente.
    private var destinatario: String {
        if s.esChatDeBot, let b = tienda.bots?.first(where: { $0.id == s.batutaId }) { return b.nombre }
        return s.agent == "claude" ? "Claude Code" : nombreAgente(s.agent)
    }
    private func hacer(_ a: String) { Task { await tienda.accion(s, a) } }
}

extension EnvironmentValues {
    /// El chat tiene poco ancho (vista dividida): la fila de botones se queda en lo justo.
    @Entry var estrecho = false
}

/// La caja de escribir (`.cbox` de la web): lo adjunto, el texto y la fila de botones. La usan el chat y la sesión nueva.
struct CajaEscribir<I: View, D: View>: View {
    /// El borrador donde se guarda lo escrito y la sesión a la que se suben los archivos (aún ninguna, si es nueva).
    let clave: String, sesion: String?, pista: String
    var soltando = false, ocupada = false, bloqueada = false
    let enfocar: Int
    let enviar: @MainActor (ComoEnviar) -> Void
    var parar: @MainActor () -> Void = {}
    @ViewBuilder let izquierda: I
    @ViewBuilder let derecha: D
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    @AppStorage("comoEnviar") private var como = ComoEnviar.ahora
    @State private var eligiendo = false
    @State private var toques = 0

    var body: some View {
        let texto = Binding { app.borradores[clave] } set: { app.borradores[clave] = $0 }
        let vacio = texto.wrappedValue.allSatisfy(\.isWhitespace) && app.borradores.adjuntos(clave).isEmpty
        let listo = !vacio && !bloqueada && !app.borradores.subiendo.contains { $0.clave == clave }
        VStack(alignment: .leading, spacing: 0) {
            AdjuntosBorrador(clave: clave)
            Escribir(texto: texto, pista: pista, enfocar: enfocar + toques) { if listo { enviar($0 ?? como) } } parar: { if ocupada { parar() } } traer: { traer($0) }
                .padding(.top, 2).padding(.bottom, 10)
            HStack(spacing: 4) {
                Button { eligiendo = true } label: { Icono("plus", 16).suave(lado: 28) }.buttonStyle(.plain).padding(.leading, -6)
                    .help("Adjuntar fotos o archivos. También puedes pegarlos o arrastrarlos").accessibilityLabel("Adjuntar").accessibilityIdentifier("adjuntar")
                izquierda
                Spacer(minLength: 0)
                derecha
                if ocupada, vacio {
                    Button { parar() } label: { RoundedRectangle(cornerRadius: 2).fill(Tono.texto).frame(width: 10, height: 10).frame(width: 30, height: 30).background(Tono.s3, in: .circle).contentShape(.circle) }.buttonStyle(.plain).padding(.leading, 4).help("Parar (Esc)").accessibilityLabel("Parar")
                } else {
                    if ocupada {
                        Menu { Picker("Mientras trabaja", selection: $como) { ForEach(ComoEnviar.allCases, id: \.self) { c in VStack { Text(c.titulo); Text(c.nota) }.tag(c) } }.pickerStyle(.inline) }
                            label: { HStack(spacing: 5) { Text(como.titulo).foregroundStyle(Tono.trabajo); Icono("down", 12) }.suave() }.menuStyle(.button).buttonStyle(.plain).menuIndicator(.hidden).fixedSize()
                    }
                    Button { enviar(como) } label: { Icono(ocupada ? como.icono : "up", 16).foregroundStyle(Tono.fondo).frame(width: 30, height: 30).background(Tono.texto, in: .circle).contentShape(.circle) }
                        .buttonStyle(.plain).padding(.leading, 4).opacity(listo ? 1 : 0.35).disabled(!listo).accessibilityLabel(ocupada ? como.titulo : "Enviar").accessibilityIdentifier("enviar")
                }
            }.font(.system(size: 12.5)).foregroundStyle(Tono.t2)
        }
        .padding(.leading, 15).padding(.trailing, 12).padding(.top, 10).padding(.bottom, 8)
        .background { RoundedRectangle(cornerRadius: 15).fill(Tono.alzado).shadow(color: .black.opacity(0.22), radius: 14, y: 8).onTapGesture { toques += 1 } }
        .overlay { RoundedRectangle(cornerRadius: 15).strokeBorder(soltando ? Tono.trabajo : Tono.borde2).allowsHitTesting(false) }
        .fileImporter(isPresented: $eligiendo, allowedContentTypes: [.item], allowsMultipleSelection: true) { r in
            switch r { case .success(let l): traer(l.map { .archivo($0) }); case .failure(let e): tienda.fallar(e) }
            toques += 1
        }
    }
    private func traer(_ l: [Traido]) { adjuntar(l, en: clave, sesion: sesion, app, tienda) }
}

/// El cuadro de texto. En el Mac, como en la web: Intro envía, ⇧Intro hace una línea nueva, ⌥Intro pone en cola, ⌘Intro para y envía y Esc para.
/// En el iPhone la tecla Intro hace una línea nueva y se envía con el botón.
struct Escribir: View {
    @Binding var texto: String
    let pista: String, enfocar: Int
    let enviar: @MainActor (ComoEnviar?) -> Void
    var parar: @MainActor () -> Void = {}
    let traer: @MainActor ([Traido]) -> Void
    @FocusState private var enfocado: Bool
    var body: some View {
        #if os(macOS)
        // El texto oculto da el alto: el campo crece con lo que escribes hasta un tope.
        Text(texto.isEmpty ? " " : texto + (texto.hasSuffix("\n") ? " " : "")).font(Letra.chat).frame(maxWidth: .infinity, alignment: .leading).fixedSize(horizontal: false, vertical: true).hidden().accessibilityHidden(true)
            .modifier(ConTope(alto: 260))
            .overlay { CampoTexto(texto: $texto, enfocar: enfocar, intro: enviar, escape: parar, traer: traer) }
            .overlay(alignment: .topLeading) { if texto.isEmpty { Text(pista).font(Letra.chat).foregroundStyle(Tono.t3).lineLimit(1).allowsHitTesting(false).accessibilityHidden(true) } }
        #else
        TextField(pista, text: $texto, axis: .vertical).font(Letra.chat).lineLimit(1...8).textFieldStyle(.plain).focused($enfocado).accessibilityLabel("Mensaje").accessibilityIdentifier("mensaje")
            .onChange(of: enfocar) { enfocado = true }
        #endif
    }
}

private struct Bandeja<C: View>: View {
    @ViewBuilder let contenido: C
    var body: some View { contenido.buttonStyle(.borderless).font(Letra.nota).foregroundStyle(Tono.t2).padding(.horizontal, 12).padding(.vertical, 9).frame(maxWidth: .infinity, alignment: .leading).background(Tono.s1, in: .rect(cornerRadius: 12)).overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(Tono.borde) } }
}
private struct Cola: View {
    let s: Sesion, editar: (String, [Adjunto]) -> Void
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
                    let (t, a) = separarAdjuntos(q.text)
                    HStack(spacing: 10) {
                        Text("\(Text(t.isEmpty ? "(solo adjuntos)" : t).foregroundStyle(Tono.texto))\(Text(a.isEmpty ? "" : a.count == 1 ? " · 1 adjunto" : " · \(a.count) adjuntos").foregroundStyle(Tono.t3))").lineLimit(2); Spacer(minLength: 4)
                        if s.estado != .enPausa { Button("Enviar ya") { accion(q, "now") } }
                        Button("Editar") { Task { if await tienda.accion(s, "queue", ["id": .texto(q.id), "action": "remove"]) { editar(t, a) } } }
                        Button { accion(q, "remove") } label: { Icono("x", 13) }.accessibilityLabel("Quitar de la cola")
                    }
                }
            }
        }
    }
    private func accion(_ q: EnCola, _ a: String) { Task { await tienda.accion(s, "queue", ["id": .texto(q.id), "action": .texto(a)]) } }
}

/// Con qué modelo trabaja la sesión, y cambiarlo.
private struct ModeloSesion: View {
    let s: Sesion
    @Environment(Tienda.self) private var tienda
    var body: some View {
        if let a = s.acp {
            let nombre = a.models.first { $0.id == a.model }?.label ?? a.model ?? "Modelo"
            if a.models.isEmpty { EtiquetaModelo(agente: s.agent, nombre: nombre).padding(.horizontal, 8) }
            else {
                Menu { Picker("Modelo de \(a.name ?? "el agente")", selection: Binding { a.model ?? "" } set: { m in cambiar(["model": .texto(m)]) }) { ForEach(a.models) { Text($0.label).tag($0.id) } }.pickerStyle(.inline) }
                    label: { EtiquetaModelo(agente: s.agent, nombre: nombre, menu: true).suave() }.menuStyle(.button).buttonStyle(.plain).menuIndicator(.hidden).fixedSize().accessibilityIdentifier("modelo")
            }
        } else if s.provider?.isEmpty == false || s.agent != "claude" {
            EtiquetaModelo(agente: s.agent, nombre: s.statusline?.model ?? (nombreModelo(s.model).isEmpty ? nombreAgente(s.agent) : nombreModelo(s.model))).padding(.horizontal, 8).help("El modelo se eligió al crear la sesión")
        } else {
            MenuModelo(actual: modeloActual(elegido: s.model, visto: s.statusline?.model, esfuerzo: s.effort, tienda.modelos), nota: s.alive ? "Al cambiarlo, la conversación se reabre en unos segundos" : nil) { cambiar(["model": .texto($0)]) } razonar: { cambiar(["effort": .texto($0)]) }
        }
    }
    private func cambiar(_ c: JSON) { Task { await tienda.accion(s, "model", c) } }
}
private struct EtiquetaModelo: View {
    let agente, nombre: String
    var esfuerzo = "", menu = false
    @Environment(\.estrecho) private var estrecho
    var body: some View {
        HStack(spacing: 5) {
            Marca(agente).foregroundStyle(Tono.agente(agente)).frame(width: 13, height: 13)
            Text(nombre).fontWeight(.medium).foregroundStyle(Tono.texto)
            if !esfuerzo.isEmpty, !estrecho { Text(esfuerzo) }
            if menu { Icono("down", 12) }
        }.lineLimit(1)
    }
}
/// Modelo y razonamiento de Claude, en un solo menú como en la web.
struct MenuModelo: View {
    let actual: ModeloActual
    var nota: String?
    let elegir: (String) -> Void, razonar: (String) -> Void
    @Environment(Tienda.self) private var tienda
    var body: some View {
        let esfuerzo = esfuerzos.first { $0.id == actual.esfuerzo }?.label.lowercased() ?? ""
        Menu {
            Picker("Modelo", selection: Binding { actual.alias } set: { if $0 != actual.alias { elegir($0) } }) { ForEach(tienda.modelos) { Text($0.label).tag($0.alias) } }.pickerStyle(.inline)
            Picker("Razonamiento", selection: Binding { actual.esfuerzo ?? "" } set: { if $0 != actual.esfuerzo { razonar($0) } }) { ForEach(esfuerzos) { e in VStack { Text(e.label); Text(e.pista) }.tag(e.id) } }.pickerStyle(.inline)
            if let nota { Section(nota) {} }
        } label: { EtiquetaModelo(agente: "claude", nombre: actual.nombre, esfuerzo: esfuerzo, menu: true).suave() }
        .menuStyle(.button).buttonStyle(.plain).menuIndicator(.hidden).fixedSize().accessibilityLabel("Modelo: \(actual.nombre) \(esfuerzo)").accessibilityIdentifier("modelo")
    }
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
    @Environment(\.estrecho) private var estrecho
    var body: some View {
        Menu {
            Picker("Permisos", selection: Binding { actual.id } set: { elegir($0) }) { ForEach(modos) { m in VStack { Text(m.label); if !m.pista.isEmpty { Text(m.pista) } }.tag(m.id) } }.pickerStyle(.inline)
        } label: { HStack(spacing: 5) { Circle().fill(Tono.llamado(actual.tono)).frame(width: 7, height: 7); if !estrecho { Text(actual.label).lineLimit(1) }; Icono("down", 12) }.suave() }
        .menuStyle(.button).buttonStyle(.plain).menuIndicator(.hidden).fixedSize().help(actual.label).accessibilityLabel("Permisos: \(actual.label)")
    }
}
