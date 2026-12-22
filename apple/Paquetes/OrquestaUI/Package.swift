// swift-tools-version: 6.2
// El diseño: colores y tipografía de web/src/styles.css, muñecos, logotipos, Markdown y piezas sueltas. Sin pantallas ni red.
import PackageDescription

let package = Package(
    name: "OrquestaUI",
    defaultLocalization: "es",
    platforms: [.iOS(.v26), .macOS(.v26)],
    products: [.library(name: "OrquestaUI", targets: ["OrquestaUI"])],
    dependencies: [.package(path: "../OrquestaKit")],
    targets: [
        .target(name: "OrquestaUI", dependencies: ["OrquestaKit"]),
        .testTarget(name: "OrquestaUITests", dependencies: ["OrquestaUI"]),
    ]
)
