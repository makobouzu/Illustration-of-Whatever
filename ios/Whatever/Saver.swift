import Photos

// イラストと元の写真を、同じ名前の2枚組で写真アプリに保存する
enum Saver {
    static func save(art: Data, photo: Data, words: Words) async -> Bool {
        let status = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
        guard status == .authorized || status == .limited else { return false }
        let format = DateFormatter()
        format.locale = Locale(identifier: "en_US_POSIX")
        format.dateFormat = "yyyy-MM-dd_HH-mm-ss"
        let name = "\(words.fileTitle)_\(format.string(from: Date()))"
        do {
            try await PHPhotoLibrary.shared().performChanges {
                for (data, end) in [(photo, "\(words.filePhoto).jpg"), (art, "\(words.fileArt).png")] {
                    let options = PHAssetResourceCreationOptions()
                    options.originalFilename = "\(name)_\(end)"
                    PHAssetCreationRequest.forAsset().addResource(with: .photo, data: data, options: options)
                }
            }
            return true
        } catch { return false }
    }
}
