import AVFoundation
import Observation
import SwiftUI

@MainActor @Observable
final class Camera: NSObject {
    private(set) var on = false
    private(set) var denied = false
    private(set) var front = false

    @ObservationIgnored let session = AVCaptureSession()
    @ObservationIgnored private let output = AVCapturePhotoOutput()
    @ObservationIgnored private let queue = DispatchQueue(label: "camera")
    @ObservationIgnored private var waiting: CheckedContinuation<Data?, Never>?

    func start() async {
        guard await AVCaptureDevice.requestAccess(for: .video) else { denied = true; return }
        denied = false
        let ready = connect(front ? .front : .back)
        guard ready else { denied = true; return }
        await perform { $0.startRunning() }
        on = true
    }

    func stop() async { on = false; await perform { $0.stopRunning() } }

    func flip() async { front.toggle(); on = false; _ = connect(front ? .front : .back); on = true }

    // 開始と停止は時間がかかるので、画面とは別の列で行う
    private func perform(_ work: @escaping (AVCaptureSession) -> Void) async {
        let session = session
        await withCheckedContinuation { done in queue.async { work(session); done.resume() } }
    }

    private func connect(_ side: AVCaptureDevice.Position) -> Bool {
        guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: side), let input = try? AVCaptureDeviceInput(device: device) else { return false }
        session.beginConfiguration()
        defer { session.commitConfiguration() }
        session.sessionPreset = .photo
        session.inputs.forEach(session.removeInput)
        guard session.canAddInput(input) else { return false }
        session.addInput(input)
        if session.outputs.isEmpty { guard session.canAddOutput(output) else { return false }; session.addOutput(output) }
        if let line = output.connection(with: .video), line.isVideoRotationAngleSupported(90) { line.videoRotationAngle = 90 }
        return true
    }

    // 画面に見えていた範囲だけを、長辺1920pxで切り出す
    func shoot(aspect: CGFloat) async -> UIImage? {
        guard on, waiting == nil else { return nil }
        let data = await withCheckedContinuation { (done: CheckedContinuation<Data?, Never>) in
            waiting = done
            output.capturePhoto(with: AVCapturePhotoSettings(format: [AVVideoCodecKey: AVVideoCodecType.jpeg]), delegate: self)
        }
        guard let data, let image = UIImage(data: data) else { return nil }
        let long: CGFloat = 1920, size = aspect >= 1 ? CGSize(width: long, height: (long / aspect).rounded()) : CGSize(width: (long * aspect).rounded(), height: long)
        let k = max(size.width / image.size.width, size.height / image.size.height), w = image.size.width * k, h = image.size.height * k, mirror = front
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        return UIGraphicsImageRenderer(size: size, format: format).image { c in
            // 自分側のカメラは、見えていたとおり鏡の向きにする
            if mirror { c.cgContext.translateBy(x: size.width, y: 0); c.cgContext.scaleBy(x: -1, y: 1) }
            image.draw(in: CGRect(x: (size.width - w) / 2, y: (size.height - h) / 2, width: w, height: h))
        }
    }
}

extension Camera: AVCapturePhotoCaptureDelegate {
    nonisolated func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
        let data = error == nil ? photo.fileDataRepresentation() : nil
        Task { @MainActor in self.waiting?.resume(returning: data); self.waiting = nil }
    }
}

struct Finder: UIViewRepresentable {
    let session: AVCaptureSession
    final class Screen: UIView {
        override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
        var preview: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }
    }
    func makeUIView(context: Context) -> Screen {
        let view = Screen()
        view.backgroundColor = .white
        view.preview.session = session
        view.preview.videoGravity = .resizeAspectFill
        return view
    }
    func updateUIView(_ view: Screen, context: Context) {}
}
