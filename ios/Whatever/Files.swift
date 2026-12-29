import UIKit
import UniformTypeIdentifiers
import WebKit

let site = URL(string: "https://illustration-of-whatever.vercel.app")!

// 絵を描くページに、ファイルを渡す。頭脳とモデルはアプリの中から、素材は置き場所から取って端末に残す
@MainActor
final class Files: NSObject, WKURLSchemeHandler {
    static let scheme = "whatever"
    var photo = Data()
    private var live = Set<ObjectIdentifier>()
    private var remote: URL?
    private let cache = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("materials", isDirectory: true)

    override init() {
        super.init()
        try? FileManager.default.createDirectory(at: cache, withIntermediateDirectories: true)
        remote = UserDefaults.standard.string(forKey: "materials").flatMap { URL(string: $0) }
    }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        let id = ObjectIdentifier(task), range = task.request.value(forHTTPHeaderField: "Range"), path = url.path
        live.insert(id)
        if path == "/photo" { return answer(task, id, url, photo, 200, "image/jpeg") }
        Task { @MainActor in
            do {
                if path.hasPrefix("/irasutoya/") {
                    let data = try await self.material(String(path.dropFirst("/irasutoya/".count)), url.query, range)
                    self.answer(task, id, url, data, range == nil ? 200 : 206, Self.mime(path))
                } else {
                    let data = try await Self.bundled(path)
                    self.answer(task, id, url, data, 200, Self.mime(path))
                }
            } catch {
                self.answer(task, id, url, Data(), 404, "text/plain")
            }
        }
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) { live.remove(ObjectIdentifier(task)) }

    // やめた後の仕事に返事をすると落ちるので、まだ待っている物にだけ返す
    private func answer(_ task: WKURLSchemeTask, _ id: ObjectIdentifier, _ url: URL, _ data: Data, _ status: Int, _ type: String) {
        guard live.remove(id) != nil else { return }
        let head = ["Content-Type": type, "Content-Length": String(data.count), "Cache-Control": "no-store"]
        guard let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: head) else { return }
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    private static func mime(_ path: String) -> String {
        switch (path as NSString).pathExtension {
        case "", "html": return "text/html"
        case "js", "mjs": return "text/javascript"
        case "json": return "application/json"
        case "wasm": return "application/wasm"
        case "txt": return "text/plain; charset=utf-8"
        default: return "application/octet-stream"
        }
    }

    // 読み込みは画面を止めないよう、裏で行う
    private nonisolated static func bundled(_ path: String) async throws -> Data {
        let name = path == "/" || path.isEmpty ? "Web/index.html" : path.hasPrefix("/web/") ? "Web/" + String(path.dropFirst(5)) : String(path.dropFirst())
        guard !name.contains(".."), let root = Bundle.main.resourceURL else { throw URLError(.fileDoesNotExist) }
        return try await Task.detached { try Data(contentsOf: root.appendingPathComponent(name), options: .mappedIfSafe) }.value
    }

    private func material(_ name: String, _ query: String?, _ range: String?) async throws -> Data {
        // meta.json は新しい素材集に替わったかを知るためのものなので、毎回取り直す。つながらないときだけ、前の物を使う
        let key = [name, query, range].compactMap { $0 }.joined(separator: "_").replacingOccurrences(of: "[^A-Za-z0-9._-]", with: "-", options: .regularExpression)
        let file = cache.appendingPathComponent(key), fresh = name == "meta.json"
        if !fresh, let data = try? Data(contentsOf: file) { return data }
        do {
            guard var parts = URLComponents(url: try await place().appendingPathComponent(name), resolvingAgainstBaseURL: false) else { throw URLError(.badURL) }
            parts.percentEncodedQuery = query
            guard let url = parts.url else { throw URLError(.badURL) }
            var request = URLRequest(url: url, timeoutInterval: range == nil ? 60 : 8)
            if let range { request.setValue(range, forHTTPHeaderField: "Range") }
            let (data, response) = try await URLSession.shared.data(for: request)
            guard (response as? HTTPURLResponse)?.statusCode == (range == nil ? 200 : 206) else { throw URLError(.badServerResponse) }
            try? data.write(to: file, options: .atomic)
            return data
        } catch {
            if fresh { remote = nil; if let data = try? Data(contentsOf: file) { return data } }
            throw error
        }
    }

    // 素材の置き場所は、作品のサーバーに一度だけ聞いて覚えておく
    private func place() async throws -> URL {
        if let remote { return remote }
        struct Place: Decodable { let url: URL }
        let (data, _) = try await URLSession.shared.data(from: site.appendingPathComponent("api/materials"))
        let url = try JSONDecoder().decode(Place.self, from: data).url
        guard url.scheme == "https" else { throw URLError(.badURL) }
        remote = url
        UserDefaults.standard.set(url.absoluteString, forKey: "materials")
        return url
    }
}
