import Foundation
import Testing
@testable import OrquestaKit

@Suite("Agrupar el chat") struct ChatTests {
    @Test func losPasosSeguidosSeJuntanEnUnaFila() {
        let r = agruparChat([
            item("u", "user", ["text": .texto("Hola")], ts: 1000),
            paso("a", "Read", ["file_path": .texto("/x/a.ts")], ts: 2000),
            paso("b", "Edit", ["file_path": .texto("/x/a.ts")], ts: 3000, ["add": .numero(3), "del": .numero(1)]),
            paso("c", "Edit", ["file_path": .texto("/x/a.ts")], ts: 3500, ["add": .numero(2)]),
            paso("d", "Bash", ["command": .texto("npm test"), "description": .texto("Pasar los tests")], ts: 4000, ["error": .bool(true)]),
            item("t", "assistant", ["text": .texto("Listo"), "model": .texto("claude-opus-5-6")], ts: 61000),
        ], ses())
        #expect(r.bloques.count == 4)
        guard case .grupo(let g) = r.bloques[1], case .cierre(let c) = r.bloques[3] else { Issue.record("orden inesperado"); return }
        #expect(g.resumen == "Editó 1 archivo, ejecutó 1 comando, leyó 1 archivo")
        #expect(g.detalle == "Pasar los tests"); #expect(g.mas == 5); #expect(g.menos == 1); #expect(g.fallos == 1); #expect(!g.enMarcha)
        #expect(c.ms == 60000); #expect(c.modelo == "claude-opus-5-6")
        #expect(r.turnos.map(\.estado) == [.mal])
    }

    @Test func loInternoNoSaleYCadaCosaVaAlSuyo() {
        let r = agruparChat([
            item("r", "user", ["text": .texto("[Orquesta] «Hija» (abcdef12) ha terminado")]),
            paso("a", "TodoWrite"), paso("b", "Agent"), paso("c", "ExitPlanMode", ["plan": .texto("# Plan")]),
            paso("d", "mcp__orquesta__crear_sesion", ["nombre": .texto("Hija")]), item("e", "event", ["event": .texto("interrupted")]),
        ], ses("x", ["status": .texto("working")]))
        #expect(r.bloques.map(\.clase) == ["aviso", "agente", "plan", "hija", "evento"])
    }

    @Test func mientrasTrabajaNoHayCierre() {
        let items = [item("u", "user", ts: 1000), item("t", "assistant", ["text": .texto("Voy")], ts: 5000)]
        #expect(agruparChat(items, ses("x", ["status": .texto("working")])).bloques.count == 2)
        #expect(agruparChat(items, ses()).bloques.count == 3)
        #expect(agruparChat(items, ses("x", ["status": .texto("needs_you")])).turnos.last?.estado == .teNecesita)
    }

    @Test func quéHaceCadaPaso() {
        #expect(textoPaso(paso("a", "Bash", ["command": .texto("ls")])) == "ls")
        #expect(textoPaso(paso("a", "Grep", ["pattern": .texto("x"), "path": .texto("/a/src")])) == "Buscar «x» en src")
        #expect(textoPaso(paso("a", "WebFetch", ["url": .texto("https://example.com/a")])) == "Leer example.com")
        #expect(textoPaso(paso("a", "mcp__github__crear_pr")) == "crear pr · github")
        #expect(textoPaso(paso("a", "mcp__orquesta__estado", ["id": .texto("abc")]), nombre: { _ in "Índice" }) == "Ver cómo va «Índice»")
    }

    @Test func listaDeTareas() {
        let t = tareas(de: [
            paso("a", "TaskCreate", ["subject": .texto("Uno")], ["output": .texto("Task #4 created")]),
            paso("b", "TaskCreate", ["subject": .texto("Dos"), "activeForm": .texto("Haciendo dos")], ["output": .texto("Task #5 created")]),
            paso("c", "TaskUpdate", ["taskId": .texto("4"), "status": .texto("completed")]),
            paso("d", "TaskUpdate", ["taskId": .texto("5"), "status": .texto("in_progress")]),
        ])
        #expect(t.map(\.id) == ["4", "5"]); #expect(t.map(\.estado) == ["completed", "in_progress"])
        #expect(tareas(de: [paso("a", "TaskCreate", ["subject": .texto("Uno")]), paso("b", "TaskUpdate", ["taskId": .texto("1"), "status": .texto("deleted")])]).isEmpty)
        #expect(tareas(de: [paso("a", "TodoWrite", ["todos": .lista([.objeto(["content": .texto("Z"), "status": .texto("pending")])])])]).first?.titulo == "Z")
    }

    @Test func tareasEnSegundoPlano() throws {
        func t(_ j: String) throws -> TareaFondo { try JSONDecoder().decode(TareaFondo.self, from: Data(j.utf8)) }
        let c = try t(#"{"id":"b1","tipo":"shell","estado":"running","descripcion":"Pasar las pruebas","comando":"npm test"}"#)
        #expect(c.titulo == "Pasar las pruebas"); #expect(c.clase == "Comando")
        #expect(c.detalle(nil) == "Comando")
        #expect(c.detalle(.init(ruta: "/t/b1.output", ultima: "", texto: "", recortada: false, desde: nil)) == "Comando · aún no ha escrito nada")
        #expect(c.detalle(.init(ruta: "/t/b1.output", ultima: "12 de 40", texto: "12 de 40", recortada: false, desde: nil)) == "12 de 40")
        let a = try t(#"{"id":"a1","tipo":"subagent","estado":"running","descripcion":"","agente":"Explore"}"#)
        #expect(a.titulo == "Tarea a1"); #expect(a.clase == "Subagente · Explore")
        // Un motor anterior no manda ni desde cuándo ni lo último.
        #expect(try JSONDecoder().decode(SalidaTarea.self, from: Data(#"{"ruta":null,"texto":"","recortada":false}"#.utf8)).desde == nil)
        #expect([0, 40e3, 60e3, 779e3, 3600e3, 3900e3].map(lleva) == ["1 s", "40 s", "1 min", "12 min", "1 h", "1 h 5 min"])
    }
    @Test func elResumenFinalSeSepara() {
        #expect(separarResumen("Hecho.\n\n**Resumen:** todo bien").resumen == "todo bien")
        #expect(separarResumen("Hecho.\n\n**Resumen:** todo bien").antes == "Hecho.")
        #expect(separarResumen("Sin nada").resumen == nil)
        #expect(separarResumen("En Resumen: no cuenta").resumen == nil)
    }
}

@Suite("Mensajes enviados que aún no han vuelto") struct BandejaTests {
    func p(_ clave: String, _ base: Int?, sesion: String = "s", at: Double = 1000) -> Enviado { Enviado(clave: clave, sesion: sesion, texto: "x", at: at, enCola: false, como: .ahora, base: base) }
    func u(_ id: String, _ ts: Double = 0) -> Item { item(id, "user", ["text": .texto("x")], ts: ts) }

    @Test func elDeVerdadRetiraAlProvisional() {
        var usados: Set<String> = []
        #expect(asentar([p("a", 1)], "s", [u("viejo"), u("n1")], &usados).isEmpty)
    }
    @Test func losDeAntesNoCuentan() { var us: Set<String> = []; #expect(asentar([p("a", 2)], "s", [u("1"), u("2")], &us).count == 1) }
    @Test func dosSeguidosSeRetiranPorOrden() {
        var us: Set<String> = []
        var b = asentar([p("a", 0), p("b", 0)], "s", [u("n1")], &us); #expect(b.map(\.clave) == ["b"])
        b = asentar(b, "s", [u("n1")], &us); #expect(b.map(\.clave) == ["b"])
        b = asentar(b, "s", [u("n1"), u("n2")], &us); #expect(b.isEmpty)
    }
    @Test func soloLosDeSuSesion() {
        var us: Set<String> = []
        #expect(asentar([p("z", 0, sesion: "otra"), p("a", 0)], "s", [item("r", "assistant")], &us).map(\.clave) == ["z", "a"])
    }
    @Test func sinConocerElChatSeGuiaPorLaHora() {
        var us: Set<String> = []
        #expect(asentar([p("a", nil, at: 100_000)], "s", [u("v", 1)], &us).count == 1)
        #expect(asentar([p("a", nil, at: 100_000)], "s", [u("n", 99_000)], &us).isEmpty)
    }
}

@Suite("Markdown") struct MarkdownTests {
    @Test func bloquesDeVerdad() {
        let m = leerMarkdown("# Título\n\nHola **mundo** y `x` en [web](https://example.com).\n\n- [x] uno\n- dos\n  1. tres\n\n> cita\n\n```ts\nlet a = 1\n```\n\n| A | B |\n|---|--:|\n| 1 | 2 |\n\n---")
        #expect(m.map(\.clase) == ["titulo", "parrafo", "lista", "cita", "codigo", "tabla", "linea"])
        guard case .parrafo(let t) = m[1], case .lista(let l) = m[2], case .codigo(let lengua, let c) = m[4], case .tabla(let cab, let filas, let lados) = m[5] else { Issue.record("mal leído"); return }
        #expect(t.contains(Trozo("mundo", [.negrita]))); #expect(t.contains(Trozo("x", [.codigo]))); #expect(t.contains(Trozo("web", [], enlace: "https://example.com")))
        #expect(l.puntos.count == 2); #expect(l.puntos[0].hecho == true); #expect(l.puntos[1].bloques.count == 2)
        #expect(lengua == "ts"); #expect(c == "let a = 1")
        #expect(cab.count == 2); #expect(filas.count == 1); #expect(lados == [.izquierda, .derecha])
    }
    @Test func elHTMLSeVeComoTexto() {
        guard case .parrafo(let t) = leerMarkdown("a <b>b</b>").first else { Issue.record("sin párrafo"); return }
        #expect(t.map(\.texto).joined() == "a <b>b</b>")
    }
    @Test(arguments: [
        ("Busca por **su ident", "Busca por **su ident**"), ("Usa `guardar", "Usa `guardar`"), ("Está ~~mal", "Está ~~mal~~"),
        ("```ts\nconst a = 1", "```ts\nconst a = 1\n```"), ("```\nx = a ** b", "```\nx = a ** b\n```"), ("Hola **mundo** y `x`.", "Hola **mundo** y `x`."),
        ("* uno\n* dos", "* uno\n* dos"), ("Texto **", "Texto "), ("Lista:\n\n- ", "Lista:\n\n"), ("Antes\n\n##", "Antes\n\n"),
        ("Mira [la guía](https://ejem", "Mira la guía"), ("Mira [la gu", "Mira la gu"),
    ]) func loQueSeEstáEscribiendoSeCierra(_ a: String, _ b: String) { #expect(cerrarMarkdown(a) == b) }
    @Test func adondeVaUnEnlace() {
        #expect(destinoEnlace("https://github.com/x") == .fuera(URL(string: "https://github.com/x")!))
        #expect(destinoEnlace("http://localhost:3000/admin") == .vista(3000))
        #expect(destinoEnlace("http://127.0.0.1:5173/") == .vista(5173))
        for malo in ["javascript:alert(1)", "file:///etc/passwd", "#arriba", "no es un enlace", "tel:112"] { #expect(destinoEnlace(malo) == nil) }
    }
}
