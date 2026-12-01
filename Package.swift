// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "TopLeftMemo",
    platforms: [
        .macOS(.v14)
    ],
    products: [
        .executable(name: "TopLeftMemo", targets: ["TopLeftMemo"])
    ],
    targets: [
        .executableTarget(
            name: "TopLeftMemo",
            path: "Sources/TopLeftMemo"
        )
    ]
)
