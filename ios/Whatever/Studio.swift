import Observation
import SwiftUI
import WebKit

// 絵の上に出す素材の題名。x と y は絵の中の位置(0〜1)
struct Tag: Equatable { let ja, en: String; let x, y: Double }
struct Found: Equatable { let ja, en: String }

// 絵を描くページ(ios/Web)と、SwiftUI の画面をつなぐ
@MainActor @Observable
final class Studio: NSObject {
    enum Mode { case live, work, done }
    enum Trouble { case broken, busy, photo, unfit }
    enum Report { case ready, sending, sent, unsent }

    private(set) var mode = Mode.live
    private(set) var trouble: Trouble?
    private(set) var loading: Double?
    private(set) var step = 0.0
    private(set) var names: [Found] = []
    private(set) var tag: Tag?
    private(set) var checking = false
    // いま描いている素材。下の輪の中に出す
    private(set) var now: UIImage?
    private(set) var thumbs: (photo: UIImage?, art: UIImage?) = (nil, nil)
    private(set) var photo = false
    var report = Report.ready
    // 描けない写真が24時間に5回続いたら、最後の1回から24時間カメラを止める
    private(set) var locked = Studio.full(Studio.refused)
    // 絵の横÷縦
    private(set) var shape: CGFloat = 1

    @ObservationIgnored let web: WKWebView
    @ObservationIgnored private let files: Files
    @ObservationIgnored private var open = false
    @ObservationIgnored private var waiting = false
    @ObservationIgnored private var lang = Lang.en
    @ObservationIgnored private var count = 0
    @ObservationIgnored private var touched = false
    @ObservationIgnored private var calls: [Int: Task<Void, Never>] = [:]
    @ObservationIgnored private var saving: CheckedContinuation<(art: Data, photo: Data)?, Never>?

    override init() {
        let files = Files(), config = WKWebViewConfiguration()
        self.files = files
        config.setURLSchemeHandler(files, forURLScheme: Files.scheme)
        config.suppressesIncrementalRendering = false
        web = WKWebView(frame: UIScreen.main.bounds, configuration: config)
        super.init()
        web.configuration.userContentController.add(Relay(self), name: "whatever")
        web.navigationDelegate = self
        web.isUserInteractionEnabled = false
        web.scrollView.isScrollEnabled = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.isAccessibilityElement = false
        // iOS 26 からの、画面の上端をぼかす見た目を止める
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) { web.scrollView.topEdgeEffect.isHidden = true; web.scrollView.bottomEdgeEffect.isHidden = true }
        #endif
        #if DEBUG
        web.isInspectable = true
        #endif
        reload()
    }

    // ページごと開き直すと、途中の仕事もすべて止まる
    private func reload() {
        open = false
        calls.values.forEach { $0.cancel() }
        calls.removeAll()
        saving?.resume(returning: nil)
        saving = nil
        web.load(URLRequest(url: URL(string: "\(Files.scheme)://app/")!))
    }

    func shoot(_ image: UIImage, lang: Lang) {
        guard let data = image.jpegData(compressionQuality: 0.92) else { trouble = .photo; return }
        files.photo = data
        self.lang = lang
        shape = image.size.width / max(1, image.size.height)
        let small = CGSize(width: (image.size.width / 4).rounded(), height: (image.size.height / 4).rounded())
        thumbs = (UIGraphicsImageRenderer(size: small).image { _ in image.draw(in: CGRect(origin: .zero, size: small)) }, nil)
        begin()
    }

    // 画面の中で、絵が置かれている場所。ふだんは画面いっぱい、撮った後に画面を回したときは全体が見える大きさ(ios/Web/app.js の fit と同じ)
    func frame(in size: CGSize) -> CGRect {
        let off = size.width / max(1, size.height) / shape, across = size.width / shape
        let height = max(off, 1 / off) > 1.25 ? min(across, size.height) : max(across, size.height), width = height * shape
        return CGRect(x: (size.width - width) / 2, y: (size.height - height) / 2, width: width, height: height)
    }

    // できた絵と元の写真を切り替える
    func turn(_ photo: Bool) { self.photo = photo; tag = nil; run("app.show(\(photo))") }

    // 同じ写真でもう一度描く
    func again() { reload(); begin() }

    private func begin() {
        trouble = nil; step = 0; names = []; tag = nil; now = nil; checking = false; photo = false; touched = false
        mode = .work
        waiting = true
        send()
    }

    private func send() {
        guard open, waiting else { return }
        waiting = false
        count += 1
        run("app.shoot(\(count), '\(lang.rawValue)')")
    }

    // カメラに戻る。描いている途中なら、やめる
    func leave() {
        let busy = mode == .work
        mode = .live; trouble = nil; tag = nil; now = nil; names = []; checking = false; waiting = false; loading = nil
        if busy { reload() }
    }

    func touch(_ point: CGPoint) { touched = true; run("app.touch(\(point.x), \(point.y))") }

    func send(_ why: String) { report = .sending; run("app.report('\(why)')") }

    private static var refused: [Double] { (UserDefaults.standard.array(forKey: "refused") as? [Double] ?? []).filter { Date.now.timeIntervalSince1970 - $0 < 86400 } }
    private static func full(_ times: [Double]) -> Bool { times.count >= 5 }
    private func refuse() {
        let times = Self.refused + [Date.now.timeIntervalSince1970]
        UserDefaults.standard.set(times, forKey: "refused")
        locked = Self.full(times)
    }
    // AIの返事を待っている間
    var looking: Bool { mode == .work && loading == nil && trouble == nil && !checking && names.isEmpty && now == nil }
    func unlock() { locked = Self.full(Self.refused) }

    func pictures() async -> (art: Data, photo: Data)? {
        guard saving == nil else { return nil }
        return await withCheckedContinuation { saving = $0; run("app.save()") }
    }

    private func run(_ script: String) { web.evaluateJavaScript(script, completionHandler: nil) }

    private func stop(_ why: Trouble) {
        guard mode == .work else { return }
        trouble = why; tag = nil; names = []; checking = false; loading = nil; waiting = false
    }

    // ページからの知らせ
    fileprivate func hear(_ type: String, _ value: Any) {
        switch type {
        case "open": open = true; run("app.warm()"); send()
        case "load": loading = value as? Double
        case "step": step = value as? Double ?? step
        case "names": names = (value as? [[String: Any]] ?? []).compactMap { d in (d["ja"] as? String).map { Found(ja: $0, en: d["en"] as? String ?? $0) } }
        case "now": if mode == .work { now = Self.image(value) }
        case "checking": checking = value as? Bool ?? false
        case "tag": if mode == .work { tag = Self.tag(value) }
        case "touch": if mode == .done { tag = Self.tag(value) }
        case "done":
            guard mode == .work, trouble == nil else { return }
            thumbs.art = Self.image(value)
            mode = .done; now = nil; checking = false; names = []; photo = false
            run("app.show(false)")
            let last = tag
            Task { try? await Task.sleep(for: .seconds(1.5)); if !touched, tag == last { tag = nil } }
        case "error":
            if mode == .work, value as? String == "unfit" { refuse() }
            stop(value as? String == "unfit" ? .unfit : value as? String == "busy" ? .busy : value as? String == "photo" ? .photo : .broken)
        case "reported": report = value as? Bool == true ? .sent : .unsent
        case "broken": stop(.broken)
        case "files":
            let d = value as? [String: String], art = d?["art"].flatMap { Data(base64Encoded: $0) }, photo = d?["photo"].flatMap { Data(base64Encoded: $0) }
            if let art, let photo { saving?.resume(returning: (art, photo)) } else { saving?.resume(returning: nil) }
            saving = nil
        case "fetch": if let d = value as? [String: Any] { ask(d) }
        case "cancel": if let id = value as? Int { calls.removeValue(forKey: id)?.cancel() }
        default: break
        }
    }

    private static func tag(_ value: Any) -> Tag? {
        guard let d = value as? [String: Any], let ja = d["ja"] as? String, let x = d["x"] as? Double, let y = d["y"] as? Double else { return nil }
        return Tag(ja: ja, en: d["en"] as? String ?? ja, x: min(1, max(0, x)), y: min(1, max(0, y)))
    }

    private static func image(_ value: Any) -> UIImage? {
        guard let s = value as? String, let comma = s.firstIndex(of: ",") else { return nil }
        return Data(base64Encoded: String(s[s.index(after: comma)...])).flatMap { UIImage(data: $0) }
    }

    // AIへの問い合わせ。ページの代わりに作品のサーバーへ送り、返事を届いた行から渡す
    private func ask(_ d: [String: Any]) {
        guard let id = d["id"] as? Int, let path = d["path"] as? String, ["/api/describe", "/api/choose", "/api/review", "/api/report"].contains(path), let text = d["body"] as? String, let body = Data(base64Encoded: text) else { return }
        var request = URLRequest(url: site.appendingPathComponent(String(path.dropFirst())), timeoutInterval: 45)
        request.httpMethod = "POST"
        request.httpBody = body
        for (key, value) in d["headers"] as? [String: String] ?? [:] { request.setValue(value, forHTTPHeaderField: key) }
        request.setValue(site.absoluteString, forHTTPHeaderField: "Origin")
        calls[id] = Task {
            do {
                var request = request
                if let pass = await Pass.shared.text() { request.setValue(pass, forHTTPHeaderField: "X-App-Pass") }
                var (bytes, response) = try await URLSession.shared.bytes(for: request)
                // 通行証が切れていたら、取り直して一度だけやり直す
                if (response as? HTTPURLResponse)?.statusCode == 401 {
                    await Pass.shared.drop()
                    request.setValue(await Pass.shared.text(), forHTTPHeaderField: "X-App-Pass")
                    (bytes, response) = try await URLSession.shared.bytes(for: request)
                }
                run("app.head(\(id), \((response as? HTTPURLResponse)?.statusCode ?? 502))")
                for try await line in bytes.lines { run("app.data(\(id), '\(Data((line + "\n").utf8).base64EncodedString())')") }
                run("app.done(\(id))")
            } catch {
                if !Task.isCancelled { run("app.fail(\(id))") }
            }
            calls[id] = nil
        }
    }
}

extension Studio: WKNavigationDelegate {
    // メモリが足りずにページが落とされたとき
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { stop(.broken); reload() }

    // このページから外へは出ない
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.request.url?.scheme == Files.scheme ? .allow : .cancel)
    }
}

// WKWebView が受け手を手放さないので、弱くつなぐ
private final class Relay: NSObject, WKScriptMessageHandler {
    weak var studio: Studio?
    init(_ studio: Studio) { self.studio = studio }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let d = message.body as? [String: Any], let type = d["type"] as? String else { return }
        studio?.hear(type, d["value"] ?? NSNull())
    }
}

struct Paper: UIViewRepresentable {
    let studio: Studio
    func makeUIView(context: Context) -> WKWebView { studio.web }
    func updateUIView(_ view: WKWebView, context: Context) {}
}
