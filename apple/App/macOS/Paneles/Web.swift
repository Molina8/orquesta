import AppKit
import OrquestaKit
import OrquestaUI
import SwiftUI
import WebKit

/// La web que ha arrancado la sesión en el servidor, en vivo (Panels.tsx › WebPanel).
struct PanelWeb: View {
    let s: Sesion
    @Environment(ModeloApp.self) private var app
    @Environment(Tienda.self) private var tienda
    @State private var datos: Puertos?
    @State private var error: String?
    @State private var todos = false
    @State private var otro = ""
    @State private var vuelta = 0
    @State private var eligiendo = false
    @State private var sinPermiso = false

    var body: some View {
        Group {
            if let puerto = app.puertos[s.id], let datos, let peticion = tienda.api.peticionVista(puerto, datos) {
                CabeceraPanel(clase: .web, titulo: "localhost:\(puerto)", nota: eligiendo ? "Haz clic en un elemento · Esc para salir" : "Vista previa en vivo") {
                    BotonBarra("pointer", eligiendo ? "Dejar de seleccionar" : "Seleccionar un elemento para referenciarlo en tu mensaje", marcado: eligiendo) { eligiendo.toggle() }
                    BotonBarra("refresh", "Recargar") { eligiendo = false; sinPermiso = false; vuelta += 1 }
                    BotonBarra("link", "Abrir en el navegador") { if let u = peticion.url { NSWorkspace.shared.open(u) } }
                    BotonBarra("left", "Elegir otro") { elegir(nil) }
                }
                if sinPermiso { PanelVacio("La Orquesta de este servidor aún no deja ver la vista previa desde esta app. Actualízala desde la web, en Ajustes › Acerca de.") }
                else { Visor(peticion: peticion, eligiendo: $eligiendo, sinPermiso: $sinPermiso) { x in añadir(x, puerto) }.id("\(puerto) \(vuelta)").frame(maxWidth: .infinity, maxHeight: .infinity) }
            } else {
                CabeceraPanel(clase: .web, nota: rutaCorta(s.cwd)) {}
                lista
            }
        }
        .task { while !Task.isCancelled { do { datos = try await tienda.api.puertos(); error = nil } catch { if !Task.isCancelled, datos == nil { self.error = error.localizedDescription } }; try? await Task.sleep(for: .seconds(5)) } }
    }
    private var lista: some View {
        let mios = (datos?.ports ?? []).filter { $0.sessions.contains(s.id) }, ajenos = (datos?.ports ?? []).filter { !$0.sessions.contains(s.id) }
        return ScrollView {
            VStack(alignment: .leading, spacing: 6) {
                if datos == nil { Text(error ?? "Buscando servidores…").font(Letra.boton).foregroundStyle(Tono.t2) }
                else {
                    if mios.isEmpty { Text("No hay ningún servidor arrancado en este proyecto. Pídele al agente que lo levante (por ejemplo «arranca el servidor de desarrollo») y aparecerá aquí.").font(Letra.boton).foregroundStyle(Tono.t2).padding(.bottom, 8) }
                    ForEach(mios) { fila($0) }
                    if !ajenos.isEmpty { Button("\(todos ? "Ocultar" : "Ver") otros puertos de la máquina (\(ajenos.count))") { todos.toggle() }.buttonStyle(.plain).font(.system(size: 13)).foregroundStyle(Tono.t2).padding(.top, 8).padding(.bottom, 4) }
                    if todos { ForEach(ajenos) { fila($0) } }
                    HStack(spacing: 8) { TextField("Otro puerto", text: $otro, prompt: Text("Otro puerto…")).campo().onSubmit(verOtro); Button("Ver", action: verOtro).buttonStyle(Boton()) }.padding(.top, 6)
                }
            }.padding(.horizontal, 16).padding(.vertical, 14).frame(maxWidth: .infinity, alignment: .leading)
        }.frame(maxHeight: .infinity)
    }
    private func fila(_ p: Puerto) -> some View {
        Button { elegir(p.port) } label: {
            HStack(alignment: .firstTextBaseline, spacing: 10) { Text(verbatim: ":\(p.port)").fontWeight(.semibold).monospacedDigit().frame(width: 56, alignment: .leading); Text(p.proc); Text(rutaCorta(p.cwd)).font(.system(size: 12.5)).foregroundStyle(Tono.t2).truncationMode(.middle); Spacer(minLength: 0) }
                .lineLimit(1).font(Letra.boton).foregroundStyle(Tono.texto).padding(.horizontal, 12).padding(.vertical, 10).overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(Tono.borde) }
        }.buttonStyle(Fila()).accessibilityIdentifier("puerto-\(p.port)")
    }
    private func verOtro() { if let n = Int(otro.trimmingCharacters(in: .whitespaces)), (1024...65535).contains(n) { elegir(n); otro = "" } }
    private func elegir(_ n: Int?) { app.puertos[s.id] = n; eligiendo = false; sinPermiso = false; vuelta += 1 }
    private func añadir(_ x: Visor.Elegido, _ puerto: Int) {
        let clave = app.claveBorrador + "/" + s.id, ya = app.borradores[clave].trimmingCharacters(in: .whitespacesAndNewlines)
        app.borradores[clave] = (ya.isEmpty ? "" : ya + "\n\n") + referenciaElemento(puerto: puerto, ruta: x.ruta, selector: x.selector, html: x.html) + "\n"
        tienda.aviso = .init(texto: "Elemento añadido a tu mensaje", malo: false)
    }
}

/// El navegador. La página es la del proyecto, no de Orquesta: lo único que puede decirle a la app es qué elemento has señalado.
private struct Visor: NSViewRepresentable {
    struct Elegido { let ruta, selector, html: String }
    let peticion: URLRequest
    @Binding var eligiendo: Bool
    @Binding var sinPermiso: Bool
    let elegido: @MainActor (Elegido) -> Void

    func makeCoordinator() -> Guia { Guia(self) }
    func makeNSView(context: Context) -> WKWebView {
        let c = WKWebViewConfiguration()
        c.userContentController.add(context.coordinator, name: "orquesta")
        let w = WKWebView(frame: .zero, configuration: c)
        w.navigationDelegate = context.coordinator; w.uiDelegate = context.coordinator
        w.allowsBackForwardNavigationGestures = true; w.isInspectable = true
        w.setAccessibilityIdentifier("vista-web")
        w.load(peticion)
        return w
    }
    func updateNSView(_ w: WKWebView, context: Context) {
        context.coordinator.visor = self
        if context.coordinator.encendido != eligiendo { context.coordinator.encender(w, eligiendo) }
    }
    static func dismantleNSView(_ w: WKWebView, coordinator: Guia) { w.stopLoading(); w.configuration.userContentController.removeScriptMessageHandler(forName: "orquesta") }

    final class Guia: NSObject, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
        var visor: Visor
        var encendido = false
        init(_ v: Visor) { visor = v }
        func encender(_ w: WKWebView, _ si: Bool) {
            encendido = si
            w.evaluateJavaScript("window.__orqElegir && window.__orqElegir(\(si))", completionHandler: nil)
            if si { w.window?.makeFirstResponder(w) }
        }
        func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
            guard encendido, m.frameInfo.isMainFrame, let d = m.body as? [String: Any], let que = d["orq"] as? String else { return }
            encendido = false; visor.eligiendo = false
            if que == "picked", let sel = d["selector"] as? String, let html = d["html"] as? String { visor.elegido(Elegido(ruta: String((d["path"] as? String ?? "/").prefix(300)), selector: String(sel.prefix(500)), html: String(html.prefix(1000)))) }
        }
        func webView(_ w: WKWebView, didFinish navigation: WKNavigation!) { if encendido { encender(w, true) } }
        /// Un 401 en la puerta de Orquesta: el motor es anterior a esto.
        func webView(_ w: WKWebView, decidePolicyFor r: WKNavigationResponse) async -> WKNavigationResponsePolicy {
            if let h = r.response as? HTTPURLResponse, h.statusCode == 401, h.url?.path().hasPrefix("/__orquesta/") == true { visor.sinPermiso = true; return .cancel }
            return .allow
        }
        /// Lo que la página abre en otra ventana: lo suyo, aquí mismo; lo de fuera, en tu navegador.
        func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? {
            if let u = a.request.url { if u.host() == w.url?.host(), u.port == w.url?.port { w.load(a.request) } else if case .fuera(let x) = destinoEnlace(u.absoluteString) { NSWorkspace.shared.open(x) } }
            return nil
        }
        func webView(_ w: WKWebView, runJavaScriptAlertPanelWithMessage t: String, initiatedByFrame f: WKFrameInfo) async { _ = await decir(t, w, false) }
        func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage t: String, initiatedByFrame f: WKFrameInfo) async -> Bool { await decir(t, w, true) }
        private func decir(_ t: String, _ w: WKWebView, _ duda: Bool) async -> Bool {
            guard let v = w.window else { return false }
            let a = NSAlert(); a.messageText = "La página dice"; a.informativeText = String(t.prefix(1000)); a.addButton(withTitle: "Aceptar"); if duda { a.addButton(withTitle: "Cancelar") }
            return await a.beginSheetModal(for: v) == .alertFirstButtonReturn
        }
    }
}
