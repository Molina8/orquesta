import OrquestaKit
import OrquestaUI
import SwiftUI

/// Lo que espera tu respuesta: un permiso, una pregunta, un plan o un secreto.
struct PendienteVista: View {
    let s: Sesion, p: Pendiente
    var body: some View {
        switch p.kind {
        case .permiso: Permiso(s: s, p: p)
        case .pregunta: Pregunta(s: s, p: p)
        case .plan: Plan(s: s, p: p)
        case .secreto: Secreto(s: s, p: p)
        }
    }
}

/// Manda la decisión y, mientras, no deja pulsar dos veces.
@MainActor private struct Decidir {
    let tienda: Tienda, s: Sesion, p: Pendiente, ocupado: Binding<Bool>
    func callAsFunction(_ c: [String: JSON], hecho: @escaping @MainActor () -> Void = {}) { ocupado.wrappedValue = true; Task { if await tienda.decidir(s, p, c) { hecho() } else { ocupado.wrappedValue = false } } }
}

private struct Permiso: View {
    let s: Sesion, p: Pendiente
    @Environment(Tienda.self) private var tienda
    @State private var negando = false
    @State private var motivo = ""
    @State private var ocupado = false
    @State private var detalle = false
    var body: some View {
        let decidir = Decidir(tienda: tienda, s: s, p: p, ocupado: $ocupado), r = resumenPermiso(p)
        Tarjeta("shield", "Permiso", p.tool.hasPrefix("mcp__") ? p.tool.components(separatedBy: "__")[1] : p.tool) {
            Text("Quiere " + minuscula(r.titulo)).font(Letra.chat.weight(.semibold)).foregroundStyle(Tono.fuerte)
            if let d = r.detalle, !d.isEmpty {
                if detalle || ["Bash", "Edit", "Write", "MultiEdit"].contains(p.tool) { Salida(texto: "", cabecera: d) } else { Button("Ver detalle") { detalle = true }.buttonStyle(.plain).font(Letra.nota).foregroundStyle(Tono.t2) }
            }
            if negando { TextField("Por qué no (opcional): el agente lo leerá", text: $motivo, axis: .vertical).campo() }
            EnFilas {
                if negando {
                    Button("Denegar") { decidir(["behavior": "deny", "message": motivo.isEmpty ? .nulo : .texto(motivo)]) }.buttonStyle(Boton(.negar))
                    Button("Volver") { negando = false }.buttonStyle(Boton())
                } else {
                    Button("Permitir") { decidir(["behavior": "allow"]) }.buttonStyle(Boton(.principal)).accessibilityIdentifier("permitir")
                    if !p.suggestions.isEmpty { Button("Permitir siempre") { decidir(["behavior": "allow", "always": .bool(true)]) }.buttonStyle(Boton()).help("No volverá a preguntar por esto en este proyecto") }
                    Button("Denegar") { negando = true }.buttonStyle(Boton(.negar))
                }
            }.disabled(ocupado)
        }
    }
}

private struct Pregunta: View {
    let s: Sesion, p: Pendiente
    @Environment(Tienda.self) private var tienda
    @State private var r: Respuestas
    @State private var ocupado = false
    init(s: Sesion, p: Pendiente) { self.s = s; self.p = p; _r = State(initialValue: Respuestas(p)) }
    var body: some View {
        let decidir = Decidir(tienda: tienda, s: s, p: p, ocupado: $ocupado)
        Tarjeta("question", "Pregunta", r.preguntas.first?.cabecera ?? "") {
            ForEach(r.preguntas) { q in
                VStack(alignment: .leading, spacing: 2) {
                    Text(q.texto).font(Letra.chat.weight(.semibold)).foregroundStyle(Tono.fuerte).padding(.bottom, 4)
                    ForEach(q.opciones) { o in opcion(q, o.id, o.titulo, o.descripcion, o.recomendada) }
                    opcion(q, Respuestas.otra, "Otra respuesta", "", false)
                    if r.elegida(q.id, Respuestas.otra) { TextField("Escribe tu respuesta", text: Binding { r.otras[q.id] ?? "" } set: { r.otras[q.id] = $0 }, axis: .vertical).campo() }
                }
            }
            EnFilas {
                Button("Responder") { decidir(["answers": .objeto(r.paraEnviar().mapValues(JSON.texto))]) }.buttonStyle(Boton(.principal)).accessibilityIdentifier("responder")
                Button("Saltar") { decidir(["behavior": "deny", "message": "El usuario prefiere no responder ahora."]) }.buttonStyle(Boton())
            }.disabled(ocupado)
        }
    }
    private func opcion(_ q: Respuestas.Pregunta, _ id: String, _ titulo: String, _ nota: String, _ recomendada: Bool) -> some View {
        let si = r.elegida(q.id, id)
        return Button { r.pulsar(q.id, id) } label: {
            HStack(alignment: .firstTextBaseline, spacing: 9) {
                Image(systemName: q.varias ? (si ? "checkmark.square.fill" : "square") : si ? "largecircle.fill.circle" : "circle").foregroundStyle(si ? Tono.texto : Tono.t3)
                VStack(alignment: .leading, spacing: 1) { Text("\(titulo)\(Text(recomendada ? " (recomendada)" : "").foregroundStyle(Tono.t2))"); if !nota.isEmpty { Text(nota).font(Letra.nota).foregroundStyle(Tono.t2) } }
                Spacer(minLength: 0)
            }.font(Letra.boton).padding(.vertical, 6).contentShape(.rect)
        }.buttonStyle(.plain).accessibilityAddTraits(si ? .isSelected : [])
    }
}

private struct Plan: View {
    let s: Sesion, p: Pendiente
    @Environment(Tienda.self) private var tienda
    @State private var pidiendo = false
    @State private var cambios = ""
    @State private var ocupado = false
    var body: some View {
        let decidir = Decidir(tienda: tienda, s: s, p: p, ocupado: $ocupado)
        Tarjeta("list", "Plan", "listo para revisar") {
            MarkdownVista(p.input["plan"].cadena ?? "")
            if pidiendo { TextField("Qué cambiarías del plan", text: $cambios, axis: .vertical).campo() }
            EnFilas {
                if pidiendo {
                    Button("Enviar cambios") { decidir(["behavior": "deny", "message": .texto(cambios)]) }.buttonStyle(Boton(.principal)).disabled(cambios.allSatisfy(\.isWhitespace))
                    Button("Volver") { pidiendo = false }.buttonStyle(Boton())
                } else {
                    Button("Aprobar") { decidir(["behavior": "allow"]) }.buttonStyle(Boton(.principal)).accessibilityIdentifier("aprobar")
                    Button("Pedir cambios") { pidiendo = true }.buttonStyle(Boton())
                }
            }.disabled(ocupado)
        }
    }
}

/// Las direcciones sueltas, como enlaces de Markdown.
private func conEnlaces(_ t: String) -> String {
    let direccion = #/https:\/\/[^\s<>"']+[^\s<>"'.,;:)]/#
    return t.replacing(direccion) { "<" + $0.output + ">" }
}

/// El valor va directo al servidor, que lo guarda cifrado; el agente solo recibe «hecho».
private struct Secreto: View {
    let s: Sesion, p: Pendiente
    @Environment(Tienda.self) private var tienda
    @State private var valor = ""
    @State private var otro = false
    @State private var soloProyecto = true
    @State private var enEnv = true
    @State private var ocupado = false
    var body: some View {
        let decidir = Decidir(tienda: tienda, s: s, p: p, ocupado: $ocupado), i = p.input, guardado = i["guardado"].si && !otro, limpio = valor.trimmingCharacters(in: .whitespacesAndNewlines)
        Tarjeta("lock", "Secreto", i["nombre"].cadena ?? "") {
            Text(i["motivo"].cadena ?? "Necesita \(i["nombre"].cadena ?? "una clave")").font(Letra.chat.weight(.semibold)).foregroundStyle(Tono.fuerte)
            if let d = i["donde"].cadena, !d.isEmpty { MarkdownVista("Se consigue en " + conEnlaces(d)).font(Letra.nota).foregroundStyle(Tono.t2) }
            if guardado { Label("Ya lo tienes en la bóveda.", systemImage: "checkmark.circle").font(Letra.nota).foregroundStyle(Tono.t2) }
            else {
                SecureField("Valor", text: $valor, prompt: Text("Pega aquí el valor")).campo().accessibilityIdentifier("secreto")
                Label("Se guarda cifrado en el servidor. La IA no lo verá.", systemImage: "checkmark.shield").font(Letra.nota).foregroundStyle(Tono.t2)
                if i["proyecto"].si { Toggle("Solo para este proyecto", isOn: $soloProyecto).font(Letra.boton) }
                Toggle("Escribirlo en el .env de \(nombreArchivo(i["carpeta"].cadena)), fuera de git", isOn: $enEnv).font(Letra.boton)
            }
            EnFilas {
                if guardado {
                    Button("Usar el guardado") { decidir(["behavior": "allow", "usar": .bool(true), "env": .bool(true)]) }.buttonStyle(Boton(.principal))
                    Button("Dar otro") { otro = true }.buttonStyle(Boton())
                } else { Button("Guardar") { decidir(["behavior": "allow", "valor": .texto(limpio), "ambito": .texto(soloProyecto && i["proyecto"].si ? "proyecto" : "todos"), "env": .bool(enEnv)]) { valor = "" } }.buttonStyle(Boton(.principal)).disabled(limpio.isEmpty) }
                Button("No dar") { decidir(["behavior": "deny"]) }.buttonStyle(Boton(.negar))
            }.disabled(ocupado)
        }
    }
}

/// En el chat de un bot, lo que esperan sus rutinas y sus hijas: se contesta sin salir de aquí.
struct EsperasBot: View {
    let bot, chat: String
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    var body: some View {
        ForEach(esperas(de: bot, chat: chat, en: tienda.sesiones)) { e in
            VStack(alignment: .leading, spacing: 6) {
                Button { app.abrir(.sesion(e.sesion.id)) } label: { HStack(spacing: 7) { PuntoEstado(.pregunta); Text(e.sesion.name).fontWeight(.medium); Text(e.pendiente == nil ? "espera en su terminal" : "te necesita").foregroundStyle(Tono.t2); Icono("right", 12).foregroundStyle(Tono.t3) }.font(Letra.nota).contentShape(.rect) }.buttonStyle(.plain)
                if let p = e.pendiente { PendienteVista(s: e.sesion, p: p) }
            }
        }
    }
}
