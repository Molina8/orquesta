import OrquestaKit
import OrquestaUI
import SwiftUI
#if os(macOS)
import AppKit
#endif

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

/// Dónde trabaja una sesión: en el servidor elegido o en este Mac.
@MainActor struct Sitio: Identifiable {
    let nombre: String, esMac: Bool, tienda: Tienda
    nonisolated var id: Bool { esMac }
    var icono: String { esMac ? "monitor" : "server" }
    /// El mismo dibujo, para los menús del sistema.
    var simbolo: String { esMac ? "desktopcomputer" : "server.rack" }
    var extremo: Extremo { Extremo(api: tienda.api, nombre: nombre) }
}

/// Qué servidor se usa y por dónde se va. La app habla directamente con el servidor elegido y, en el Mac, también con el motor de este ordenador.
@MainActor @Observable final class ModeloApp {
    let servidores: ListaServidores
    let borradores: Borradores
    #if os(macOS)
    let esteMac = EsteMac(guion: Bundle.main.url(forResource: "instalar", withExtension: "sh"))
    #endif
    /// La del servidor elegido.
    private(set) var tienda: Tienda?
    /// La de este Mac, si además hay un servidor.
    private(set) var local: Tienda?
    let mudanzas: Mudanzas
    var seccion = Seccion.sesiones
    /// En el iPhone, la pila de cada pestaña; en el Mac solo cuenta la última pantalla.
    var pilas: [Seccion: [Pantalla]] = [:]
    var añadiendo = false
    private var delante = true

    init() {
        // «-datos nombre» usa otra carpeta y otro llavero: así las pruebas no tocan lo tuyo.
        let aparte = UserDefaults.standard.string(forKey: "datos")
        let carpeta = aparte.map { Carpetas.datos.appendingPathComponent($0) } ?? Carpetas.datos
        let sistema = LlaveroSistema(servicio: aparte.map { "Orquesta \($0)" } ?? "Orquesta")
        #if os(macOS)
        let llavero = LlaveroArchivo(archivo: carpeta.appendingPathComponent("accesos.json"), anterior: sistema)
        #else
        let llavero = sistema
        #endif
        servidores = ListaServidores(archivo: carpeta.appendingPathComponent("servidores.json"), llavero: llavero)
        borradores = Borradores(archivo: carpeta.appendingPathComponent("borradores.json"))
        mudanzas = Mudanzas(archivo: carpeta.appendingPathComponent("mudanzas.json"))
        conectar()
    }

    func conectar() {
        tienda?.parar(); tienda = servidores.elegido.map(abrirTienda)
        conectarMac()
    }
    /// Este Mac va siempre junto al servidor elegido.
    private func conectarMac() {
        local?.parar(); local = nil
        guard let m = servidores.esteMac, m.id != servidores.elegido?.id else { return }
        local = abrirTienda(m)
    }
    private func abrirTienda(_ s: Servidor) -> Tienda {
        let t = Tienda(api: ClienteAPI(base: s.base, token: servidores.token(s)))
        t.arrancar(); return t
    }
    func elegir(_ s: Servidor) { guard s != servidores.elegido else { return }; servidores.elegir(s); pilas = [:]; conectar() }

    /// Con `usar: false`, el servidor se añade y se sigue en el de ahora, si lo hay. Con este Mac es siempre así: va al lado del que tengas.
    func entrar(direccion: String, clave: String, nombre: String, usar: Bool = true) async throws {
        let base = try normalizarDireccion(direccion)
        let anterior = servidores.todos.first { $0.base == base }?.dispositivo
        let d = try await ClienteAPI(base: base, token: nil).entrar(clave: clave, nombre: nombre)
        // Al volver a entrar, el acceso de antes ya no sirve de nada: se quita.
        if let anterior, anterior != d.id { Task { try? await ClienteAPI(base: base, token: d.token).revocar(anterior) } }
        let antes = servidores.elegido, otro = antes?.base != base
        try servidores.añadir(nombre: nombreServidor(base, base.host() ?? base.absoluteString), base: base, dispositivo: d.id, token: d.token)
        if !usar || base == baseEsteMac, otro, let antes { añadiendo = false; servidores.elegir(antes); if base == baseEsteMac, antes.base != base { conectarMac() } else if antes.base == baseEsteMac { conectar() }; return }
        if otro { pilas = [:] }
        conectar(); añadiendo = false
    }
    /// Sale de un servidor: le quita el acceso a este dispositivo (si contesta) y olvida el token.
    func salir(_ s: Servidor) async {
        if let t = servidores.token(s) { try? await ClienteAPI(base: s.base, token: t).revocar(s.dispositivo) }
        let actual = s.id == servidores.elegido?.id
        servidores.quitar(s)
        if actual { pilas = [:]; conectar() } else if s.base == baseEsteMac { conectarMac() }
    }

    var abierta: Pantalla? { pilas[seccion]?.last }
    func abrir(_ p: Pantalla) {
        #if os(macOS)
        pilas[seccion] = [p]
        #else
        if abierta != p { pilas[seccion, default: []].append(p) }
        #endif
    }
    func sustituir(por p: Pantalla) { pilas[seccion] = Array((pilas[seccion] ?? []).dropLast()) + [p] }
    func cerrar(_ sesion: String) { for k in pilas.keys { pilas[k]?.removeAll { $0 == .sesion(sesion) } } }
    func abrir(_ b: Bot) async { await tienda?.hacer { abrir(.sesion(try await $0.chat(deBot: b.id))) } }

    #if os(macOS)
    /// El motor de este Mac ya no reconoce a la app (se ha reinstalado, por ejemplo). La contraseña está en tu carpeta: se vuelve a entrar sin preguntarte.
    func volverAEntrarEnEsteMac() async {
        guard let clave = esteMac.clave else { return }
        try? await entrar(direccion: baseEsteMac.absoluteString, clave: clave, nombre: nombreDispositivo(), usar: false)
    }
    #endif

    // ---------- los dos sitios ----------
    /// El servidor elegido y, si lo hay, este Mac.
    var sitios: [Sitio] {
        guard let t = tienda, let s = servidores.elegido else { return [] }
        return [Sitio(nombre: s.nombre, esMac: s.base == baseEsteMac, tienda: t)] + (local.map { [Sitio(nombre: "Este Mac", esMac: true, tienda: $0)] } ?? [])
    }
    var mac: Sitio? { sitios.first(where: \.esMac) }
    var servidor: Sitio? { sitios.first { !$0.esMac } }
    /// Dónde está una sesión. Si no se sabe aún, en el servidor.
    func sitio(de sesion: String) -> Sitio? { sitios.last { $0.tienda.sesion(sesion) != nil } ?? sitios.first }
    /// El otro, al que se puede mover.
    func otroSitio(que s: Sitio) -> Sitio? { sitios.first { $0.esMac != s.esMac } }
    var lista: ListaUnida { ListaUnida(servidor: (tienda?.proyectos ?? [], tienda?.sesiones ?? []), mac: local.map { ($0.proyectos, $0.sesiones) }) }
    func indicador(_ s: Sesion) -> Indicador { sitio(de: s.id)?.tienda.indicador(s) ?? .reposo }

    #if os(macOS)
    /// «Ahora no» a la pregunta de dónde van los proyectos: no se repite hasta volver a abrir la app. En Ajustes se puede siempre.
    var carpetaLuego = false
    /// Abre el panel del sistema para elegir la carpeta. Vale una de un disco externo.
    func buscarCarpeta() {
        let p = NSOpenPanel(), f = FileManager.default
        p.canChooseDirectories = true; p.canChooseFiles = false; p.canCreateDirectories = true
        p.prompt = "Elegir"; p.message = "Elige la carpeta donde van tus proyectos. Puede estar en un disco externo."
        let ahora = (mudanzas.carpeta?.ruta as NSString?)?.expandingTildeInPath
        p.directoryURL = ahora.flatMap { f.fileExists(atPath: $0) ? URL(fileURLWithPath: $0, isDirectory: true) : nil } ?? f.homeDirectoryForCurrentUser
        if p.runModal() == .OK, let u = p.url { usarCarpeta(u.path) }
    }
    /// Lleva los proyectos a esa carpeta y sigue trayendo los que falten.
    func usarCarpeta(_ ruta: String) {
        guard let m = mac else { return }
        Task {
            do {
                try await mudanzas.elegirCarpeta(ruta, en: m.extremo)
                if let q = mudanzas.carpeta?.quedan, !q.isEmpty { m.tienda.fallar(FalloTraslado("Aún no se han movido: " + q.map { "\($0.nombre) (\($0.porque))" }.joined(separator: ", ") + ". Se intentará al volver a abrir la app")) }
                await traerProyectos()
            } catch { m.tienda.fallar(error) }
        }
    }
    #endif
    /// Trae al Mac los proyectos del servidor que falten y pone al día los demás.
    func traerProyectos() async {
        guard let m = mac, let s = servidor, m.tienda.lista, s.tienda.lista else { return }
        await mudanzas.traer(de: s.extremo, a: m.extremo)
    }
    /// Cómo se llama un proyecto de la lista en el sitio donde se va a trabajar; si aún no está allí, se lleva.
    func proyecto(_ id: String, en s: Sitio) async throws -> String {
        guard id != idChats, let otro = otroSitio(que: s) else { return id }
        let aqui = s.esMac ? lista.enMac[id] : s.tienda.proyectos.first { $0.id == id }?.id
        let alli = otro.esMac ? lista.enMac[id] : otro.tienda.proyectos.first { $0.id == id }?.id
        guard let alli else { return aqui ?? id }
        // Se pone al día antes de empezar. Si ya está y ahora no se puede (sin red, por ejemplo), se trabaja con lo que hay.
        do { return try await mudanzas.asegurar(alli, de: otro.extremo, a: s.extremo) } catch { if let aqui { return aqui }; throw error }
    }
    /// Lleva una sesión al otro sitio. Sigue abierta: es la misma.
    func mover(_ s: Sesion, parando: Bool = false) {
        guard let de = sitio(de: s.id), let a = otroSitio(que: de), let suya = de.tienda.sesion(s.id) else { return }
        if !borradores.adjuntos(claveBorrador + "/" + s.id).isEmpty { de.tienda.fallar(FalloTraslado("Antes de moverla, envía o quita los archivos que has adjuntado")); return }
        Task {
            do {
                try await mudanzas.mover(suya, de: de.extremo, a: a.extremo, parando: parando,
                                         ocupada: { [.trabajando, .teNecesita, .arrancando].contains(de.tienda.sesion(suya.id)?.estado) }, llegada: { a.tienda.sesion(suya.id) != nil })
            } catch { de.tienda.fallar(error) }
        }
    }

    var claveBorrador: String { servidores.elegido?.id ?? "" }
    func primerPlano(_ si: Bool) {
        if si, !delante { for s in sitios { s.tienda.despertar() } }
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
                if t.fase == .sinAcceso { EntrarVista(servidor: app.servidores.elegido) } else { Principal().environment(t).overlay(alignment: .top) { VStack(spacing: 0) { ForEach(app.sitios) { AvisoVista(tienda: $0.tienda) } } } }
            } else { EntrarVista(servidor: nil) }
        }
        .foregroundStyle(Tono.texto).background(Tono.fondo)
        .sheet(isPresented: $app.añadiendo) { EntrarVista(servidor: nil, cancelable: true).environment(app) }
        // Con los dos sitios a mano: se termina lo que quedara a medias y se ponen al día los proyectos del Mac.
        .task(id: app.sitios.count == 2 && app.sitios.allSatisfy { $0.tienda.lista && $0.tienda.fase == .conectada } ? app.tienda?.proyectos.map(\.id) : nil) {
            guard app.sitios.count == 2, app.sitios.allSatisfy({ $0.tienda.lista && $0.tienda.fase == .conectada }) else { return }
            await app.mudanzas.terminarPendientes(app.sitios.map(\.tienda.api))
            await app.traerProyectos()
        }
        // El motor de este Mac va detrás del servidor: con versiones distintas podrían no entenderse. Sus sesiones siguen vivas.
        .task(id: [app.tienda?.actualizacion?.current, app.local?.actualizacion?.current]) {
            guard let l = app.local, let suya = app.tienda?.actualizacion?.current, let mia = l.actualizacion?.current, esPosterior(suya, a: mia) else { return }
            await l.actualizarServidor()
        }
        #if os(macOS)
        .alert("¿Dónde quieres tus proyectos en este Mac?", isPresented: Binding { app.mudanzas.proyectos == .sinElegir && !app.carpetaLuego } set: { _ in }) {
            Button("Elegir carpeta…") { app.carpetaLuego = true; app.buscarCarpeta() }
            if let c = app.mudanzas.carpeta { Button("Usar \(c.ruta)") { app.carpetaLuego = true; app.usarCarpeta(c.ruta) } }
            Button("Ahora no", role: .cancel) { app.carpetaLuego = true }
        } message: { Text("Ahí se copian los de \(app.servidor?.nombre ?? "tu servidor"), cada uno en su carpeta. Los que ya estén copiados en este Mac se mueven también, con sus chats. Puede ser un disco externo.") }
        .onChange(of: app.local?.fase == .sinAcceso) { _, fuera in if fuera { Task { await app.volverAEntrarEnEsteMac() } } }
        #endif
        .onChange(of: app.tienda?.maquina) { _, m in if let m, !m.isEmpty, let s = app.servidores.elegido { app.servidores.renombrar(s, nombreServidor(s.base, m)) } }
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
