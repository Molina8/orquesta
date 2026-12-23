// swift-tools-version: 6.2
// Todo lo que no es interfaz: modelos, cliente de la API, conexión en vivo, agrupación del chat, borradores y llavero.
// Se prueba también en Linux: `swift test` (ver apple/README.md).
import PackageDescription

let package = Package(
    name: "OrquestaKit",
    platforms: [.iOS(.v26), .macOS(.v26)],
    products: [.library(name: "OrquestaKit", targets: ["OrquestaKit"])],
    dependencies: [.package(url: "https://github.com/swiftlang/swift-markdown.git", exact: "0.9.0")],
    targets: [
        .target(name: "OrquestaKit", dependencies: [.product(name: "Markdown", package: "swift-markdown")]),
        .testTarget(name: "OrquestaKitTests", dependencies: ["OrquestaKit"]),
    ]
)
