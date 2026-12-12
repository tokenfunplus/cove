// swift-tools-version: 5.10
import PackageDescription

let package = Package(
    name: "CoveLauncher",
    defaultLocalization: "en",
    platforms: [.macOS(.v13)],
    products: [
        .library(name: "CoveLauncher", targets: ["CoveLauncher"]),
        .executable(name: "CoveLauncherApp", targets: ["CoveLauncherApp"]),
        .executable(name: "cove", targets: ["CoveCommand"]),
    ],
    targets: [
        .target(name: "CoveLauncher"),
        .executableTarget(name: "CoveCommand", dependencies: ["CoveLauncher"]),
        .executableTarget(
            name: "CoveLauncherApp",
            dependencies: ["CoveLauncher"],
            resources: [.process("Resources")]
        ),
        .testTarget(name: "CoveLauncherTests", dependencies: ["CoveLauncher"]),
    ]
)
