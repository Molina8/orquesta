import OrquestaKit
import OrquestaUI
import SwiftUI

/// Lo que ha tocado el agente y aún no está en git, archivo a archivo (Panels.tsx › ChangesPanel).
struct PanelCambios: View {
    let s: Sesion
    @Environment(Tienda.self) private var tienda
    @State private var estado: CambiosGit?
    @State private var error: String?
    @State private var elegido: String?
    @State private var lineas: [LineaDiff] = []
    @State private var vuelta = 0
    @State private var pregunta: Confirmacion?

    var body: some View {
        let l = estado?.files ?? []
        CabeceraPanel(clase: .cambios, nota: estado.map { $0.repo ? "\($0.branch ?? "") · \(l.count == 1 ? "1 archivo" : "\(l.count) archivos")" : "Sin repositorio git" } ?? rutaCorta(s.cwd)) { BotonBarra("refresh", "Actualizar") { vuelta += 1 } }
            .task(id: "\(s.estado) \(vuelta)") { while !Task.isCancelled { await cargar(); try? await Task.sleep(for: .seconds(s.estado == .trabajando ? 4 : 15)) } }
            .task(id: elegido) { lineas = []; await cargarDiff() }
            .preguntar($pregunta)
        if s.rama != nil { BarraRama(s: s, vuelta: "\(vuelta) \(l.count)") }
        if let estado {
            if !estado.repo { PanelVacio(texto: "Esta carpeta no es un repositorio git.") { Button("Pedir al agente que lo cree") { pedir("Inicializa un repositorio git en esta carpeta con un .gitignore adecuado y haz el primer commit.") }.buttonStyle(Boton()) } }
            else if l.isEmpty { PanelVacio("No hay cambios sin guardar en git.") }
            else {
                ScrollView { LazyVStack(spacing: 0) { ForEach(l) { FilaCambio(a: $0, elegida: $0.path == elegido) { elegido = $0 } } }.padding(.horizontal, 10).padding(.vertical, 8) }
                    .frame(height: min(CGFloat(l.count) * 29 + 16, 230)).overlay(alignment: .bottom) { Tono.borde.frame(height: 1) }
                VisorLineas(lineas: lineas, marcas: true).accessibilityIdentifier("diff")
                PiePanel {
                    Text("\(Text("+\(l.reduce(0) { $0 + $1.add })").foregroundStyle(Tono.bien)) \(Text("−\(l.reduce(0) { $0 + $1.del })").foregroundStyle(Tono.error))").font(.system(size: 12.5)).monospacedDigit()
                    Spacer(minLength: 0)
                    Button { pregunta = Confirmacion(titulo: "¿Pedir al agente que deshaga estos cambios?", texto: "Volverá la carpeta al último commit. Antes te dirá qué va a deshacer.", ok: "Pedirlo") { pedir("Deshaz los cambios sin guardar en git de esta carpeta y déjala como en el último commit. Antes, dime en una frase qué vas a deshacer.") } } label: { Text("Deshacer…") }.buttonStyle(Boton()).help("Pedir al agente que lo deshaga")
                    Button("Hacer commit") { pedir("Haz commit de los cambios con un mensaje claro en español que explique qué y por qué.") }.buttonStyle(Boton(.principal))
                }
            }
        } else if let error { PanelVacio(error) } else { ProgressView().controlSize(.small).padding(40).frame(maxHeight: .infinity, alignment: .top) }
    }
    private func cargar() async {
        do {
            let c = try await tienda.api.cambios(s.id)
            guard !Task.isCancelled else { return }
            estado = c; error = nil
            if !c.files.contains(where: { $0.path == elegido }) { elegido = c.files.first?.path } else { await cargarDiff() }
        } catch { if !Task.isCancelled { self.error = error.localizedDescription } }
    }
    private func cargarDiff() async {
        guard let f = elegido, let d = try? await tienda.api.diferencias(s.id, f), f == elegido, !Task.isCancelled else { return }
        let l = leerDiff(d); if l != lineas { lineas = l }
    }
    private func pedir(_ t: String) { Task { await tienda.enviar(t, a: s, como: .ahora) } }
}
private struct FilaCambio: View {
    let a: CambiosGit.Archivo, elegida: Bool, elegir: (String) -> Void
    var body: some View {
        Button { elegir(a.path) } label: {
            HStack(spacing: 9) {
                Text(a.status == "?" ? "N" : a.status).font(.system(size: 10.5, design: .monospaced)).foregroundStyle(Tono.t3).frame(width: 12)
                Text("\(Text(a.nombre).foregroundStyle(Tono.texto))\(Text(a.carpeta.isEmpty ? "" : "  " + a.carpeta).font(.system(size: 12)).foregroundStyle(Tono.t3))").lineLimit(1).truncationMode(.tail)
                Spacer(minLength: 4)
                Text("+\(a.add)").foregroundStyle(Tono.bien); Text("−\(a.del)").foregroundStyle(Tono.error)
            }.font(.system(size: 13)).monospacedDigit().padding(.horizontal, 8).frame(height: 29)
        }.buttonStyle(Fila(elegida: elegida)).help(a.path).accessibilityIdentifier("cambio-\(a.path)")
    }
}

/// Cómo va la rama propia de la sesión y qué se puede hacer con ella (Panels.tsx › RamaBar).
private struct BarraRama: View {
    let s: Sesion, vuelta: String
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    @State private var r: SituacionRama?
    @State private var pregunta: Confirmacion?
    var body: some View {
        Group {
            if let r {
                VStack(alignment: .leading, spacing: 9) {
                    HStack(spacing: 10) {
                        Icono("branch", 14)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(r.branch).font(Letra.mono).foregroundStyle(Tono.texto).textSelection(.enabled).truncationMode(.middle)
                            HStack(spacing: 0) {
                                if let pr = r.pr, r.exists { if let u = URL(string: pr.url) { Link(pr.texto, destination: u).foregroundStyle(Tono.trabajo) } else { Text(pr.texto) }; if !r.sePuedeCerrar { Text(" · ") } }
                                if r.pr == nil || !r.exists || !r.sePuedeCerrar { Text(r.texto).help(r.texto) }
                            }.font(.system(size: 12)).foregroundStyle(Tono.t3)
                        }.lineLimit(1)
                        Spacer(minLength: 0)
                        BotonBarra("trash", "Borrar la rama y archivar la sesión") { preguntarBorrar(r) }
                    }
                    if r.sePuedeCerrar || r.porLlevar {
                        HStack(spacing: 8) {
                            if r.sePuedeCerrar { Button("Cerrar la sesión") { preguntarCerrar(r) }.buttonStyle(Boton(.principal)) }
                            else {
                                if r.pr?.state != "OPEN" { Button("Abrir pull request") { pedir("Abre la pull request de tu rama contra «\(r.base)»: haz commit de lo que quede pendiente, sube la rama y créala con gh pr create, con título y descripción en español. Dame el enlace y no la fusiones todavía.") }.buttonStyle(Boton()).help("Subir la rama y abrir su pull request, sin fusionarla") }
                                Button("Validar y fusionar") { preguntarFusionar(r) }.buttonStyle(Boton(.principal)).help("Ya lo has revisado: fusionar la pull request")
                            }
                        }
                    }
                }.foregroundStyle(Tono.t2).padding(.horizontal, 12).padding(.vertical, 10).background(Tono.s1, in: .rect(cornerRadius: 10)).overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(Tono.borde) }.padding(.horizontal, 14).padding(.vertical, 10)
            } else { Color.clear.frame(height: 0) }
        }
        // Una vez por minuto: la pull request se fusiona en GitHub sin que la sesión haga nada.
        .task(id: "\(s.estado) \(vuelta)") { while !Task.isCancelled { if let x = try? await tienda.api.rama(s.id), !Task.isCancelled { r = x }; try? await Task.sleep(for: .seconds(60)) } }
        .preguntar($pregunta)
    }
    private func pedir(_ t: String) { Task { await tienda.enviar(t, a: s, como: .ahora) } }
    private func preguntarFusionar(_ r: SituacionRama) {
        pregunta = Confirmacion(titulo: "¿Validar y fusionar en \(r.base)?", texto: "La sesión fusionará su pull request (o la abrirá y fusionará si aún no existe) y actualizará la rama principal sin tocar cambios ajenos. Si hay conflictos, te los explicará antes de resolverlos.", ok: "Validar y fusionar") {
            pedir("Lo he revisado y lo valido: fusiona tu pull request en «\(r.base)» con gh pr merge --merge (si aún no existe, haz commit de lo pendiente, súbela y créala antes). Después actualiza «\(r.base)» en la carpeta principal con git pull --ff-only, sin tocar otros cambios que haya allí. Si hay conflictos, explícamelos antes de resolverlos.")
        }
    }
    private func preguntarCerrar(_ r: SituacionRama) {
        pregunta = Confirmacion(titulo: "¿Cerrar esta sesión?", texto: "La \((r.pr?.texto ?? "").replacing("PR", with: "pull request")) en GitHub: su trabajo ya está a salvo. Se borra la carpeta de la rama \(r.branch) y la conversación va al Historial.", ok: "Cerrar") { borrar(false) }
    }
    private func preguntarBorrar(_ r: SituacionRama) {
        pregunta = r.aSalvo
            ? Confirmacion(titulo: "¿Borrar la rama y archivar la sesión?", texto: "Se borra la carpeta de la rama \(r.branch). Su trabajo ya está en \(r.base). La conversación queda en el Historial.", ok: "Borrar") { borrar(false) }
            : Confirmacion(titulo: "¿Borrar la rama sin llevarla?", texto: "\(r.texto). Si la borras, ese trabajo se pierde.", ok: "Borrar igualmente", peligro: true) { borrar(true) }
    }
    private func borrar(_ forzar: Bool) { Task { if await tienda.hacer({ try await $0.borrarRama(s.id, forzar: forzar) }) { app.cerrar(s.id) } } }
}
