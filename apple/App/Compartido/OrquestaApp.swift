import OrquestaKit
import OrquestaUI
import SwiftUI

@main struct OrquestaApp: App {
    @State private var app = ModeloApp()
    @AppStorage("tema") private var tema = Tema.sistema
    @Environment(\.scenePhase) private var fase
    #if os(macOS)
    @NSApplicationDelegateAdaptor(Delegado.self) private var delegado
    #endif

    var body: some Scene {
        WindowGroup {
            Raiz().environment(app).preferredColorScheme(tema.esquema).tint(Tono.trabajo)
                .onChange(of: fase, initial: true) { _, f in app.primerPlano(f == .active) }
        }
        #if os(macOS)
        .windowStyle(.hiddenTitleBar)
        .defaultSize(width: 1180, height: 780)
        .commands { Menus(app: app) }
        #endif
        #if os(macOS)
        Settings { AjustesVista().environment(app).preferredColorScheme(tema.esquema).tint(Tono.trabajo).frame(width: 520, height: 560) }
        #endif
    }
}

enum Tema: String, CaseIterable {
    case sistema, claro, oscuro
    var esquema: ColorScheme? { switch self { case .sistema: nil; case .claro: .light; case .oscuro: .dark } }
}

/// Lo que se puede abrir.
enum Pantalla: Hashable { case sesion(String), nueva(String?) }
enum Seccion: String, CaseIterable { case sesiones = "Sesiones", bots = "Bots", ajustes = "Ajustes" }

/// Qué servidor se usa y por dónde se va. La app habla directamente con cada servidor, de uno en uno.
@MainActor @Observable final class ModeloApp {
    let servidores: ListaServidores
    let borradores: Borradores
    private(set) var tienda: Tienda?
    var seccion = Seccion.sesiones
    /// En el iPhone, la pila de cada pestaña; en el Mac solo cuenta la última pantalla.
    var pilas: [Seccion: [Pantalla]] = [:]
    var añadiendo = false
    private var delante = true

    // Lo que hay junto al chat en el Mac. Se recuerda entre una vez y la siguiente.
    var panel: PanelLado? { didSet { recordar("panel", panel?.rawValue) } }
    var panelAncho = false { didSet { recordar("panelAncho", panelAncho) } }
    /// Cómo se reparten la ventana los chats que se ven a la vez, en cada sección. El activo es el abierto.
    private var repartos: [Seccion: Reparto] = [:] { didSet { guard repartos != oldValue else { return }; recordar("repartos", try? JSONEncoder().encode(Dictionary(uniqueKeysWithValues: repartos.map { ($0.rawValue, $1) }))) } }
    /// Los últimos que han estado activos, el último al final: al cerrar uno se vuelve al anterior.
    @ObservationIgnored private var recientes: [String] = []
    /// Lo que mide el sitio de los chats, para saber por dónde partirlo.
    @ObservationIgnored var zona = CGSize(width: 800, height: 600)
    /// La sesión que se está arrastrando. Mientras la hay, los chats la reciben.
    var arrastrada: String?
    /// El puerto que se ve en la vista previa de cada sesión.
    var puertos: [String: Int] = [:] { didSet { recordar("puertos", puertos) } }
    /// El panel de encargos se abre solo la primera vez; después manda lo que elijas.
    private(set) var encargosDecidido = false { didSet { recordar("encargosDecidido", encargosDecidido) } }
    /// El archivo que se ha pedido ver, con su ruta entera.
    var archivo: String?
    private let recuerda: Bool

    init() {
        // «-datos nombre» usa otra carpeta y otro llavero: así las pruebas no tocan lo tuyo.
        let aparte = UserDefaults.standard.string(forKey: "datos")
        let carpeta = aparte.map { Carpetas.datos.appendingPathComponent($0) } ?? Carpetas.datos
        servidores = ListaServidores(archivo: carpeta.appendingPathComponent("servidores.json"), llavero: LlaveroSistema(servicio: aparte.map { "Orquesta \($0)" } ?? "Orquesta"))
        borradores = Borradores(archivo: carpeta.appendingPathComponent("borradores.json"))
        recuerda = aparte == nil
        if recuerda {
            let d = UserDefaults.standard
            panel = d.string(forKey: "panel").flatMap(PanelLado.init); panelAncho = d.bool(forKey: "panelAncho")
            puertos = d.dictionary(forKey: "puertos") as? [String: Int] ?? [:]; encargosDecidido = d.bool(forKey: "encargosDecidido")
            #if os(macOS)
            // Se abre con los chats que había a la vista.
            if let l = d.data(forKey: "repartos").flatMap({ try? JSONDecoder().decode([String: Reparto].self, from: $0) }) { for (k, v) in l { if let s = Seccion(rawValue: k) { repartos[s] = v } } }
            for (k, v) in d.dictionary(forKey: "abiertas") as? [String: String] ?? [:] { if let s = Seccion(rawValue: k), repartos[s]?.ids.contains(v) == true { pilas[s] = [.sesion(v)] } }
            #endif
        }
        conectar()
    }
    private func recordar(_ clave: String, _ valor: Any?) { if recuerda { UserDefaults.standard.set(valor, forKey: clave) } }

    func conectar() {
        tienda?.parar(); tienda = nil
        guard let s = servidores.elegido else { return }
        let t = Tienda(api: ClienteAPI(base: s.base, token: servidores.token(s)))
        t.arrancar(); tienda = t
    }
    func elegir(_ s: Servidor) { guard s != servidores.elegido else { return }; servidores.elegir(s); vaciar(); conectar() }

    func entrar(direccion: String, clave: String, nombre: String) async throws {
        let base = try normalizarDireccion(direccion)
        let anterior = servidores.todos.first { $0.base == base }?.dispositivo
        let d = try await ClienteAPI(base: base, token: nil).entrar(clave: clave, nombre: nombre)
        // Al volver a entrar, el acceso de antes ya no sirve de nada: se quita.
        if let anterior, anterior != d.id { Task { try? await ClienteAPI(base: base, token: d.token).revocar(anterior) } }
        let otro = servidores.elegido?.base != base
        try servidores.añadir(nombre: base.host() ?? base.absoluteString, base: base, dispositivo: d.id, token: d.token)
        if otro { vaciar() }
        conectar(); añadiendo = false
    }
    /// Sale de un servidor: le quita el acceso a este dispositivo (si contesta) y olvida el token.
    func salir(_ s: Servidor) async {
        if let t = servidores.token(s) { try? await ClienteAPI(base: s.base, token: t).revocar(s.dispositivo) }
        let actual = s.id == servidores.elegido?.id
        servidores.quitar(s)
        if actual { vaciar(); conectar() }
    }

    private func vaciar() { pilas = [:]; repartos = [:]; recientes = [] }

    var abierta: Pantalla? { pilas[seccion]?.last }
    func abrir(_ p: Pantalla) {
        #if os(macOS)
        if case .sesion(let id) = p {
            // Si ya está a la vista, pasa a ser la activa; si no, ocupa el sitio de la que lo era.
            let r = repartos[seccion]
            if let r, !r.ids.contains(id), let activa = recientes.last(where: r.ids.contains) ?? r.ids.first { repartos[seccion] = r.cambiando(activa, por: id) }
            else if r == nil { repartos[seccion] = .chat(id) }
            recientes = (recientes.filter { $0 != id } + [id]).suffix(50)
        }
        pilas[seccion] = [p]
        recordar("abiertas", Dictionary(uniqueKeysWithValues: pilas.compactMap { k, l in if case .sesion(let id) = l.last { (k.rawValue, id) } else { nil } }))
        #else
        if abierta != p { pilas[seccion, default: []].append(p) }
        #endif
    }
    func sustituir(por p: Pantalla) {
        #if os(macOS)
        abrir(p)
        #else
        pilas[seccion] = Array((pilas[seccion] ?? []).dropLast()) + [p]
        #endif
    }
    func cerrar(_ sesion: String) {
        #if os(macOS)
        for k in Seccion.allCases { quitar(sesion, de: k) }
        #endif
        for k in pilas.keys { pilas[k]?.removeAll { $0 == .sesion(sesion) } }
    }
    func abrir(_ b: Bot) async { await tienda?.hacer { abrir(.sesion(try await $0.chat(deBot: b.id))) } }

    var sesionAbierta: Sesion? { if case .sesion(let id) = abierta { tienda?.sesion(id) } else { nil } }
    // ---------- varios chats a la vez ----------
    /// El reparto de ahora, sin las sesiones que ya no existen.
    var reparto: Reparto? {
        guard let s = sesionAbierta else { return nil }
        guard let r = repartos[seccion]?.solo({ tienda?.sesion($0) != nil }), r.ids.contains(s.id) else { return .chat(s.id) }
        return r
    }
    /// Las que se ven junto a la activa.
    var acompañan: [Sesion] { guard let s = sesionAbierta else { return [] }; return (reparto?.ids ?? []).filter { $0 != s.id }.compactMap { tienda?.sesion($0) } }
    /// La añade donde mejor cabe, sin quitarte de la que estás.
    func dividir(con id: String) { if let r = reparto { repartos[seccion] = r.añadiendo(id, en: CGRect(origin: .zero, size: zona)) } else { abrir(.sesion(id)) } }
    /// Suelta una sesión donde la has arrastrado.
    func soltar(_ id: String, en d: DondeCae?) {
        guard tienda?.sesion(id) != nil else { return }
        if let r = reparto, let d {
            if let lado = d.lado { repartos[seccion] = r.poniendo(id, lado, de: d.chat) } else if let c = d.chat, c != id { repartos[seccion] = r.cambiando(c, por: id) }
        }
        abrir(.sesion(id))
    }
    func activar(_ id: String) { if abierta != .sesion(id) { abrir(.sesion(id)) } }
    func quitar(_ id: String) { quitar(id, de: seccion) }
    private func quitar(_ id: String, de s: Seccion) {
        guard let r = repartos[s], r.ids.contains(id) else { return }
        let queda = r.quitando(id)
        repartos[s] = queda; recientes.removeAll { $0 == id }
        if pilas[s]?.last == .sesion(id) { pilas[s] = queda.flatMap { q in recientes.last(where: q.ids.contains) ?? q.ids.first }.map { [.sesion($0)] } ?? [] }
    }
    func dejarSoloLaActiva() { if let s = sesionAbierta { repartos[seccion] = .chat(s.id) } }
    func mover(_ b: Reparto.Borde, hasta p: CGFloat) { if let r = reparto { repartos[seccion] = r.moviendo(b, hasta: p) } }
    func igualar(_ b: Reparto.Borde) { if let r = reparto { repartos[seccion] = r.igualando(b) } }
    /// Abre una sesión lanzada desde otra: si estás en el chat de un bot, a su lado, para no perderlo de vista.
    func abrirHija(_ id: String) {
        #if os(macOS)
        if sesionAbierta?.esChatDeBot == true { return dividir(con: id) }
        #endif
        abrir(.sesion(id))
    }
    func alternar(_ p: PanelLado) { if p == .encargos || panel == .encargos { encargosDecidido = true }; panel = panel == p ? nil : p }
    func abrirEncargosSolo() { if !encargosDecidido { encargosDecidido = true; panel = .encargos } }

    var claveBorrador: String { servidores.elegido?.id ?? "" }
    func primerPlano(_ si: Bool) {
        if si, !delante { tienda?.despertar() }
        if !si { borradores.guardar() }
        delante = si
    }
    var enPrimerPlano: Bool { delante }
}

/// Lo que hay antes de los chats: sin servidores, la entrada; sin acceso, volver a entrar.
struct Raiz: View {
    @Environment(ModeloApp.self) private var app
    var body: some View {
        @Bindable var app = app
        Group {
            if let t = app.tienda {
                if t.fase == .sinAcceso { EntrarVista(servidor: app.servidores.elegido) } else { Principal().environment(t).overlay(alignment: .top) { AvisoVista(tienda: t) } }
            } else { EntrarVista(servidor: nil) }
        }
        .foregroundStyle(Tono.texto).background(Tono.fondo)
        .sheet(isPresented: $app.añadiendo) { EntrarVista(servidor: nil, cancelable: true).environment(app) }
        .onChange(of: app.tienda?.maquina) { _, m in if let m, !m.isEmpty, let s = app.servidores.elegido { app.servidores.renombrar(s, m) } }
    }
}

/// Un aviso corto que se va solo; si es de una sesión, la abre.
private struct AvisoVista: View {
    let tienda: Tienda
    @Environment(ModeloApp.self) private var app
    var body: some View {
        if let a = tienda.aviso {
            Button { tienda.aviso = nil; if let s = a.sesion { app.abrir(.sesion(s)) } } label: {
                Text(a.texto).font(Letra.boton).foregroundStyle(a.malo ? Tono.error : Tono.texto).lineLimit(3).multilineTextAlignment(.leading).padding(.horizontal, 14).padding(.vertical, 10)
                    .background(Tono.alzado, in: .rect(cornerRadius: 10)).overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(Tono.borde2) }.shadow(color: .black.opacity(0.2), radius: 12, y: 4)
            }
            .buttonStyle(.plain).padding(.horizontal, 20).padding(.top, 8).transition(.move(edge: .top).combined(with: .opacity)).accessibilityIdentifier("aviso")
            .task(id: a.id) { try? await Task.sleep(for: .seconds(a.malo ? 8 : 5)); if !Task.isCancelled, tienda.aviso?.id == a.id { withAnimation { tienda.aviso = nil } } }
        }
    }
}
