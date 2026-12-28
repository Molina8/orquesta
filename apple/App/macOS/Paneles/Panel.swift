import AppKit
import OrquestaKit
import OrquestaUI
import SwiftUI

extension PanelLado {
    var titulo: String { switch self { case .encargos: "Encargos y rutinas"; case .terminal: "Terminal"; case .cambios: "Cambios"; case .archivos: "Archivos"; case .web: "Vista previa" } }
    var icono: String { switch self { case .encargos: "bot"; case .terminal: "terminal"; case .cambios: "branch"; case .archivos: "folder"; case .web: "globe" } }
    /// Con ⌥⌘.
    var tecla: KeyEquivalent { switch self { case .encargos: "e"; case .terminal: "t"; case .cambios: "c"; case .archivos: "a"; case .web: "v" } }
}

/// El panel de la derecha (`.panel` de la web).
struct PanelVista: View {
    let s: Sesion, clase: PanelLado
    var body: some View {
        VStack(spacing: 0) {
            switch clase {
            case .encargos: PanelEncargos(s: s)
            case .terminal: PanelTerminal(s: s)
            case .cambios: PanelCambios(s: s)
            case .archivos: PanelArchivos(s: s)
            case .web: PanelWeb(s: s)
            }
        }
        .id(s.id).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top).background(Tono.panel, ignoresSafeAreaEdges: [])
        .overlay(alignment: .leading) { Tono.borde.frame(width: 1) }.clipped()
        .accessibilityElement(children: .contain).accessibilityIdentifier("panel")
    }
}

/// Título, segunda línea y botones (`.ph-head`). Ensanchar y cerrar los llevan todos.
struct CabeceraPanel<H: View>: View {
    let clase: PanelLado
    var titulo: String?
    let nota: String
    @ViewBuilder let herramientas: H
    @Environment(ModeloApp.self) private var app
    var body: some View {
        HStack(spacing: 10) {
            Icono(clase.icono, 16)
            VStack(alignment: .leading, spacing: 1) { Text(titulo ?? clase.titulo).font(.system(size: 14, weight: .semibold)).foregroundStyle(Tono.texto); Text(nota).font(.system(size: 12)).truncationMode(.middle) }.lineLimit(1)
            Spacer(minLength: 0)
            HStack(spacing: 2) {
                herramientas
                BotonBarra("expand", app.panelAncho ? "Estrechar" : "Ensanchar") { app.panelAncho.toggle() }
                BotonBarra("x", "Cerrar el panel") { app.alternar(clase) }.accessibilityIdentifier("cerrar-panel")
            }.fixedSize()
        }.foregroundStyle(Tono.t2).padding(.leading, 18).padding(.trailing, 12).padding(.top, 11).padding(.bottom, 9).overlay(alignment: .bottom) { Tono.borde.frame(height: 1) }
    }
}
struct BotonBarra: View {
    let icono, titulo: String, marcado: Bool, hacer: () -> Void
    init(_ icono: String, _ titulo: String, marcado: Bool = false, _ hacer: @escaping () -> Void) { self.icono = icono; self.titulo = titulo; self.marcado = marcado; self.hacer = hacer }
    var body: some View { Button(action: hacer) { Icono(icono, 15).foregroundStyle(marcado ? Tono.texto : Tono.t2).suave(marcado: marcado, lado: 26) }.buttonStyle(.plain).help(titulo).accessibilityLabel(titulo) }
}
/// Lo que se dice cuando no hay nada que enseñar (`.panel-empty`).
struct PanelVacio<C: View>: View {
    let texto: String
    @ViewBuilder let mas: C
    var body: some View { VStack(spacing: 14) { Text(texto).font(Letra.boton).foregroundStyle(Tono.t2).multilineTextAlignment(.center); mas }.padding(.horizontal, 20).padding(.vertical, 30).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top) }
}
extension PanelVacio where C == EmptyView { init(_ t: String) { self.init(texto: t) { EmptyView() } } }
/// La fila de abajo, con sus botones (`.panel-foot`).
struct PiePanel<C: View>: View {
    @ViewBuilder let contenido: C
    var body: some View { HStack(spacing: 8) { contenido }.padding(.horizontal, 16).padding(.vertical, 12).frame(maxWidth: .infinity, alignment: .leading).overlay(alignment: .top) { Tono.borde.frame(height: 1) } }
}

/// Algo que se pregunta antes de hacerlo.
struct Confirmacion { let titulo, texto, ok: String; var peligro = false; let hacer: @MainActor () -> Void }
extension View {
    func preguntar(_ p: Binding<Confirmacion?>) -> some View {
        alert(p.wrappedValue?.titulo ?? "", isPresented: Binding { p.wrappedValue != nil } set: { if !$0 { p.wrappedValue = nil } }, presenting: p.wrappedValue) { x in
            Button("Cancelar", role: .cancel) {}
            Button(x.ok, role: x.peligro ? .destructive : nil) { x.hacer() }
        } message: { Text($0.texto) }
    }
}

// ---------- archivos sueltos ----------
/// Un archivo que se ha pulsado en un chat: los de la sesión, en su panel; los de fuera, si se pueden ver, en su app, y si no se guardan.
@MainActor func verArchivo(_ ruta: String, de s: Sesion, _ app: ModeloApp, _ tienda: Tienda) {
    if ruta.hasPrefix(s.cwd + "/") { app.archivo = ruta; app.panel = .archivos }
    else if esMedio(ruta) { Task { await abrirFuera(ruta, tienda) } } else { Task { await guardarArchivo(ruta, tienda) } }
}
/// Baja un medio (foto, vídeo, PDF) y lo abre con la app que tengas para él. Nunca otra cosa: abrir un archivo cualquiera puede ejecutarlo.
@MainActor func abrirFuera(_ ruta: String, _ tienda: Tienda) async {
    guard esMedio(ruta) else { return }
    await tienda.hacer { api in
        let d = try await api.imagen(rutaDescarga(ruta)), carpeta = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: carpeta, withIntermediateDirectories: true)
        let f = carpeta.appendingPathComponent(nombreArchivo(ruta))
        try d.write(to: f); NSWorkspace.shared.open(f)
    }
}
@MainActor func guardarArchivo(_ ruta: String, _ tienda: Tienda) async {
    let p = NSSavePanel(); p.nameFieldStringValue = nombreArchivo(ruta)
    guard await p.begin() == .OK, let u = p.url else { return }
    if await tienda.hacer({ try await $0.imagen(rutaDescarga(ruta)).write(to: u) }) { tienda.aviso = .init(texto: "\(u.lastPathComponent) guardado", malo: false) }
}
