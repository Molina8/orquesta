import Foundation
import Testing
@testable import OrquestaKit

@Suite("Estado de las sesiones") struct EstadoTests {
    @Test func indicadores() {
        #expect(indicador(ses("a", ["status": .texto("needs_you")])) == .teNecesita)
        #expect(indicador(ses("a", ["status": .texto("working")])) == .trabajando)
        #expect(indicador(ses("a", ["status": .texto("queued")])) == .enPausa)
        #expect(indicador(ses("a", ["stoppedAt": .numero(10)])) == .porRevisar)
        #expect(indicador(ses("a", ["stoppedAt": .numero(4)])) == .reposo)
        #expect(indicador(ses(), ultimo: fallo) == .fallo)
        #expect(Indicador.teNecesita.punto == .pregunta); #expect(Indicador.trabajando.punto == .trabaja); #expect(Indicador.arrancando.punto == .trabaja)
        #expect(Indicador.porRevisar.punto == .listo); #expect(Indicador.fallo.punto == .falla); #expect(Indicador.enPausa.punto == .cola)
        #expect(Indicador.reposo.punto == nil); #expect(Indicador.cerrada.punto == nil)
    }
    @Test func arbol() {
        let a = Arbol([ses("dir", ["projectId": .texto("p1")]), ses("hija", ["projectId": .texto("p1"), "parentId": .texto("dir")]),
                       ses("fuera", ["projectId": .texto("p2"), "parentId": .texto("dir")]), ses("suelta", ["projectId": .texto("p2"), "parentId": .texto("bot")])])
        #expect(a.raices("p1").map(\.id) == ["dir"]); #expect(a.hijas("dir").map(\.id) == ["hija"]); #expect(a.raices("p2").map(\.id) == ["fuera", "suelta"])
    }
    @Test func chatsAlFinalYSoloSiHay() throws {
        guard case .proyectos(let ps) = try JSONDecoder().decode(Evento.self, from: ejemplo("ws/projects")) else { Issue.record("sin proyectos"); return }
        #expect(proyectosVisibles(ps, []).count == 3)
        #expect(proyectosVisibles(ps, [ses("a", ["projectId": .texto("chats")])]).last?.id == "chats")
    }
    @Test func lineas() {
        #expect(lineaSesion(ses("a", ["model": .texto("opus"), "statusline": .objeto(["model": .texto("Opus 5.5")]), "branch": .texto("main")])) == "Opus 5.5")
        #expect(lineaSesion(ses("a", ["provider": .texto("openrouter"), "model": .texto("claude-sonnet-5-5")])) == "Sonnet 5.5 · OpenRouter")
        #expect(lineaSesion(ses("a", ["agent": .texto("codex")])) == "Codex")
        #expect(lineaSesion(ses("a", ["statusline": .objeto(["model": .texto("Haiku 5.5")]), "rama": .objeto(["branch": .texto("orq/a"), "base": .texto("main")])])) == "Haiku 5.5 · orq/a")
        #expect(subtituloSesion(ses("a", ["asleep": .bool(true)]), .reposo) == "Dormida · despierta al escribirle")
    }
    @Test func nombres() {
        #expect(nombreModelo("gpt-6-codex") == "GPT-6 Codex"); #expect(nombreModelo("gpt-6") == "GPT-6"); #expect(nombreModelo("claude-opus-5-5") == "Opus 5.5")
        #expect(nombreModelo("gemini-4-hydrogen") == "Gemini 4"); #expect(nombreModelo("rarísimo") == "rarísimo"); #expect(nombreModelo(nil) == "")
        #expect(duracion(500) == "1 s"); #expect(duracion(65_000) == "1 min 5 s"); #expect(duracion(3_700_000) == "1 h 1 min")
    }
    @Test func modosDeLosAgentes() {
        #expect(modosACP([.init(id: "default", label: "Default"), .init(id: "plan", label: "Plan")]).map(\.id) == ["default", "plan", "auto"])
        #expect(modosACP([.init(id: "auto", label: "Auto")]).map(\.id) == ["auto"]); #expect(modosACP([]).isEmpty)
        #expect(modo("bypassPermissions").label == "Sin permisos"); #expect(modo(nil).id == "manual")
    }
    @Test func uso() {
        let ahora = 1_000_000_000.0, h = 3_600_000.0
        let u = normalizarUso(Uso(h5: 90, d7: 41, r5: ahora - 60e3, r7: ahora + h, at: ahora - 3 * h), ahora: ahora)
        #expect(u?.h5 == 0); #expect(u?.r5 == nil); #expect(u?.d7 == 41)
        #expect(normalizarUso(Uso(h5: 50, d7: 20, at: ahora - 6 * h), ahora: ahora)?.h5 == nil)
        #expect(normalizarUso(nil) == nil)
        #expect(faltan(ahora + 130 * 60e3, ahora: ahora) == "2 h 10 min"); #expect(faltan(ahora + 26 * h, ahora: ahora) == "1 día")
    }
}

@Suite("Uso de cada cuenta") struct CuentasTests {
    let ahora = 1_000_000_000.0, h = 3_600_000.0
    @Test func claudeSaleSiempreYAntigravitySiHayLectura() {
        let solo = usoPorCuenta([], nil, [:], ahora: ahora)
        #expect(solo.map(\.id) == ["claude"]); #expect(solo[0].ventanas.map(\.valor) == [nil, nil]); #expect(solo[0].enBarra)
        let l = usoPorCuenta([ses("a"), ses("b", ["status": .texto("ended")])], Cuotas(claude: Uso(h5: 41, d7: 83, r5: ahora + h, r7: ahora + 50 * h, at: ahora), antigravity: Uso(d7: 18, r7: ahora + h, at: ahora)), [:], ahora: ahora)
        #expect(l.map(\.id) == ["claude", "antigravity"]); #expect(l[0].sesiones == 1); #expect(l[0].peor == 83)
        #expect(l[1].ventanas.map(\.nombre) == ["Semana"])
    }
    @Test func lasClavesDeAPIDicenLoQueGastan() {
        let g = ["openrouter": Gasto(hoy: 0.49, mes: 12.3, total: 41.7), "xai": Gasto(hoy: 0, mes: 3, total: 3), "openai": Gasto(hoy: 1, mes: 3, total: 3)]
        let l = usoPorCuenta([ses("a", ["agent": .texto("opencode"), "provider": .texto("openrouter")]), ses("b", ["agent": .texto("codex")])], nil, g, ahora: ahora)
        #expect(l.map(\.id) == ["claude", "openrouter", "codex", "openai", "xai"])
        #expect(l[1].tipo == .pagoPorUso); #expect(l[1].nombre == "OpenRouter"); #expect(l[1].gasto?.hoy == 0.49); #expect(l[2].tipo == .sinDatos)
        #expect(l.filter(\.enBarra).map(\.id) == ["claude", "openrouter", "codex", "openai"])
    }
    @MainActor @Test func elGastoLlegaALaTienda() throws {
        let t = Tienda(api: ClienteAPI(base: URL(string: "https://taller.example")!, token: nil, http: HTTPFalso { _ in (500, Data(), [:]) }), abre: AbridorFalso([]))
        t.aplicar(try JSONDecoder().decode(Evento.self, from: ejemplo("ws/state"))); #expect(t.gasto["openrouter"] != nil)
        t.aplicar(try JSONDecoder().decode(Evento.self, from: Data(#"{"t":"gasto","gasto":{"xai":{"hoy":2,"mes":3,"total":4}}}"#.utf8))); #expect(t.gasto == ["xai": Gasto(hoy: 2, mes: 3, total: 4)])
    }
    @Test func textos() {
        #expect(cuentaAtras(ahora + 35 * 60e3, ahora: ahora) == "35m"); #expect(cuentaAtras(ahora + 2.8 * h, ahora: ahora) == "2h 48m")
        #expect(cuentaAtras(ahora + 102 * h, ahora: ahora) == "4d 6h"); #expect(cuentaAtras(ahora - h, ahora: ahora) == "0m")
        #expect(dolares(0.49) == "$0.49"); #expect(dolares(12.34) == "$12.3"); #expect(dolares(141.7) == "$142")
        #expect(tamaño(9_300_000_000) == "8.7 GB"); #expect(tamaño(5_242_880) == "5 MB")
    }
}

@Suite("Lo que espera respuesta") struct PendientesTests {
    func pend(_ kind: String, _ tool: String, _ input: [String: JSON]) -> Pendiente {
        ses("a", ["pending": .lista([.objeto(["reqId": .texto("r"), "kind": .texto(kind), "tool": .texto(tool), "input": .objeto(input), "at": .numero(1)])])]).pending[0]
    }
    @Test func quéPide() {
        let b = resumenPermiso(pend("permission", "Bash", ["command": .texto("rm x"), "description": .texto("Borrar x")]))
        #expect(b.titulo == "Borrar x"); #expect(b.detalle == "rm x")
        let e = resumenPermiso(pend("permission", "Edit", ["file_path": .texto("/a/b.ts"), "old_string": .texto("1"), "new_string": .texto("2")]))
        #expect(e.titulo == "Editar b.ts"); #expect(e.detalle == "/a/b.ts\n\n− 1\n+ 2")
        #expect(resumenPermiso(pend("permission", "mcp__pagos__crear_cobro", [:])).titulo == "Usar crear cobro de pagos")
        #expect(resumenPermiso(pend("permission", "Bash", ["pantalla": .bool(true), "titulo": .texto("Algo")])).titulo == "Algo")
        #expect(titular(pend("plan", "", [:])) == "Tiene un plan listo para que lo revises")
        #expect(titular(pend("secreto", "", ["nombre": .texto("X")])) == "Necesita un secreto: X")
        #expect(titular(pend("algo-nuevo", "Otra", [:])) == "Usar Otra")
    }
    @Test func respuestas() {
        let p = pend("question", "AskUserQuestion", ["questions": .lista([
            .objeto(["question": .texto("¿A?"), "options": .lista([.objeto(["label": .texto("Uno (Recomendada)")]), .objeto(["label": .texto("Dos")])])]),
            .objeto(["question": .texto("¿B?"), "multiSelect": .bool(true), "options": .lista([.objeto(["label": .texto("X")]), .objeto(["label": .texto("Y")])])]),
        ])])
        var r = Respuestas(p)
        #expect(r.preguntas[0].opciones[0].recomendada); #expect(r.preguntas[0].opciones[0].titulo == "Uno")
        #expect(r.paraEnviar() == ["¿A?": "Uno (Recomendada)", "¿B?": ""])
        r.pulsar(0, "Dos"); r.pulsar(1, "X"); r.pulsar(1, "Y"); r.pulsar(1, "X"); r.pulsar(1, Respuestas.otra); r.otras[1] = "Z"
        #expect(r.paraEnviar() == ["¿A?": "Dos", "¿B?": "Y, Z"])
    }
}

@Suite("Bots") struct BotsTests {
    func t(_ id: String, _ c: [String: JSON]) -> Sesion { ses(id, ["batutaId": .texto("b1")].merging(c) { $1 }) }
    @Test func estados() {
        #expect(estadoBot([], [:]) == .init(pose: .reposo, aviso: 0))
        #expect(estadoBot([t("a", ["status": .texto("needs_you")]), t("b", ["status": .texto("working")]), t("c", ["status": .texto("needs_you")])], [:]) == .init(pose: .necesita, aviso: 2))
        #expect(estadoBot([t("a", ["status": .texto("queued")])], [:]).pose == .trabaja); #expect(puntoBot([t("a", ["status": .texto("queued")])], [:]) == .cola)
        #expect(estadoBot([t("f", ["lastActivity": .numero(9)]), t("v", [:])], ["f": fallo]).pose == .falla)
        #expect(estadoBot([t("a", ["stoppedAt": .numero(10)])], [:]).pose == .listo)
    }
    @Test func cuentanSusHijas() {
        let l = trabajos(de: "b1", en: [t("chat", [:]), ses("h", ["parentId": .texto("chat"), "status": .texto("needs_you")]), ses("z")])
        #expect(l.map(\.id) == ["chat", "h"])
    }
    @Test func secciones() throws {
        let s = SeccionesBots(try JSONDecoder().decode(ListaBots.self, from: ejemplo("batutas")).batutas)
        #expect(s.fijadas.map(\.nombre) == ["Timbal"]); #expect(s.sueltas.map(\.nombre) == ["Corchea", "Triángulo"])
        #expect(s.grupos.map(\.nombre) == ["Web"]); #expect(s.grupos[0].bots.map(\.nombre) == ["Celesta", "Carillón"])
    }
    @Test func loQueEsperaRespuesta() {
        let p: JSON = .lista([.objeto(["reqId": .texto("r"), "kind": .texto("permission"), "at": .numero(9)])])
        let l = esperas(de: "b1", chat: "chat", en: [t("chat", ["pending": p]), t("rutina", ["pending": p]), t("terminal", ["status": .texto("needs_you"), "lastActivity": .numero(3)])])
        #expect(l.map(\.sesion.id) == ["terminal", "rutina"]); #expect(l[0].pendiente == nil)
    }
}
