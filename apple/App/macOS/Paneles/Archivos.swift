import OrquestaKit
import OrquestaUI
import SwiftUI

/// La carpeta de la sesión: entrar, ver y descargar (Panels.tsx › FilesPanel).
struct PanelArchivos: View {
    let s: Sesion
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    @State private var dir = ""
    @State private var entradas: [Entrada]?
    @State private var error: String?
    @State private var rel: String?
    @State private var contenido: TextoArchivo?
    @State private var imagen: Image?
    @State private var ocultos = false
    /// Markdown sin formatear.
    @State private var crudo = false
    @State private var vuelta = 0

    var body: some View {
        CabeceraPanel(clase: .archivos, nota: rutaCorta(s.cwd)) {
            if let rel { if esMarkdown(rel) { BotonBarra("hash", crudo ? "Ver formateado" : "Ver texto", marcado: crudo) { crudo.toggle() } } }
            else { BotonBarra("eye", ocultos ? "Esconder ocultos" : "Mostrar ocultos", marcado: ocultos) { ocultos.toggle() } }
            BotonBarra("refresh", "Actualizar") { vuelta += 1 }
        }
        .onChange(of: app.archivo, initial: true) { _, f in
            guard let f, f.hasPrefix(s.cwd + "/") else { return }
            let r = String(f.dropFirst(s.cwd.count + 1)); dir = r.split(separator: "/").dropLast().joined(separator: "/"); rel = r; app.archivo = nil
        }
        .task(id: "\(vuelta) \(dir)") { await cargarCarpeta() }
        .task(id: "\(vuelta) \(rel ?? "")") { await cargarArchivo() }
        migas
        if let rel { archivo(rel) } else { carpeta }
    }

    private var migas: some View {
        let partes = dir.split(separator: "/").map(String.init)
        return EnFilas(hueco: 4) {
            miga(nombreArchivo(s.cwd), rel == nil && dir.isEmpty) { dir = ""; rel = nil }
            ForEach(Array(partes.enumerated()), id: \.offset) { n, p in miga("› " + p, rel == nil && n == partes.count - 1) { dir = partes.prefix(n + 1).joined(separator: "/"); rel = nil } }
            if let rel { miga("› " + nombreArchivo(rel), true) {} }
        }.font(.system(size: 12.5)).padding(.horizontal, 14).padding(.vertical, 8).frame(maxWidth: .infinity, alignment: .leading).overlay(alignment: .bottom) { Tono.borde.frame(height: 1) }
    }
    private func miga(_ t: String, _ aqui: Bool, _ ir: @escaping () -> Void) -> some View { Button(action: ir) { Text(t).lineLimit(1).foregroundStyle(aqui ? Tono.texto : Tono.t2).contentShape(.rect) }.buttonStyle(.plain).disabled(aqui) }

    @ViewBuilder private var carpeta: some View {
        let l = (entradas ?? []).filter { ocultos || !$0.name.hasPrefix(".") }
        if let error { PanelVacio(error) }
        else {
            ScrollView {
                LazyVStack(spacing: 0) {
                    if !dir.isEmpty { fila("left", "..", "") { dir = dir.split(separator: "/").dropLast().joined(separator: "/") } }
                    ForEach(l) { e in fila(e.dir ? "folder" : esImagen(e.name) ? "image" : "file", e.name, e.dir ? "" : tamaño(e.size)) { if e.dir { dir = e.rel } else { rel = e.rel } }.accessibilityIdentifier("archivo-\(e.name)") }
                    if entradas != nil, l.isEmpty { Text("Carpeta vacía").font(Letra.boton).foregroundStyle(Tono.t2).padding(30) }
                }.padding(.horizontal, 8).padding(.vertical, 6)
            }.frame(maxHeight: .infinity)
        }
    }
    private func fila(_ icono: String, _ t: String, _ peso: String, _ ir: @escaping () -> Void) -> some View {
        Button(action: ir) { HStack(spacing: 7) { Icono(icono, 15).foregroundStyle(Tono.t2); Text(t).foregroundStyle(Tono.texto).lineLimit(1).truncationMode(.middle); Spacer(minLength: 6); Text(peso).font(Letra.nota).foregroundStyle(Tono.t3).monospacedDigit() }.font(.system(size: 13)).padding(.horizontal, 6).padding(.vertical, 5) }.buttonStyle(Fila())
    }

    @ViewBuilder private func archivo(_ rel: String) -> some View {
        let entero = s.cwd + "/" + rel
        Group {
            if esMedio(rel) {
                if esImagen(rel) { if let imagen { ScrollView { imagen.resizable().scaledToFit().clipShape(.rect(cornerRadius: 8)).padding(16) } } else if let error { PanelVacio(error) } else { ProgressView().controlSize(.small).padding(40) } }
                else { PanelVacio(texto: nombreArchivo(rel)) { Button("Abrir") { Task { await abrirFuera(entero, tienda) } }.buttonStyle(Boton()) } }
            } else if let error { PanelVacio(error) }
            else if let contenido {
                if let t = contenido.text {
                    if esMarkdown(rel), !crudo { ScrollView { MarkdownVista(t).padding(.horizontal, 18).padding(.vertical, 14) } }
                    else { VisorLineas(lineas: t.components(separatedBy: "\n").enumerated().map { LineaDiff(.igual, $1, $0 + 1) }) }
                } else { PanelVacio(contenido.reason ?? "No se puede ver aquí") }
            } else { ProgressView().controlSize(.small).padding(40) }
        }.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        PiePanel {
            Button { self.rel = nil } label: { HStack(spacing: 6) { Icono("left", 14); Text("Volver") } }.buttonStyle(Boton()).accessibilityIdentifier("volver-carpeta")
            Spacer(minLength: 0)
            Button { Task { await guardarArchivo(entero, tienda) } } label: { HStack(spacing: 6) { Icono("download", 14); Text("Descargar") } }.buttonStyle(Boton())
        }
    }

    private func cargarCarpeta() async {
        let d = dir
        do { let l = try await tienda.api.carpeta(s.id, d); if d == dir, !Task.isCancelled { entradas = l; if rel == nil { error = nil } } }
        catch { if d == dir, rel == nil, !Task.isCancelled { entradas = []; self.error = error.localizedDescription } }
    }
    private func cargarArchivo() async {
        contenido = nil; imagen = nil; error = nil
        guard let r = rel else { return }
        do {
            if esImagen(r) { let i = Image(datos: try await tienda.api.imagen(rutaDescarga(s.cwd + "/" + r))); if r == rel, !Task.isCancelled { imagen = i; if i == nil { error = "Esta imagen no se puede ver aquí" } } }
            else if !esMedio(r) { let t = try await tienda.api.texto(s.id, r); if r == rel, !Task.isCancelled { contenido = t } }
        } catch { if r == rel, !Task.isCancelled { self.error = error.localizedDescription } }
    }
}
