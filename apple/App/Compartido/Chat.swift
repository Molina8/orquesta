import OrquestaKit
import OrquestaUI
import SwiftUI

/// El chat de una sesión: lo que has dicho, lo que contesta el agente y lo que hace, plegado en filas con el qué.
struct ChatVista: View {
    let id: String
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    @State private var abajo = true
    @State private var subiendo = false

    var body: some View {
        if let s = tienda.sesion(id) {
            VStack(spacing: 0) {
                if tienda.fase == .caida { Text("Sin conexión con \(tienda.maquina). Reintentando…").font(Letra.nota).foregroundStyle(Tono.aviso).padding(6).frame(maxWidth: .infinity).background(Tono.avisoFondo) }
                BarraTareas(tareas: tareas(de: tienda.items[id] ?? []), trabajando: s.estado == .trabajando)
                mensajes(s)
                Composer(s: s)
            }
            .background(Tono.fondo).navigationTitle(s.name).navigationSubtitle(tienda.proyectos.first { $0.id == s.projectId }?.name ?? "")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .modifier(MenuSesion(s: s, contextual: false))
            .onChange(of: app.enPrimerPlano, initial: true) { _, delante in tienda.mirar(id, visible: delante) }
            .onDisappear { if app.abierta != .sesion(id) { tienda.mirar(nil) } }
            .environment(\.openURL, OpenURLAction { u in
                switch destinoEnlace(u.absoluteString) {
                case .fuera(let x): return .systemAction(x)
                case .vista(let p): tienda.aviso = .init(texto: "Es una web del servidor (puerto \(p)). La vista previa aún no está en la app: ábrela desde la web.", malo: false, sesion: nil); return .handled
                case nil: return .discarded
                }
            })
        } else { ContentUnavailableView(tienda.lista ? "Esa sesión ya no está" : "Cargando…", systemImage: "bubble.left") }
    }

    private static let fin = "fin"
    private func mensajes(_ s: Sesion) -> some View {
        let items = tienda.items[id], (bloques, _) = agruparChat(items ?? [], s), enviados = tienda.bandeja.filter { $0.sesion == id }, quedan = tienda.antes[id] ?? 0
        let trabaja = s.estado == .trabajando || s.estado == .arrancando
        return ScrollViewReader { lector in ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if quedan > 0 {
                    Button(subiendo ? "Cargando mensajes anteriores…" : "Ver mensajes anteriores (\(quedan))") { subiendo = true; Task { await tienda.cargarAnteriores(id); subiendo = false } }.buttonStyle(.plain).font(Letra.boton).foregroundStyle(Tono.t2).disabled(subiendo)
                }
                if items == nil { ProgressView().frame(maxWidth: .infinity).padding(60) }
                else if bloques.isEmpty, enviados.isEmpty, s.pending.isEmpty { Vacio(s: s) }
                ForEach(bloques) { BloqueVista(b: $0, escribiendo: trabaja && s.agent != "claude" && $0 == bloques.last).equatable() }
                ForEach(enviados) { o in
                    VStack(alignment: .trailing, spacing: 4) {
                        Burbuja(texto: o.texto, imagenes: []).opacity(0.55)
                        Text(o.como == .parar && o.enCola ? "Parándolo para enviárselo…" : o.enCola ? "Lo leerá al terminar el paso que está haciendo" : "Enviando…").font(Letra.menuda).foregroundStyle(Tono.t3)
                    }.frame(maxWidth: .infinity, alignment: .trailing)
                }
                if s.pending.isEmpty, trabaja {
                    if let t = tienda.escribiendo[id] { MarkdownVista(t, vivo: true) }
                    else if !enMarcha(bloques.last) { HStack(spacing: 8) { PuntoEstado(.trabaja); Text(s.estado == .arrancando ? "Arrancando…" : "Trabajando…") }.font(Letra.boton).foregroundStyle(Tono.t2) }
                }
                ForEach(s.pending) { PendienteVista(s: s, p: $0) }
                if s.esChatDeBot, let bot = s.batutaId { EsperasBot(bot: bot, chat: id) }
                if s.estado == .reposo, s.bgTasks > 0 { TareasFondo(s: s) }
            }
            .padding(.horizontal, 18).padding(.vertical, 20).frame(maxWidth: anchoColumna + 36).frame(maxWidth: .infinity)
            .overlay(alignment: .bottom) { Color.clear.frame(height: 1).id(Self.fin) }
        }
        .defaultScrollAnchor(.bottom, for: .initialOffset)
        .defaultScrollAnchor(.top, for: .alignment)
        // Pegado al final mientras no subas; si subes, lo nuevo no te mueve de donde lees. Al cargar lo anterior, tampoco.
        .defaultScrollAnchor(abajo || subiendo ? .bottom : .top, for: .sizeChanges)
        .onScrollGeometryChange(for: Vista.self) { Vista($0) } action: { antes, v in
            // Que crezca el chat o cambie el sitio que tiene no despega del final: se vuelve a él del todo.
            if v.contenido != antes.contenido || v.alto != antes.alto { if abajo, !subiendo, v.falta > 1 { Task { lector.scrollTo(Self.fin, anchor: .bottom) } } }
            else if v.falta <= 60 { abajo = true }
            else if v.y < antes.y { abajo = false }
        }
        #if os(iOS)
        .scrollDismissesKeyboard(.interactively)
        #endif
        .overlay(alignment: .bottom) {
            if !abajo { Button { withAnimation { lector.scrollTo(Self.fin, anchor: .bottom) } } label: { Label("Ir al final", systemImage: "arrow.down").font(Letra.nota).padding(.horizontal, 12).padding(.vertical, 7).background(Tono.alzado, in: .capsule).overlay { Capsule().strokeBorder(Tono.borde2) } }.buttonStyle(.plain).padding(.bottom, 8) }
        }
        .onChange(of: enviados.count) { a, b in if b > a { abajo = true; lector.scrollTo(Self.fin, anchor: .bottom) } }
        // Al abrirlo, cuando ya se sabe lo que ocupa todo.
        .task(id: items == nil) { try? await Task.sleep(for: .milliseconds(80)); if items != nil, abajo, !Task.isCancelled { lector.scrollTo(Self.fin, anchor: .bottom) } }
        .id(id) }
    }
    private func enMarcha(_ b: Bloque?) -> Bool { if case .grupo(let g) = b { g.enMarcha } else { false } }
}

/// Por dónde va el desplazamiento del chat.
private struct Vista: Equatable {
    let y, alto, contenido: CGFloat
    init(_ g: ScrollGeometry) { y = g.contentOffset.y; alto = g.containerSize.height; contenido = g.contentSize.height + g.contentInsets.bottom }
    /// Cuánto falta para llegar al final.
    var falta: CGFloat { contenido - y - alto }
}

private struct Vacio: View {
    let s: Sesion
    @Environment(Tienda.self) private var tienda
    var body: some View {
        VStack(spacing: 10) {
            if let b = tienda.bots?.first(where: { $0.id == s.batutaId }) { Muneco(b, pose: .reposo, lado: 84); Text(b.nombre).font(Letra.titulo); Text(b.rol).font(Letra.boton).foregroundStyle(Tono.t2) }
            else { IconoSesion(s, punto: nil, lado: 44); Text(s.estado == .arrancando ? "Arrancando \(nombreAgente(s.agent))…" : "\(nombreAgente(s.agent)) está listo").font(Letra.titulo); Text(rutaCorta(s.cwd)).font(Letra.boton).foregroundStyle(Tono.t2) }
        }.frame(maxWidth: .infinity).padding(.vertical, 60)
    }
}

struct BloqueVista: View, Equatable {
    let b: Bloque, escribiendo: Bool
    nonisolated static func == (a: Self, b: Self) -> Bool { a.b == b.b && a.escribiendo == b.escribiendo }
    var body: some View {
        switch b {
        case .usuario(let i): Burbuja(texto: i.text, imagenes: i.images).frame(maxWidth: .infinity, alignment: .trailing)
        case .texto(let i): Mensaje(texto: i.text, vivo: escribiendo)
        case .grupo(let g): Actividad(g: g)
        case .agente(let i): Subagente(i: i)
        case .plan(let i): Destacado(titulo: "Plan", texto: i.input["plan"].cadena ?? "")
        case .hija(let i): Hija(i: i)
        case .aviso(let i): AvisoHija(i: i)
        case .evento(let i): EventoVista(i: i)
        case .cierre(let c): Text(["Trabajó \(duracion(c.ms))", nombreModelo(c.modelo), horaCorta(c.at)].filter { !$0.isEmpty }.joined(separator: " · ")).font(Letra.menuda).foregroundStyle(Tono.t3).padding(.top, -6)
        }
    }
}
private struct Burbuja: View {
    let texto: String, imagenes: [String]
    var body: some View {
        VStack(alignment: .leading, spacing: 8) { Imagenes(rutas: imagenes); if !texto.isEmpty { Text(texto).font(Letra.chat).textSelection(.enabled) } }
            .padding(.horizontal, 14).padding(.vertical, 9).background(Tono.s2, in: .rect(cornerRadius: 14)).padding(.leading, 56)
    }
}
private struct Mensaje: View {
    let texto: String, vivo: Bool
    var body: some View {
        let (antes, resumen) = separarResumen(texto)
        if let resumen { VStack(alignment: .leading, spacing: 14) { if !antes.isEmpty { MarkdownVista(antes) }; Destacado(titulo: "Resumen", texto: resumen, vivo: vivo) } } else { MarkdownVista(texto, vivo: vivo) }
    }
}
private struct Destacado: View {
    let titulo, texto: String
    var vivo = false
    var body: some View {
        VStack(alignment: .leading, spacing: 4) { Text(titulo).font(Letra.nota.weight(.semibold)); MarkdownVista(texto, vivo: vivo).foregroundStyle(Tono.t2) }
            .padding(.leading, 14).overlay(alignment: .leading) { Rectangle().fill(Tono.borde2).frame(width: 2) }
    }
}

/// La fila que resume una racha de pasos o un subagente; al pulsarla se despliega.
private struct FilaPlegable<C: View, D: View>: View {
    let icono, titulo, detalle: String, trabaja: Bool
    @ViewBuilder let resultado: C
    @ViewBuilder let dentro: D
    @State private var abierta = false
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Button { withAnimation(.easeOut(duration: 0.15)) { abierta.toggle() } } label: {
                HStack(spacing: 9) {
                    if trabaja { PuntoEstado(.trabaja).frame(width: 16) } else { Icono(icono).font(Letra.nota).foregroundStyle(Tono.t2).frame(width: 16) }
                    // Si no caben el qué y el porqué en una línea (iPhone), el porqué va debajo.
                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 9) { Text(titulo).fontWeight(.semibold).fixedSize(); Text(detalle).foregroundStyle(Tono.t2).lineLimit(1).frame(minWidth: 120, alignment: .leading) }
                        VStack(alignment: .leading, spacing: 1) { Text(titulo).fontWeight(.semibold).lineLimit(2).multilineTextAlignment(.leading); Text(detalle).font(Letra.nota).foregroundStyle(Tono.t2).lineLimit(1) }
                    }
                    Spacer(minLength: 0)
                    HStack(spacing: 7) { resultado }.font(Letra.nota).monospacedDigit().layoutPriority(1)
                    Icono("right").font(.system(size: 10, weight: .semibold)).foregroundStyle(Tono.t3).rotationEffect(.degrees(abierta ? 90 : 0))
                }
                .font(Letra.boton).padding(.horizontal, 11).padding(.vertical, 8).background(Tono.s1, in: .rect(cornerRadius: 9)).overlay { RoundedRectangle(cornerRadius: 9).strokeBorder(Tono.borde) }.contentShape(.rect)
            }.buttonStyle(.plain).accessibilityValue(abierta ? "Desplegado" : "Plegado")
            if abierta { dentro }
        }
    }
}
private struct Actividad: View {
    let g: Grupo
    @Environment(Tienda.self) private var tienda
    @State private var paso: String?
    private func texto(_ i: Item) -> String { textoPaso(i) { id in tienda.sesiones.first { $0.id.hasPrefix(id) }?.name } }
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            FilaPlegable(icono: g.icono, titulo: g.resumen, detalle: texto(g.ultimo), trabaja: g.enMarcha) {
                Cambios(mas: g.mas, menos: g.menos)
                if g.fallos > 0 { Text(g.fallos == 1 ? "1 falló" : "\(g.fallos) fallaron").foregroundStyle(Tono.error) }
            } dentro: {
                VStack(alignment: .leading, spacing: 2) {
                    ForEach(g.pasos) { i in
                        Button { paso = paso == i.id ? nil : i.id } label: {
                            HStack(spacing: 8) {
                                Group { if !i.done { PuntoEstado(.trabaja) } else { Icono(i.error ? "x" : "check").foregroundStyle(i.error ? Tono.error : Tono.bien).accessibilityHidden(false).accessibilityLabel(i.error ? "Falló" : "Hecho") } }.font(.system(size: 10, weight: .bold)).frame(width: 14)
                                Text(texto(i)).lineLimit(1); Spacer(minLength: 0); Cambios(mas: i.add, menos: i.del)
                            }.font(Letra.nota).foregroundStyle(Tono.t2).padding(.horizontal, 6).padding(.vertical, 5)
                        }.buttonStyle(Fila())
                        if paso == i.id { DetallePaso(i: i) }
                    }
                }.padding(.leading, 6)
            }
            Imagenes(rutas: g.pasos.flatMap(\.images))
        }
    }
}
private struct Cambios: View {
    let mas, menos: Int
    var body: some View { if mas > 0 { Text("+\(mas)").foregroundStyle(Tono.bien) }; if menos > 0 { Text("−\(menos)").foregroundStyle(Tono.error) } }
}
/// Un trozo de salida, con letra de máquina y tope de alto.
struct Salida: View {
    let texto: String
    var cabecera: String?
    var body: some View {
        ScrollView { VStack(alignment: .leading, spacing: 6) { if let cabecera { Text(cabecera).foregroundStyle(Tono.texto) }; if !texto.isEmpty { Text(texto).foregroundStyle(Tono.t2) } }.font(Letra.mono).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading).padding(10) }
            .frame(maxHeight: 260).fixedSize(horizontal: false, vertical: true).background(Tono.s1, in: .rect(cornerRadius: 7)).overlay { RoundedRectangle(cornerRadius: 7).strokeBorder(Tono.borde) }
    }
}
private struct DetallePaso: View {
    let i: Item
    var body: some View { let (c, t) = detallePaso(i); Salida(texto: t.isEmpty && c == nil ? "Sin salida" : t, cabecera: c).padding(.leading, 22) }
}
private struct Subagente: View {
    let i: Item
    var body: some View {
        FilaPlegable(icono: "bot", titulo: "Agente", detalle: i.input["description"].cadena ?? i.input["subagent_type"].cadena ?? "Subtarea", trabaja: !i.done) {
            if let a = i.agent { Text([a.durationMs.map(duracion) ?? "", tokens(a.tokens)].filter { !$0.isEmpty }.joined(separator: " · ")).foregroundStyle(Tono.t3).lineLimit(1) }
            if i.done { Icono(i.error ? "xc" : "checkc").foregroundStyle(i.error ? Tono.error : Tono.bien) }
        } dentro: { Salida(texto: i.done ? String((i.output ?? "").prefix(5000)) : "Trabajando…", cabecera: i.input["prompt"].cadena.map { String($0.prefix(1500)) }) }
    }
}
/// Una sesión que ha lanzado esta: cómo va y un botón para abrirla.
private struct Hija: View {
    let i: Item
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    var body: some View {
        let id = (try? JSONDecoder().decode(JSON.self, from: Data((i.output ?? "").utf8)))?["id"].cadena, s = tienda.sesion(id), nombre = s?.name ?? i.input["nombre"].cadena ?? "Sesión hija"
        if i.done, i.error { Label("No se pudo crear «\(nombre)»: \((i.output ?? "").prefix(200))", systemImage: "exclamationmark.triangle").font(Letra.boton).foregroundStyle(Tono.error) }
        else {
            Button { if let id { app.abrir(.sesion(id)) } } label: {
                HStack(spacing: 10) {
                    if let s { IconoSesion(s, punto: tienda.indicador(s).punto) } else { PuntoEstado(.trabaja) }
                    VStack(alignment: .leading, spacing: 2) { Text(nombre).font(Letra.boton.weight(.medium)); Text(s.map { subtituloSesion($0, tienda.indicador($0)) } ?? (i.done ? "Archivada" : "Creando…")).font(Letra.nota).foregroundStyle(Tono.t2) }.lineLimit(1)
                    Spacer(minLength: 0)
                    if s != nil { Icono("right").font(.system(size: 10, weight: .semibold)).foregroundStyle(Tono.t3) }
                }.padding(.horizontal, 12).padding(.vertical, 10).background(Tono.s1, in: .rect(cornerRadius: 12)).overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(Tono.borde) }.contentShape(.rect)
            }.buttonStyle(.plain).disabled(s == nil)
        }
    }
}
/// Aviso automático de Orquesta a la directora: una hija ha terminado o espera.
private struct AvisoHija: View {
    let i: Item
    var body: some View {
        let nombre = i.text.firstMatch(of: #/«(.+?)»/#).map { String($0.1) } ?? "Una hija", espera = i.text.prefix { $0 != "\n" }.contains("te necesita")
        FilaPlegable(icono: espera ? "question" : "checkc", titulo: nombre, detalle: espera ? "te necesita" : "ha terminado y ha pasado su resultado", trabaja: false) {} dentro: {
            MarkdownVista(i.text.components(separatedBy: "\n\n").dropFirst().joined(separator: "\n\n")).padding(.leading, 12)
        }
    }
}
private struct EventoVista: View {
    let i: Item
    @State private var abierto = false
    private func k(_ j: JSON) -> String { if case .numero(let n) = j { "\(Int((n / 1000).rounded()))k" } else { "?" } }
    var body: some View {
        switch i.event {
        case "interrupted": fila("stop", "Interrumpido por ti")
        case "compact": fila("compact", "Conversación compactada" + (i.meta["pre"].si ? " · \(k(i.meta["pre"])) → \(k(i.meta["post"])) tokens" : ""))
        case "local":
            VStack(alignment: .leading, spacing: 6) {
                if i.meta["md"].si { MarkdownVista(abierto ? i.text : String(i.text.prefix(400))) } else { Salida(texto: abierto ? i.text : String(i.text.prefix(400))) }
                if i.text.count > 400 { Button(abierto ? "Ver menos" : "Ver todo") { abierto.toggle() }.buttonStyle(.plain).font(Letra.nota).foregroundStyle(Tono.trabajo) }
            }
        default: fila("alert", i.text.isEmpty ? "Error de la API" : String(i.text.prefix(300)), Tono.error)
        }
    }
    private func fila(_ icono: String, _ t: String, _ c: Color = Tono.t2) -> some View { HStack(alignment: .firstTextBaseline, spacing: 8) { Icono(icono); Text(t) }.font(Letra.boton).foregroundStyle(c) }
}

/// El plan de trabajo del agente, plegado en una línea.
private struct BarraTareas: View {
    let tareas: [Tarea], trabajando: Bool
    @State private var abierta = false
    var body: some View {
        let hechas = tareas.count(where: \.hecha)
        if !tareas.isEmpty, hechas < tareas.count || trabajando {
            let actual = tareas.first(where: \.ahora) ?? tareas.first { !$0.hecha }
            VStack(alignment: .leading, spacing: 6) {
                Button { withAnimation(.easeOut(duration: 0.15)) { abierta.toggle() } } label: {
                    HStack(spacing: 10) {
                        Text("Plan").fontWeight(.medium).foregroundStyle(Tono.texto)
                        Capsule().fill(Tono.s3).frame(width: 70, height: 3).overlay(alignment: .leading) { Capsule().fill(Tono.texto).frame(width: 70 * CGFloat(hechas) / CGFloat(tareas.count)) }
                        Text("\(hechas) de \(tareas.count)" + (actual.map { " · " + ($0.ahora ? $0.haciendo ?? $0.titulo : $0.titulo) } ?? "")).lineLimit(1)
                        Spacer(minLength: 0); Icono("right").font(.system(size: 10, weight: .semibold)).rotationEffect(.degrees(abierta ? 90 : 0))
                    }.contentShape(.rect)
                }.buttonStyle(.plain)
                if abierta { ForEach(tareas) { t in HStack(spacing: 8) { Group { if t.ahora { PuntoEstado(.trabaja) } else { Icono(t.hecha ? "check" : "clock").accessibilityHidden(false).accessibilityLabel(t.hecha ? "Hecha" : "Pendiente") } }.frame(width: 14); Text(t.titulo) }.foregroundStyle(t.ahora ? Tono.texto : t.hecha ? Tono.t3 : Tono.t2) } }
            }.font(Letra.nota).foregroundStyle(Tono.t2).padding(.horizontal, 18).padding(.vertical, 8).frame(maxWidth: anchoColumna + 36)
        }
    }
}
private struct TareasFondo: View {
    let s: Sesion
    @State private var abierto = false
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Button { abierto.toggle() } label: { HStack(spacing: 8) { Icono("clock"); Text(s.bgTasks == 1 ? "1 tarea sigue en segundo plano" : "\(s.bgTasks) tareas siguen en segundo plano"); if !s.tareas.isEmpty { Icono(abierto ? "down" : "right").font(.system(size: 10, weight: .semibold)) } } }.buttonStyle(.plain)
            if abierto { ForEach(s.tareas) { t in Text([t.descripcion, t.comando, t.herramienta].compactMap { $0 }.first { !$0.isEmpty } ?? "Tarea \(t.id)").padding(.leading, 26) } }
        }.font(Letra.boton).foregroundStyle(Tono.t2)
    }
}

// ---------- imágenes ----------
private struct Imagenes: View {
    let rutas: [String]
    var body: some View { if !rutas.isEmpty { ScrollView(.horizontal) { HStack(spacing: 8) { ForEach(rutas, id: \.self) { Miniatura(ruta: $0) } } }.scrollIndicators(.never).scrollBounceBehavior(.basedOnSize, axes: .horizontal) } }
}
private struct Miniatura: View {
    let ruta: String
    @Environment(Tienda.self) private var tienda
    @State private var imagen: Image?
    @State private var fallo = false
    @State private var grande = false
    var body: some View {
        Button { grande = imagen != nil } label: {
            Group { if let imagen { imagen.resizable().scaledToFit() } else { Tono.s2.frame(width: 150).overlay { if fallo { Icono("image").foregroundStyle(Tono.t3) } else { ProgressView() } } } }
                .frame(height: 150).clipShape(.rect(cornerRadius: 9)).overlay { RoundedRectangle(cornerRadius: 9).strokeBorder(Tono.borde) }
        }
        .buttonStyle(.plain).accessibilityLabel(fallo ? "Imagen que no se pudo cargar" : "Imagen")
        .task(id: ruta) { do { imagen = Image(datos: try await tienda.api.imagen(ruta)); fallo = imagen == nil } catch { fallo = true } }
        .sheet(isPresented: $grande) {
            NavigationStack { ScrollView([.horizontal, .vertical]) { imagen }.toolbar { ToolbarItem(placement: .confirmationAction) { Button("Hecho") { grande = false } } } }
            #if os(macOS)
            .frame(minWidth: 700, minHeight: 500)
            #endif
        }
    }
}
private extension Image {
    init?(datos: Data) {
        #if canImport(UIKit)
        guard let i = UIImage(data: datos) else { return nil }; self.init(uiImage: i)
        #else
        guard let i = NSImage(data: datos) else { return nil }; self.init(nsImage: i)
        #endif
    }
}
