import SwiftUI

@main
struct WhateverApp: App {
    // 画面が作り直されても、絵を描くページとカメラは1つだけにする
    @State private var studio = Studio()
    @State private var camera = Camera()

    var body: some Scene {
        WindowGroup { ContentView(studio: studio, camera: camera) }
    }
}

extension Color {
    static let ink = Color(red: 0x4A / 255, green: 0x3A / 255, blue: 0x32 / 255)
    static let line = Color(red: 0xE6 / 255, green: 0xDF / 255, blue: 0xDA / 255)
}
