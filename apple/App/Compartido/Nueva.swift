import OrquestaKit
import OrquestaUI
import SwiftUI

/// Empezar una sesión, como en la web: en el centro, dónde y con qué agente; abajo, el encargo con sus adjuntos, el modelo y los permisos.
struct NuevaVista: View {
    let proyecto: String?
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var elegida
    @AppStorage("nuevaAgente") private var agente = "claude"
    @AppStorage("nuevaModo") private var permisos = "auto"
    @AppStorage("nuevaModelo") private var modelo = ""
    @AppStorage("nuevaRazonamiento") private var razonamiento = ""
    @State private var donde = idChats
    @State private var nombre = ""
    @State private var rama = true
    @State private var agentes: [Agente] = []
    @State private var ocupado = false
    @State private var soltando = false
    /// En el Mac, siempre empieza elegido este Mac.
    @State private var enMac = true

    private var sitio: Sitio? { app.sitios.first { $0.esMac == enMac } ?? app.sitios.first }
    private var tienda: Tienda { sitio?.tienda ?? elegida }
    /// Lo adjuntado está subido a un sitio concreto: cada uno lleva su borrador.
    private func borrador(_ mac: Bool) -> String { app.claveBorrador + (mac ? "/nueva-mac" : "/nueva") }

    var body: some View {
        let clave = borrador(sitio?.esMac == true)
        let reales = proyectosVisibles(app.lista.proyectos, []), elegido = agentes.first { $0.id == agente }, p = reales.first { $0.id == donde }
        VStack(spacing: 0) {
            ScrollView {
                VStack(spacing: 8) {
                    Marca(agente).foregroundStyle(Tono.agente(agente)).frame(width: 36, height: 36).frame(width: 64, height: 64).background(Tono.s2, in: .rect(cornerRadius: 16))
                    Text(nombreAgente(agente)).font(Letra.titulo).foregroundStyle(Tono.fuerte).padding(.top, 6)
                    Text(p.map { rutaCorta($0.path) } ?? "En una carpeta propia, sin proyecto").font(Letra.de(12.5)).foregroundStyle(Tono.t2).padding(.bottom, 6)
                    eleccion("Dónde", $donde) { ForEach(reales) { Text($0.name).tag($0.id) }; Divider(); Text("Chat suelto, sin proyecto").tag(idChats) } etiqueta: {
                        if let p { IconoProyecto(p); Text(p.name) } else { Icono("message", 15); Text("Chat suelto, sin proyecto") }
                    }
                    if app.sitios.count > 1 {
                        HStack(spacing: 2) { ForEach(app.sitios.reversed()) { opcion($0) } }.padding(3).background(Tono.s1, in: .rect(cornerRadius: 10)).overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(Tono.borde) }
                    }
                    eleccion("Agente", $agente) { if agentes.isEmpty { Text(nombreAgente(agente)).tag(agente) }; ForEach(agentes) { Text($0.installed ? $0.label : "\($0.label) (no instalado)").tag($0.id) } } etiqueta: {
                        Marca(agente).foregroundStyle(Tono.agente(agente)).frame(width: 15, height: 15); Text(nombreAgente(agente))
                    }
                    if elegido?.installed == false { Text("\(elegido!.label) no está instalado en \(sitio?.nombre ?? "el servidor").").font(Letra.nota).foregroundStyle(Tono.aviso) }
                    else if elegido?.loggedIn == false { Text("\(elegido!.label) no tiene la sesión iniciada en \(sitio?.nombre ?? "el servidor"): \(sitio?.esMac == true ? "abre la Terminal y escribe claude auth login" : "hazlo desde la web, en Servidor › Agentes").").font(Letra.nota).foregroundStyle(Tono.aviso).multilineTextAlignment(.center) }
                    TextField("Título", text: $nombre, prompt: Text("Título (opcional: si no, sale de tu primer mensaje)")).campo().font(Letra.boton)
                    if donde != idChats {
                        Toggle(isOn: $rama) {
                            HStack(alignment: .firstTextBaseline, spacing: 9) {
                                Icono("branch", 14).foregroundStyle(Tono.t2)
                                VStack(alignment: .leading, spacing: 3) { Text("Rama propia y pull request").font(Letra.boton.weight(.medium)); Text("Trabaja en una copia aparte y te abre una pull request para que la revises. Si la carpeta no usa git, trabaja en ella.").font(Letra.nota).foregroundStyle(Tono.t2) }
                                Spacer(minLength: 8)
                            }
                        }.toggleStyle(.switch).tint(Tono.t2).padding(.top, 8)
                    }
                    if ocupado { HStack(spacing: 8) { PuntoEstado(.trabaja); Text(app.mudanzas.trayendoUno.map { "Trayendo \($0)…" } ?? "Arrancando \(nombreAgente(agente))…") }.font(Letra.boton).foregroundStyle(Tono.t2).padding(.top, 8) }
                }.padding(20).frame(maxWidth: 420).frame(maxWidth: .infinity)
            }.defaultScrollAnchor(.center, for: .alignment).scrollBounceBehavior(.basedOnSize)
            CajaEscribir(clave: clave, sesion: nil, pista: "¿Qué hacemos?", soltando: soltando, bloqueada: ocupado || elegido?.installed == false, enfocar: 0) { _ in empezar(clave) } izquierda: {
                if agente == "claude" { MenuModelo(actual: modeloActual(elegido: modelo, visto: nil, esfuerzo: razonamiento, tienda.modelos)) { modelo = $0 } razonar: { razonamiento = $0 } }
            } derecha: {
                if agente == "claude" { MenuModos(modos: modosClaude, actual: modo(permisos)) { permisos = $0 } }
            }.frame(maxWidth: anchoColumna).padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 16)
        }
        .background(Tono.fondo).modifier(Soltar(encima: $soltando) { adjuntar($0, en: clave, sesion: nil, app, tienda) })
        .navigationTitle("Nueva sesión")
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        #endif
        .onAppear { donde = proyecto ?? reales.first?.id ?? idChats }
        .task(id: sitio?.esMac) { agentes = (try? await tienda.api.agentes()) ?? [] }
        .environment(tienda)
        .accessibilityElement(children: .contain).accessibilityIdentifier("nueva")
    }
    /// En qué ordenador trabajará.
    private func opcion(_ s: Sitio) -> some View {
        let elegida = s.esMac == sitio?.esMac
        return Button {
            guard !elegida else { return }
            // Lo escrito se viene contigo.
            let de = borrador(!s.esMac), a = borrador(s.esMac)
            if app.borradores[a].isEmpty { app.borradores[a] = app.borradores[de]; app.borradores[de] = "" }
            enMac = s.esMac
        } label: {
            HStack(spacing: 7) { Icono(s.icono, 14); Text(s.nombre).lineLimit(1) }.font(Letra.boton.weight(elegida ? .medium : .regular)).foregroundStyle(elegida ? Tono.texto : Tono.t2)
                .frame(maxWidth: .infinity).padding(.vertical, 7).background(elegida ? Tono.s3 : .clear, in: .rect(cornerRadius: 8)).contentShape(.rect)
        }.buttonStyle(.plain).accessibilityLabel("Trabajar en \(s.nombre)").accessibilityIdentifier(s.esMac ? "nueva-en-mac" : "nueva-en-servidor").accessibilityAddTraits(elegida ? .isSelected : [])
    }
    /// Una elección a todo el ancho (`.pick` de la web).
    private func eleccion(_ titulo: String, _ v: Binding<String>, @ViewBuilder _ opciones: () -> some View, @ViewBuilder etiqueta: () -> some View) -> some View {
        Menu { Picker(titulo, selection: v, content: opciones).pickerStyle(.inline).labelsHidden() } label: {
            HStack(spacing: 8) { etiqueta(); Spacer(minLength: 0); Icono("updown", 13).foregroundStyle(Tono.t2) }.lineLimit(1).font(Letra.boton).foregroundStyle(Tono.texto)
                .padding(.horizontal, 12).padding(.vertical, 9).frame(maxWidth: .infinity).background(Tono.s2, in: .rect(cornerRadius: 9)).overlay { RoundedRectangle(cornerRadius: 9).strokeBorder(Tono.borde) }.contentShape(.rect)
        }.menuStyle(.button).buttonStyle(.plain).menuIndicator(.hidden).accessibilityLabel(titulo)
    }
    private func empezar(_ clave: String) {
        ocupado = true
        let texto = app.borradores[clave].trimmingCharacters(in: .whitespacesAndNewlines), adjuntos = app.borradores.adjuntos(clave)
        var o: [String: JSON] = ["projectId": .texto(donde), "prompt": .texto(texto), "attachments": .lista(adjuntos.map { .texto($0.path) }), "agent": .texto(agente)]
        if !nombre.allSatisfy(\.isWhitespace) { o["name"] = .texto(nombre) }
        if donde != idChats, rama { o["branch"] = "auto" }
        if agente == "claude" {
            o["mode"] = .texto(permisos)
            if !modelo.isEmpty { o["model"] = .texto(modelo) }
            if !razonamiento.isEmpty { o["effort"] = .texto(razonamiento) }
        }
        let tienda = tienda, sitio = sitio, pedido = o
        Task {
            await tienda.hacer {
                var o = pedido
                if let sitio { o["projectId"] = .texto(try await app.proyecto(donde, en: sitio)) }
                let s = try await $0.crearSesion(.objeto(o)); app.borradores.vaciar(clave); app.sustituir(por: .sesion(s.id))
            }
            ocupado = false
        }
    }
}
