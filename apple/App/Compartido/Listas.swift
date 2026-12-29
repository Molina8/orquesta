import OrquestaKit
import OrquestaUI
import SwiftUI

/// Proyectos con sus sesiones y, colgando, sus hijas; o todas las sesiones por estado.
struct ListaSesiones: View {
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    @AppStorage("agrupar") private var porEstado = false
    @AppStorage("orden") private var orden = Orden.manual
    @State private var plegadas: Set<String> = []

    var body: some View {
        let todo = app.lista, rango: (Sesion) -> Int = { app.indicador($0).rango }
        let l = ordenar(ordenadas(todo.sesiones), orden, rango: rango), proyectos = ordenar(todo.proyectos, l, orden, rango: rango), arbol = Arbol(l)
        VStack(spacing: 0) {
            HStack(spacing: 4) {
                Selector("Agrupar", $porEstado, [(false, "Proyectos"), (true, "Estado")], estirado: false)
                Spacer(minLength: 0)
                Menu {
                    Picker("Ordenar proyectos", selection: $orden) { ForEach(Orden.allCases, id: \.self) { o in VStack { Text(o.titulo); Text(o.pista) }.tag(o) } }.pickerStyle(.inline)
                } label: { HStack(spacing: 4) { Icono("sort", 14); Text(orden.titulo) }.font(Letra.de(12.5)).foregroundStyle(Tono.t2).suave() }
                    .menuStyle(.button).buttonStyle(.plain).menuIndicator(.hidden).fixedSize().accessibilityLabel("Ordenar: \(orden.titulo)")
                if esMac { Button { app.abrir(.nueva(nil)) } label: { Icono("plus", 16).foregroundStyle(Tono.t2).suave(lado: 28) }.buttonStyle(.plain).help("Nueva sesión (⌘N)").accessibilityLabel("Nueva sesión") }
            }.padding(.horizontal, 12).padding(.top, 10).padding(.bottom, 6)
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    if !app.sitios.contains(where: \.tienda.lista) { ProgressView().frame(maxWidth: .infinity).padding(40) }
                    else if porEstado { PorEstado(sesiones: l, proyectos: proyectos) }
                    else {
                        ForEach(proyectos) { p in
                            let suyas = l.filter { $0.projectId == p.id }
                            VStack(alignment: .leading, spacing: 0) {
                                CabeceraProyecto(p: p, sesiones: suyas).environment(app.sitios.first { $0.tienda.proyectos.contains { $0.id == p.id } }?.tienda ?? tienda)
                                if !p.collapsed { ForEach(aplanar(arbol.raices(p.id), arbol)) { n in FilaSesion(s: n.s, nivel: n.nivel, hijas: arbol.hijas(n.s.id).count, plegada: plegadas.contains(n.s.id)) { plegadas.formSymmetricDifference([n.s.id]) }.environment(app.sitio(de: n.s.id)?.tienda ?? tienda) } }
                            }
                            .padding(.top, 3).padding(.bottom, p.collapsed || suyas.isEmpty ? 3 : 9)
                            .overlay(alignment: .top) { if p.id != proyectos.first?.id { Tono.borde.frame(height: 1) } }
                        }
                        if proyectos.isEmpty { Text("Aún no hay proyectos. De momento se crean desde la web.").font(Letra.boton).foregroundStyle(Tono.t2).padding(12) }
                    }
                }.padding(.horizontal, 8).padding(.top, 2).padding(.bottom, 20)
            }.scrollIndicators(.never)
        }
    }
    private struct Nodo: Identifiable { let s: Sesion; let nivel: Int; var id: String { s.id } }
    private func aplanar(_ l: [Sesion], _ a: Arbol, _ nivel: Int = 0) -> [Nodo] { l.flatMap { s in [Nodo(s: s, nivel: nivel)] + (plegadas.contains(s.id) || nivel > 5 ? [] : aplanar(a.hijas(s.id), a, nivel + 1)) } }
}

private struct PorEstado: View {
    let sesiones: [Sesion], proyectos: [Proyecto]
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    private let grupos: [(String, [Indicador])] = [("Te necesitan", [.teNecesita]), ("Trabajando", [.trabajando, .arrancando]), ("En pausa", [.enPausa]), ("Por revisar", [.porRevisar, .fallo]), ("En reposo", [.reposo]), ("Cerradas", [.cerrada])]
    var body: some View {
        ForEach(grupos, id: \.0) { titulo, cuales in
            let l = sesiones.filter { cuales.contains(app.indicador($0)) }.sorted { ($0.lastActivity ?? 0) > ($1.lastActivity ?? 0) }
            if !l.isEmpty {
                RotuloGrupo(titulo, l.count)
                ForEach(l) { s in FilaSesion(s: s, proyecto: proyectos.first { $0.id == s.projectId }?.name).environment(app.sitio(de: s.id)?.tienda ?? tienda) }
            }
        }
    }
}
struct RotuloGrupo: View {
    let titulo: String, cuantas: Int
    init(_ t: String, _ n: Int) { titulo = t; cuantas = n }
    var body: some View { HStack(spacing: 8) { Text(titulo).fontWeight(.semibold).foregroundStyle(Tono.t2); Text("\(cuantas)").foregroundStyle(Tono.t3) }.font(Letra.nota).padding(.horizontal, 6).padding(.top, 14).padding(.bottom, 4).accessibilityAddTraits(.isHeader) }
}

private struct CabeceraProyecto: View {
    let p: Proyecto, sesiones: [Sesion]
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    /// Con el proyecto plegado, lo más urgente de dentro.
    private var urgente: Punto? { let i = sesiones.map(app.indicador); return [Indicador.teNecesita, .fallo, .trabajando, .porRevisar].first(where: i.contains)?.punto }
    @State private var encima = false
    var body: some View {
        Button { if sesiones.isEmpty { app.abrir(.nueva(p.id)) } else { plegar() } } label: {
            HStack(spacing: 7) {
                Icono("right", 13).foregroundStyle(Tono.t3).rotationEffect(.degrees(p.collapsed ? 0 : 90)).opacity(sesiones.isEmpty ? 0 : 1)
                IconoProyecto(p)
                Text(p.name).font(Letra.fila.weight(sesiones.isEmpty ? .medium : .semibold)).foregroundStyle(sesiones.isEmpty ? Tono.t2 : Tono.texto).lineLimit(1)
                Spacer(minLength: 4)
                HStack(spacing: 6) {
                    if p.collapsed, let u = urgente { PuntoEstado(u) }
                    if !sesiones.isEmpty { Text("\(sesiones.count)").font(Letra.nota.weight(.medium)).foregroundStyle(Tono.t3).monospacedDigit() }
                }.opacity(encima ? 0 : 1).padding(.trailing, esMac ? 0 : 28)
            }.padding(.leading, 4).padding(.trailing, 6).padding(.vertical, 7)
        }.buttonStyle(Fila()).accessibilityValue(p.collapsed ? "Plegado" : "Desplegado")
        .overlay(alignment: .trailing) {
            // En el Mac, como en la web, sale al pasar por encima.
            Button { app.abrir(.nueva(p.id)) } label: { Icono("plus", 14).foregroundStyle(Tono.t2).suave(lado: 24) }.buttonStyle(.plain).padding(.trailing, 4).opacity(encima || !esMac ? 1 : 0).help("Nueva sesión aquí").accessibilityLabel("Nueva sesión en \(p.name)")
        }
        .onHover { if esMac { encima = $0 } }
        .contextMenu {
            Button("Nueva sesión") { app.abrir(.nueva(p.id)) }
            Button(p.collapsed ? "Desplegar" : "Plegar", action: plegar)
        }
    }
    private func plegar() { Task { await tienda.hacer { try await $0.plegar(p.id, !p.collapsed) } } }
}

struct FilaSesion: View {
    let s: Sesion
    /// Lo hondo que está en el árbol de su proyecto; sin él, es una lista suelta (por estado).
    var nivel: Int?
    var hijas = 0, plegada = false, proyecto: String?
    var plegar: () -> Void = {}
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    var body: some View {
        let ind = tienda.indicador(s), abierta = app.abierta == .sesion(s.id), mudanza = app.mudanzas.sesiones[s.id]
        let linea = mudanza.map { "Moviendo a \($0.a): " + $0.paso.texto } ?? subtituloSesion(s, ind)
        let borrador = !abierta && s.pending.isEmpty && app.borradores.claves.contains(app.claveBorrador + "/" + s.id)
        Button { app.abrir(.sesion(s.id)) } label: {
            HStack(spacing: 9) {
                IconoSesion(s, punto: ind.punto, fondo: fondoLista)
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 5) {
                        if s.pinned { Icono("pin", 11).foregroundStyle(Tono.t3) }
                        if s.role == "directora" { Icono("batuta", 12).foregroundStyle(Tono.cola) }
                        Text(s.name).font(Letra.fila.weight(.medium)).lineLimit(1)
                    }
                    HStack(spacing: 5) {
                        if esMac || app.sitios.count > 1, let sitio = app.sitio(de: s.id) { IconoSitio(sitio) }
                        Text("\(Text(proyecto.map { $0 + " · " } ?? "").foregroundStyle(Tono.t3))\(Text(borrador ? "Borrador · " : "").foregroundStyle(Tono.aviso))\(linea)").font(Letra.nota).foregroundStyle(Tono.t2).lineLimit(1)
                    }
                }.foregroundStyle(s.estado == .cerrada ? Tono.t3 : Tono.texto)
                Spacer(minLength: 0)
                if hijas > 0 { Color.clear.frame(width: 34, height: 1) }
                else if ind != .trabajando { TimelineView(.everyMinute) { _ in Text(hace(s.lastActivity)).font(Letra.menuda).foregroundStyle(Tono.t3).monospacedDigit() } }
            }.padding(.leading, 6).padding(.trailing, 7).padding(.vertical, 5)
        }.buttonStyle(Fila(elegida: abierta && esMac)).accessibilityIdentifier("sesion-\(s.name)")
        .overlay(alignment: .trailing) {
            if hijas > 0 {
                Button(action: plegar) { HStack(spacing: 2) { Text("\(hijas)").monospacedDigit(); Icono("right", 12).rotationEffect(.degrees(plegada ? 0 : 90)) }.font(Letra.nota).foregroundStyle(Tono.t2).suave() }
                    .buttonStyle(.plain).accessibilityLabel(plegada ? "Ver sus \(hijas) hijas" : "Plegar sus \(hijas) hijas")
            }
        }
        .padding(.vertical, 1).padding(.leading, nivel.map { 18 + CGFloat($0) * 23 } ?? 0)
        .background(alignment: .leading) { if let nivel { Ramas(nivel: nivel, elegida: abierta && esMac) } }
        .modifier(MenuSesion(s: s, sitio: .contextual))
    }
}
/// Dónde trabaja una sesión, en pequeño: una pantalla si es en este Mac, un servidor si es en el servidor.
struct IconoSitio: View {
    let sitio: Sitio
    init(_ s: Sitio) { sitio = s }
    var body: some View {
        Icono(sitio.icono, 12).foregroundStyle(sitio.esMac ? Tono.trabajo : Tono.t3).help("Trabaja en \(sitio.nombre)")
            .accessibilityElement().accessibilityLabel("En \(sitio.nombre)").accessibilityIdentifier(sitio.esMac ? "en-el-mac" : "en-el-servidor")
    }
}
/// Las líneas que unen una sesión con su proyecto y con su madre; en la abierta, la marca.
private struct Ramas: View {
    let nivel: Int, elegida: Bool
    var body: some View {
        ZStack(alignment: .leading) {
            ForEach(0...nivel, id: \.self) { n in Tono.borde2.frame(width: 1).padding(.leading, 10 + CGFloat(n) * 23) }
            if elegida { Capsule().fill(Tono.texto).frame(width: 2).padding(.vertical, 7).padding(.leading, 9.5 + CGFloat(nivel) * 23) }
        }.accessibilityHidden(true)
    }
}
#if os(macOS)
let esMac = true
let fondoLista = Tono.lateral
#else
let esMac = false
let fondoLista = Tono.fondo
#endif

/// Renombrar, fijar, cerrar, archivar y borrar: igual en la lista (menú contextual) y en el chat (botón «Más»).
struct MenuSesion: ViewModifier {
    /// Dónde sale el menú: al pulsar con el botón derecho, en la barra del iPhone o al pulsar lo que envuelve.
    enum Sitio { case contextual, barra, propio }
    let s: Sesion, sitio: Sitio
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    @State private var renombrando = false
    @State private var nombre = ""
    @State private var archivando = false
    @State private var borrando = false
    @State private var trabajoSinLlevar: String?
    @State private var parando = false

    func body(content: Content) -> some View {
        Group {
            switch sitio {
            case .contextual: content.contextMenu { opciones }
            case .propio: Menu { opciones } label: { content }.menuStyle(.button).buttonStyle(.plain).menuIndicator(.hidden)
            case .barra: content.toolbar { ToolbarItem(placement: .primaryAction) { Menu { opciones } label: { Label("Más", systemImage: "ellipsis") }.tint(Tono.texto).accessibilityIdentifier("mas") } }
            }
        }
        .alert("Renombrar sesión", isPresented: $renombrando) {
            TextField("Nombre", text: $nombre)
            Button("Cancelar", role: .cancel) {}
            Button("Guardar") { let n = nombre.trimmingCharacters(in: .whitespacesAndNewlines); if !n.isEmpty { hacer("rename", ["name": .texto(n)]) } }
        }
        .alert("¿Archivar «\(s.name)»?", isPresented: $archivando) {
            Button("Cancelar", role: .cancel) {}
            Button("Archivar") { app.cerrar(s.id); hacer("archive") }
        } message: { Text("La encontrarás en el Historial de la web y podrás recuperarla.") }
        .alert("¿Borrar «\(s.name)» para siempre?", isPresented: $borrando) {
            Button("Cancelar", role: .cancel) {}
            Button("Borrar", role: .destructive) { borrar(false) }
        } message: { Text("Se borra de Orquesta y también la conversación guardada del agente." + (s.projectId == idChats ? " También su carpeta, con lo que haya dentro." : "") + " No se puede deshacer.") }
        .alert("¿Parar sus tareas para moverla?", isPresented: $parando) {
            Button("Cancelar", role: .cancel) {}
            Button("Parar y mover") { app.mover(s) }
        } message: { Text(avisoTareas(s)) }
        .alert("¿Borrar también su trabajo?", isPresented: Binding { trabajoSinLlevar != nil } set: { if !$0 { trabajoSinLlevar = nil } }) {
            Button("Cancelar", role: .cancel) {}
            Button("Borrar igualmente", role: .destructive) { borrar(true) }
        } message: { Text((trabajoSinLlevar ?? "") + ". Si la borras, ese trabajo se pierde.") }
    }
    @ViewBuilder private var opciones: some View {
        Button("Renombrar", systemImage: "pencil") { nombre = s.name; renombrando = true }
        Button(s.pinned ? "Dejar de fijar" : "Fijar arriba", systemImage: "pin") { hacer("pin", ["pinned": .bool(!s.pinned)]) }
        if s.estado == .enPausa { Button("Empezar ya", systemImage: "play") { hacer("start") } }
        else if s.alive { Button("Cerrar \(nombreAgente(s.agent))", systemImage: "stop") { hacer("kill") } }
        else { Button("Reanudar", systemImage: "play") { hacer("resume") } }
        if let de = app.sitio(de: s.id), let a = app.otroSitio(que: de), porQueNoSeMueve(s, entre: tienda.sesiones) == nil {
            Divider()
            Button("Mover a \(a.nombre)", systemImage: a.simbolo) { if s.bgTasks > 0 { parando = true } else { app.mover(s) } }.disabled(app.mudanzas.sesiones[s.id] != nil)
        }
        Divider()
        Button("Archivar", systemImage: "archivebox") { archivando = true }
        Button("Borrar", systemImage: "trash", role: .destructive) { borrando = true }
    }
    private func hacer(_ a: String, _ c: JSON = [:]) { Task { await tienda.accion(s, a, c) } }
    private func borrar(_ forzar: Bool) {
        Task {
            do { try await tienda.api.borrarSesion(s.id, forzar: forzar); app.cerrar(s.id) }
            catch ErrorAPI.servidor(409, let m) where !forzar { trabajoSinLlevar = m }
            catch { tienda.fallar(error) }
        }
    }
}

func avisoTareas(_ s: Sesion) -> String { "Tiene \(s.bgTasks == 1 ? "una tarea" : "\(s.bgTasks) tareas") en segundo plano, y no se pueden llevar a otro ordenador: se paran. La conversación y los archivos van enteros." }

// ---------- bots ----------
struct ListaBotsVista: View {
    @Environment(Tienda.self) private var tienda
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 1) {
                if let bots = tienda.bots {
                    let s = SeccionesBots(bots)
                    if !s.fijadas.isEmpty {
                        LazyVGrid(columns: [GridItem(.adaptive(minimum: esMac ? 84 : 96), spacing: 2)], spacing: 2) { ForEach(s.fijadas) { BotVista(b: $0, grande: true) } }
                        if s.sueltas.count + s.grupos.count > 0 { Divider().padding(.vertical, 6) }
                    }
                    ForEach(s.sueltas) { BotVista(b: $0) }
                    ForEach(s.grupos) { g in RotuloGrupo(g.nombre, g.bots.count); ForEach(g.bots) { BotVista(b: $0) } }
                    if bots.isEmpty { Text("Un bot es un asistente fijo: le hablas en su chat, trabaja en sus proyectos y hace sus rutinas a su hora. De momento se crean desde la web.").font(Letra.boton).foregroundStyle(Tono.t2).padding(12) }
                } else { ProgressView().frame(maxWidth: .infinity).padding(40) }
            }.padding(.horizontal, 10).padding(.bottom, 20)
        }.refreshable { tienda.recargarBots() }
    }
}
private struct BotVista: View {
    let b: Bot
    var grande = false
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    @ScaledMetric private var lado: CGFloat = esMac ? 42 : 52
    var body: some View {
        let t = trabajos(de: b.id, en: tienda.sesiones), e = estadoBot(t, tienda.ultimos), p = puntoBot(t, tienda.ultimos), chat = tienda.sesion(b.chatId)
        let muneco = Muneco(b, pose: e.pose, lado: grande ? lado * 1.35 : lado).overlay(alignment: .bottomTrailing) { if let p { PuntoEstado(p).padding(2).background(fondoLista, in: .circle).offset(x: -2, y: -4) } }
        Button { Task { await app.abrir(b) } } label: {
            if grande { VStack(spacing: 4) { muneco; Text(b.nombre).font(Letra.nota).lineLimit(1) }.frame(maxWidth: .infinity).padding(.vertical, 9) }
            else {
                HStack(spacing: 12) {
                    muneco
                    VStack(alignment: .leading, spacing: 2) { Text(b.nombre).font(Letra.fila.weight(.medium)); Text(linea(chat, p)).font(Letra.nota).foregroundStyle(Tono.t2) }.lineLimit(1)
                    Spacer(minLength: 0)
                    TimelineView(.everyMinute) { _ in Text(hace(chat?.lastActivity)).font(Letra.menuda).foregroundStyle(Tono.t3) }
                }.padding(.horizontal, 6).padding(.vertical, 6)
            }
        }.buttonStyle(Fila(elegida: esMac && b.chatId != nil && app.abierta == .sesion(b.chatId!))).accessibilityIdentifier("bot-\(b.nombre)")
    }
    private func linea(_ chat: Sesion?, _ p: Punto?) -> String {
        if let chat, chat.ocupada || !chat.pending.isEmpty || chat.estado == .arrancando { return subtituloSesion(chat, tienda.indicador(chat)) }
        if p == .pregunta { return esperas(de: b.id, chat: b.chatId ?? "", en: tienda.sesiones).first.map { "\($0.sesion.name): \($0.pendiente.map(titular) ?? "te necesita")" } ?? "Te necesita" }
        if p == .trabaja { return "Trabajando…" }
        return b.rol
    }
}
