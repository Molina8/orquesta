import Foundation
import Testing
@testable import OrquestaKit

@Suite("Este Mac") struct EsteMacTests {
    @Test func seEntiendeLoQueCuentaElInstalador() {
        #expect(PasoInstalacion("PASO Instalando tmux") == .paso("Instalando tmux"))
        #expect(PasoInstalacion("FALLO No se puede descargar tmux\r") == .fallo("No se puede descargar tmux"))
        #expect(PasoInstalacion("AVISO Claude Code no se ha podido instalar") == .aviso("Claude Code no se ha podido instalar"))
        #expect(PasoInstalacion("LISTO") == .listo)
        for l in ["", "added 30 packages in 2s", "PASOS", "npm FALLO algo"] { #expect(PasoInstalacion(l) == nil) }
    }
    @Test func seLlamaEsteMacYLosDemasComoSuMaquina() {
        #expect(nombreServidor(baseEsteMac, "Mac-mini.local") == "Este Mac")
        #expect(nombreServidor(URL(string: "http://127.0.0.1:18990")!, "taller") == "taller")
    }
    #if os(macOS)
    /// Un instalador de mentira en una carpeta personal de mentira.
    @MainActor private func con(_ guion: String, contesta: Bool = true) throws -> (EsteMac, URL) {
        let casa = FileManager.default.temporaryDirectory.appendingPathComponent("este-mac-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: casa.appendingPathComponent("Library/LaunchAgents"), withIntermediateDirectories: true)
        let f = casa.appendingPathComponent("instalar.sh"); try Data(guion.utf8).write(to: f)
        return (EsteMac(guion: f, casa: casa, http: HTTPFalso { _ in contesta ? (200, try ejemplo("version-sin-entrar"), [:]) : (500, Data(), [:]) }), casa)
    }
    @MainActor @Test func seEnciendeYSeApaga() async throws {
        let (m, casa) = try con("[ \"$1\" = apagar ] || { echo PASO Uno; echo ruido; echo ruido >&2; echo AVISO Algo; }; echo LISTO")
        await m.mirar(); #expect(m.estado == .apagado && !m.encendido)
        #expect(await m.encender()); #expect(m.estado == .enMarcha && m.aviso == "Algo")
        try FileManager.default.createDirectory(at: casa.appendingPathComponent(".orquesta"), withIntermediateDirectories: true)
        try Data(#"{"password":"sol-mar-1","secret":"x"}"#.utf8).write(to: casa.appendingPathComponent(".orquesta/config.json"))
        #expect(m.clave == "sol-mar-1")
        #expect(await m.apagar()); #expect(m.estado == .apagado)
    }
    @MainActor @Test func siFallaDiceLoQueDiceElInstalador() async throws {
        let (m, _) = try con("echo PASO Uno; echo FALLO Faltan las herramientas; exit 1")
        #expect(await m.encender() == false); #expect(m.estado == .fallo("Faltan las herramientas"))
        let (n, _) = try con("echo 'npm ERR! sin red' >&2; exit 1")
        #expect(await n.encender() == false); #expect(n.estado == .fallo("No se ha podido terminar. npm ERR! sin red"))
        #expect(await EsteMac(guion: nil).encender() == false)
    }
    @MainActor @Test func instaladoPeroSinContestarNoPareceEncendido() async throws {
        let (m, casa) = try con("", contesta: false)
        try Data().write(to: casa.appendingPathComponent("Library/LaunchAgents/app.orquesta.motor.plist"))
        await m.mirar(); #expect(!m.encendido && m.estado != .apagado)
    }
    #endif
}
