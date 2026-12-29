import CryptoKit
import DeviceCheck
import Foundation

// 本物のアプリからの呼び出しだと示す通行証を、作品のサーバーからもらう(Apple の App Attest)
// もらえないとき(シミュレータ、通信の不調など)は nil を返し、通行証なしのまま、Web版と同じ制限で使う
actor Pass {
    static let shared = Pass()

    private struct Reply: Decodable { let challenge, card, pass: String? }
    private struct Refused: Error { let status: Int }
    private let store = UserDefaults.standard
    private var held: (text: String, until: Date)?
    private var asking: Task<Void, Never>?
    private var rest = Date.distantPast

    // 通行証。長くは待たず、間に合わなければ nil を返す。取りに行くのは続ける
    func text(wait: Duration = .seconds(4)) async -> String? {
        if let held, held.until > .now { return held.text }
        guard DCAppAttestService.shared.isSupported, rest < .now else { return nil }
        if asking == nil { asking = Task { await fetch() } }
        let end = ContinuousClock.now + wait
        while asking != nil, ContinuousClock.now < end, !Task.isCancelled { try? await Task.sleep(for: .milliseconds(100)) }
        return held.flatMap { $0.until > .now ? $0.text : nil }
    }

    // サーバーに断られた通行証を捨てる
    func drop() { held = nil }

    private func fetch() async {
        defer { asking = nil }
        do {
            held = (try await renew(), .now + 50 * 60)
        } catch {
            // 続けて失敗しても、サーバーと Apple に何度も聞きに行かない
            rest = .now + 5 * 60
        }
    }

    private func renew() async throws -> String {
        if let key = store.string(forKey: "attestKey"), let card = store.string(forKey: "attestCard") {
            do {
                let challenge = try await self.challenge()
                let sign = try await DCAppAttestService.shared.generateAssertion(key, clientDataHash: hash(challenge))
                return try await send(["card": card, "assertion": sign.base64EncodedString(), "challenge": challenge]).pass.unwrap()
            } catch let error where error is DCError || (error as? Refused)?.status == 403 {
                // 入れ直した後などで鍵が使えなくなったときは、作り直す
                if (error as? DCError)?.code == .serverUnavailable { throw error }
                store.removeObject(forKey: "attestKey")
                store.removeObject(forKey: "attestCard")
            }
        }
        let key = try await DCAppAttestService.shared.generateKey(), challenge = try await self.challenge()
        let proof = try await DCAppAttestService.shared.attestKey(key, clientDataHash: hash(challenge))
        let reply = try await send(["keyId": key, "attestation": proof.base64EncodedString(), "challenge": challenge])
        store.set(key, forKey: "attestKey")
        store.set(try reply.card.unwrap(), forKey: "attestCard")
        return try reply.pass.unwrap()
    }

    private func hash(_ text: String) -> Data { Data(SHA256.hash(data: Data(text.utf8))) }

    private func challenge() async throws -> String { try await send(nil).challenge.unwrap() }

    private func send(_ body: [String: String]?) async throws -> Reply {
        var request = URLRequest(url: site.appendingPathComponent("api/attest"), timeoutInterval: 15)
        request.cachePolicy = .reloadIgnoringLocalCacheData
        if let body {
            request.httpMethod = "POST"
            request.httpBody = try JSONEncoder().encode(body)
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        let (data, response) = try await URLSession.shared.data(for: request), status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200 else { throw Refused(status: status) }
        return try JSONDecoder().decode(Reply.self, from: data)
    }
}

private extension Optional {
    func unwrap() throws -> Wrapped { if let self { return self }; throw URLError(.badServerResponse) }
}
