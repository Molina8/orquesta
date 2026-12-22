import OrquestaKit
import OrquestaUI
import SwiftUI

/// Proyectos con sus sesiones y, colgando, sus hijas; o todas las sesiones por estado.
struct ListaSesiones: View {
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    @AppStorage("agrupar") private var porEstado = false
    @State private var plegadas: Set<String> = []

    var body: some View {
        let l = tienda.ordenadas, proyectos = proyectosVisibles(tienda.proyectos, l), arbol = Arbol(l)
        ScrollView {
            VStack(alignment: .leading, spacing: 1) {
                Picker("Agrupar", selection: $porEstado) { Text("Proyectos").tag(false); Text("Estado").tag(true) }.pickerStyle(.segmented).labelsHidden().padding(.bottom, 8)
                if !tienda.lista { ProgressView().frame(maxWidth: .infinity).padding(40) }
                else if porEstado { PorEstado(sesiones: l, proyectos: proyectos) }
                else {
                    ForEach(proyectos) { p in
                        let suyas = l.filter { $0.projectId == p.id }
                        CabeceraProyecto(p: p, sesiones: suyas)
                        if !p.collapsed { ForEach(aplanar(arbol.raices(p.id), arbol)) { n in FilaSesion(s: n.s, nivel: n.nivel, hijas: arbol.hijas(n.s.id).count, plegada: plegadas.contains(n.s.id)) { plegadas.formSymmetricDifference([n.s.id]) } } }
                    }
                    if proyectos.isEmpty { Text("Aún no hay proyectos. De momento se crean desde la web.").font(Letra.boton).foregroundStyle(Tono.t2).padding(12) }
                }
            }.padding(.horizontal, 10).padding(.bottom, 20)
        }
    }
    private struct Nodo: Identifiable { let s: Sesion; let nivel: Int; var id: String { s.id } }
    private func aplanar(_ l: [Sesion], _ a: Arbol, _ nivel: Int = 0) -> [Nodo] { l.flatMap { s in [Nodo(s: s, nivel: nivel)] + (plegadas.contains(s.id) || nivel > 5 ? [] : aplanar(a.hijas(s.id), a, nivel + 1)) } }
}

private struct PorEstado: View {
    let sesiones: [Sesion], proyectos: [Proyecto]
    @Environment(Tienda.self) private var tienda
    private let grupos: [(String, [Indicador])] = [("Te necesitan", [.teNecesita]), ("Trabajando", [.trabajando, .arrancando]), ("En pausa", [.enPausa]), ("Por revisar", [.porRevisar, .fallo]), ("En reposo", [.reposo]), ("Cerradas", [.cerrada])]
    var body: some View {
        ForEach(grupos, id: \.0) { titulo, cuales in
            let l = sesiones.filter { cuales.contains(tienda.indicador($0)) }.sorted { ($0.lastActivity ?? 0) > ($1.lastActivity ?? 0) }
            if !l.isEmpty {
                RotuloGrupo(titulo, l.count)
                ForEach(l) { s in FilaSesion(s: s, proyecto: proyectos.first { $0.id == s.projectId }?.name) }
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
    private var urgente: Punto? { let i = sesiones.map(tienda.indicador); return [Indicador.teNecesita, .fallo, .trabajando, .porRevisar].first(where: i.contains)?.punto }
    var body: some View {
        HStack(spacing: 0) {
            Button { if sesiones.isEmpty { app.abrir(.nueva(p.id)) } else { plegar() } } label: {
                HStack(spacing: 8) {
                    Icono("right").font(Letra.menuda.weight(.semibold)).foregroundStyle(Tono.t3).rotationEffect(.degrees(p.collapsed || sesiones.isEmpty ? 0 : 90)).frame(width: 12)
                    IconoProyecto(p)
                    Text(p.name).font(Letra.fila.weight(.semibold)).lineLimit(1)
                    Spacer(minLength: 4)
                    if p.collapsed, let u = urgente { PuntoEstado(u) }
                    if !sesiones.isEmpty { Text("\(sesiones.count)").font(Letra.nota.weight(.medium)).foregroundStyle(Tono.t3).monospacedDigit() }
                }.padding(.horizontal, 6).padding(.vertical, 7)
            }.buttonStyle(Fila()).accessibilityValue(p.collapsed ? "Plegado" : "Desplegado")
            Button { app.abrir(.nueva(p.id)) } label: { Icono("plus").font(Letra.nota).foregroundStyle(Tono.t2).frame(width: 30, height: 30).contentShape(.rect) }.buttonStyle(.plain).accessibilityLabel("Nueva sesión en \(p.name)")
        }.padding(.top, 6)
        .contextMenu {
            Button("Nueva sesión") { app.abrir(.nueva(p.id)) }
            Button(p.collapsed ? "Desplegar" : "Plegar", action: plegar)
        }
    }
    private func plegar() { Task { await tienda.hacer { try await $0.plegar(p.id, !p.collapsed) } } }
}

struct FilaSesion: View {
    let s: Sesion
    var nivel = 0, hijas = 0, plegada = false, proyecto: String?
    var plegar: () -> Void = {}
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    var body: some View {
        let ind = tienda.indicador(s), abierta = app.abierta == .sesion(s.id)
        let borrador = !abierta && s.pending.isEmpty && app.borradores.claves.contains(app.claveBorrador + "/" + s.id)
        HStack(spacing: 0) {
            Button { app.abrir(.sesion(s.id)) } label: {
                HStack(spacing: 10) {
                    IconoSesion(s, punto: ind.punto, fondo: fondoLista)
                    VStack(alignment: .leading, spacing: 2) {
                        HStack(spacing: 5) {
                            if s.pinned { Icono("pin").font(.system(size: 9)).foregroundStyle(Tono.t3) }
                            if s.role == "directora" { Icono("batuta").font(Letra.menuda).foregroundStyle(Tono.cola) }
                            Text(s.name).font(Letra.fila.weight(.medium)).lineLimit(1)
                        }
                        Text("\(Text(proyecto.map { $0 + " · " } ?? "").foregroundStyle(Tono.t3))\(Text(borrador ? "Borrador · " : "").foregroundStyle(Tono.aviso))\(subtituloSesion(s, ind))").font(Letra.nota).foregroundStyle(Tono.t2).lineLimit(1)
                    }.foregroundStyle(s.estado == .cerrada ? Tono.t3 : Tono.texto)
                    Spacer(minLength: 0)
                    if hijas == 0, ind != .trabajando { TimelineView(.everyMinute) { _ in Text(hace(s.lastActivity)).font(Letra.menuda).foregroundStyle(Tono.t3).monospacedDigit() } }
                }.padding(.leading, 7 + CGFloat(nivel) * 18).padding(.trailing, 7).padding(.vertical, 6)
            }.buttonStyle(Fila(elegida: abierta && esMac)).accessibilityIdentifier("sesion-\(s.name)")
            if hijas > 0 {
                Button(action: plegar) { HStack(spacing: 3) { Text("\(hijas)").monospacedDigit(); Icono("right").font(.system(size: 9, weight: .semibold)).rotationEffect(.degrees(plegada ? 0 : 90)) }.font(Letra.nota).foregroundStyle(Tono.t2).frame(minWidth: 30, minHeight: 30).contentShape(.rect) }
                    .buttonStyle(.plain).accessibilityLabel(plegada ? "Ver sus \(hijas) hijas" : "Plegar sus \(hijas) hijas")
            }
        }.modifier(MenuSesion(s: s, contextual: true))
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
    let s: Sesion, contextual: Bool
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    @State private var renombrando = false
    @State private var nombre = ""
    @State private var archivando = false
    @State private var borrando = false
    @State private var trabajoSinLlevar: String?

    func body(content: Content) -> some View {
        Group {
            if contextual { content.contextMenu { opciones } }
            else { content.toolbar { ToolbarItem(placement: .primaryAction) { Menu { opciones } label: { Label("Más", systemImage: "ellipsis") }.accessibilityIdentifier("mas") } } }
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
