import OrquestaKit
import OrquestaUI
import SwiftUI
import UniformTypeIdentifiers

/// Algo que has elegido, pegado o soltado, antes de leerlo.
nonisolated enum Traido: Sendable {
    case archivo(URL), datos(Data, String)

    /// Fuera del hilo de la pantalla: un vídeo tarda en leerse.
    func leer() async throws -> (Data, String) {
        switch self {
        case .datos(let d, let n): return (d, n)
        case .archivo(let u):
            let permiso = u.startAccessingSecurityScopedResource()
            defer { if permiso { u.stopAccessingSecurityScopedResource() } }
            if (try? u.resourceValues(forKeys: [.isDirectoryKey]))?.isDirectory == true { throw EsCarpeta() }
            return (try Data(contentsOf: u, options: .mappedIfSafe), u.lastPathComponent)
        }
    }
    nonisolated struct EsCarpeta: LocalizedError { var errorDescription: String? { "es una carpeta" } }
}

/// Lee lo traído y lo sube, uno detrás de otro, al borrador de este chat.
@MainActor func adjuntar(_ l: [Traido], en clave: String, sesion: String?, _ app: ModeloApp, _ tienda: Tienda) {
    Task {
        for t in l {
            do { let (d, n) = try await t.leer(); await app.borradores.subir(d, nombre: n, en: clave, sesion: sesion, por: tienda) }
            catch {
                let n = if case .archivo(let u) = t { u.lastPathComponent } else { "la imagen" }
                tienda.aviso = .init(texto: "No se pudo adjuntar \(n): \(error.localizedDescription)", malo: true)
            }
        }
    }
}
/// El nombre de lo que llega sin él, como en la web.
func nombrePegado(_ ext: String = "png") -> String { "pegado-\(Int(ahoraMs)).\(ext)" }

/// Soltar fotos y archivos encima.
struct Soltar: ViewModifier {
    @Binding var encima: Bool
    let traer: @MainActor ([Traido]) -> Void
    func body(content: Content) -> some View {
        content.onDrop(of: [.fileURL, .image], isTargeted: $encima) { l in
            let traer = traer
            for p in l {
                if p.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier) {
                    _ = p.loadObject(ofClass: URL.self) { u, _ in if let u { Task { @MainActor in traer([.archivo(u)]) } } }
                } else {
                    // Una imagen arrastrada desde el navegador: en el formato que entienda el agente, si lo hay.
                    let ids = p.registeredTypeIdentifiers.filter { UTType($0)?.conforms(to: .image) == true }
                    guard let id = [UTType.png, .jpeg, .gif, .webP].map(\.identifier).first(where: ids.contains) ?? ids.first else { continue }
                    let ext = UTType(id)?.preferredFilenameExtension ?? "png"
                    _ = p.loadDataRepresentation(forTypeIdentifier: id) { d, _ in if let d { Task { @MainActor in traer([.datos(d, nombrePegado(ext))]) } } }
                }
            }
            return !l.isEmpty
        }
    }
}

/// Lo que llevará el mensaje: se ve en pequeño y se puede quitar.
struct AdjuntosBorrador: View {
    let clave: String
    @Environment(ModeloApp.self) private var app
    var body: some View {
        let l = app.borradores.adjuntos(clave), suben = app.borradores.subiendo.filter { $0.clave == clave }
        if !l.isEmpty || !suben.isEmpty {
            ScrollView(.horizontal) {
                HStack(spacing: 8) {
                    ForEach(l) { a in
                        Miniatura(ruta: a.url, nombre: a.nombre, ancho: 64, alto: 64).overlay(alignment: .topTrailing) {
                            Button { app.borradores.quitar(a, de: clave) } label: { Icono("x", 12).foregroundStyle(.white).frame(width: 20, height: 20).background(.black.opacity(0.65), in: .circle).contentShape(.circle) }
                                .buttonStyle(.plain).padding(4).accessibilityLabel("Quitar \(a.nombre)").accessibilityIdentifier("quitar-adjunto")
                        }
                    }
                    ForEach(suben) { s in ProgressView().controlSize(.small).frame(width: 64, height: 64).background(Tono.s2, in: .rect(cornerRadius: 8)).overlay { RoundedRectangle(cornerRadius: 8).strokeBorder(Tono.borde2) }.accessibilityLabel("Subiendo \(s.nombre)") }
                }
            }.scrollIndicators(.never).scrollBounceBehavior(.basedOnSize, axes: .horizontal).padding(.bottom, 6)
        }
    }
}

// ---------- miniaturas ----------
struct Imagenes: View {
    let rutas: [String]
    var body: some View { if !rutas.isEmpty { ScrollView(.horizontal) { HStack(spacing: 8) { ForEach(rutas, id: \.self) { Miniatura(ruta: $0) } } }.scrollIndicators(.never).scrollBounceBehavior(.basedOnSize, axes: .horizontal) } }
}
/// Una imagen del servidor en pequeño, que se abre al pulsarla; si es otra cosa, su icono y su nombre.
struct Miniatura: View {
    let ruta: String
    var nombre: String?
    var ancho: CGFloat = 132, alto: CGFloat = 92
    @Environment(Tienda.self) private var tienda
    @State private var imagen: Image?
    @State private var fallo = false
    @State private var grande = false
    var body: some View {
        let titulo = nombre ?? nombreArchivo(ruta.components(separatedBy: "p=").last?.removingPercentEncoding), foto = esImagen(titulo)
        Button { grande = true } label: {
            Tono.alzado.overlay {
                if let imagen { imagen.resizable().scaledToFill() }
                else if foto, !fallo { ProgressView().controlSize(.small) }
                else { VStack(spacing: 4) { Icono(foto ? "image" : "file", 20); Text(titulo).font(Letra.menuda).lineLimit(1).truncationMode(.middle) }.foregroundStyle(Tono.t2).padding(6) }
            }
            .frame(width: ancho, height: alto).clipShape(.rect(cornerRadius: 8)).overlay { RoundedRectangle(cornerRadius: 8).strokeBorder(Tono.borde2) }.contentShape(.rect)
        }
        .buttonStyle(.plain).disabled(imagen == nil).help(titulo).accessibilityLabel(imagen != nil ? "Ver \(titulo)" : titulo)
        .task(id: ruta) { if foto { do { imagen = Image(datos: try await tienda.api.imagen(ruta)); fallo = imagen == nil } catch { fallo = true } } }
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
