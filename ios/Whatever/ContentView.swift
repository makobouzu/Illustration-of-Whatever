import SwiftUI

struct ContentView: View {
    let studio: Studio
    let camera: Camera
    @AppStorage("lang") private var stored = Lang.en.rawValue
    // 写真をAIに送ることへの同意。最初の1回だけ聞く
    @AppStorage("agreedAI") private var agreed = false
    @Environment(\.scenePhase) private var phase
    @State private var about = false
    @State private var reporting = false
    @State private var note: String?
    @State private var saving = false

    private var lang: Lang { Lang(rawValue: stored) ?? .en }
    private var words: Words { .of(lang) }

    var body: some View {
        GeometryReader { box in
            ZStack {
                Color.white
                // ページを隠すと絵を描く仕事が遅くなるので、いつも一番下に置いておく
                Paper(studio: studio).accessibilityHidden(true)
                if studio.mode == .live {
                    Finder(camera: camera).background(.white).accessibilityHidden(true)
                } else {
                    Color.clear.contentShape(Rectangle())
                        .onTapGesture(coordinateSpace: .local) { if studio.mode == .done, !studio.photo { studio.touch($0) } }
                        .accessibilityHidden(true)
                }
                if studio.mode != .live, !studio.photo, studio.trouble == nil { caption(in: box.size) }
                if studio.mode != .live { pip(box.size) }
            }
            .frame(width: box.size.width, height: box.size.height)
            .overlay { controls(box.size) }
        }
        .ignoresSafeArea()
        .disabled(!agreed).accessibilityHidden(!agreed)
        .overlay { if let message { MessageCard(text: message.0, buttons: message.1) } }
        .overlay { if !agreed { Consent(words: words, lang: $stored) { agreed = true } } }
        .overlay(alignment: .top) { if let note { Plate(text: note).padding(.top, 72).transition(.opacity) } }
        .foregroundStyle(Color.ink)
        .preferredColorScheme(.light)
        .sheet(isPresented: $reporting) { Report(words: words, studio: studio, lang: lang) }
        .sheet(isPresented: $about) { About(words: words, lang: $stored) }
        .task(id: agreed) {
            #if DEBUG
            // カメラのないシミュレータで確かめるときだけ、用意した写真を描く
            if ProcessInfo.processInfo.environment["TRY_SIDE"] != nil, let scene = UIApplication.shared.connectedScenes.first as? UIWindowScene {
                scene.requestGeometryUpdate(.iOS(interfaceOrientations: .landscapeRight)); try? await Task.sleep(for: .seconds(2))
            }
            if let path = ProcessInfo.processInfo.environment["TRY_PHOTO"], let image = UIImage(contentsOfFile: path) { studio.shoot(image, lang: lang); return }
            #endif
            if agreed {
                // 初回は数秒かかるので、撮る前に通行証を取っておく
                Task { await Pass.shared.text(wait: .seconds(30)) }
                await camera.start()
            }
        }
        .onChange(of: phase) { _, now in
            if now == .active { studio.unlock() }
            guard agreed, studio.mode == .live else { return }
            Task { if now == .active { await camera.start() } else if now == .background { await camera.stop() } }
        }
        .onChange(of: studio.mode) { _, now in UIApplication.shared.isIdleTimerDisabled = now == .work }
    }

    private var safe: UIEdgeInsets { UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow?.safeAreaInsets }.first ?? .zero }

    // 上の列と下の列
    private func controls(_ size: CGSize) -> some View {
        ZStack {
            VStack {
                HStack(spacing: 8) {
                    if studio.mode != .live {
                        Round(icon: .shut, label: studio.mode == .work ? words.stop : words.back) { back() }
                        if studio.mode == .done { Round(icon: .save, label: words.save) { save() }.disabled(saving) }
                    }
                    Spacer()
                    if studio.mode == .done { Round(icon: .flag, label: words.report) { reporting = true } }
                    Round(icon: .info, label: words.about) { about = true }
                }
                Spacer()
                ZStack {
                    if studio.mode == .live {
                        Shutter(progress: studio.loading, enabled: camera.on && !studio.locked, label: words.shoot) { shoot(size) }
                        Round(icon: .flip, label: words.flip) { Task { await camera.flip() } }.offset(x: 112).disabled(!camera.on)
                    } else if studio.mode == .work {
                        Ring(progress: studio.loading ?? studio.step, wait: studio.looking).frame(width: 64, height: 64)
                            .overlay { if let now = studio.now { Image(uiImage: now).resizable().scaledToFit().frame(width: 40, height: 40).accessibilityHidden(true) } }
                            .background(.white, in: Circle())
                    }
                }
                .frame(height: 80)
            }
            .padding(.leading, max(16, safe.left + 8)).padding(.trailing, max(16, safe.right + 8))
            .padding(.top, max(16, safe.top + 8))
            .padding(.bottom, max(24, safe.bottom + 8))
        }
    }

    // 左下の小さな写真。端に寄せて余白を付ける書き方だと iOS 26 で出ないので、置く場所を数で決める
    @ViewBuilder private func pip(_ size: CGSize) -> some View {
        if let image = studio.mode == .done && studio.photo ? studio.thumbs.art : studio.thumbs.photo {
            let small = Small.fit(image, size), at = CGPoint(x: max(16, safe.left + 8) + small.width / 2 + 3, y: size.height - max(24, safe.bottom + 8) - small.height / 2 - 3)
            // 描いている間は見せるだけ、できあがったら押して切り替えられる(Web版と同じ)
            if studio.mode == .done {
                Button { studio.turn(!studio.photo) } label: { Small(image: image, size: small) }
                    .buttonStyle(Press()).accessibilityLabel(studio.photo ? words.showArt : words.showPhoto).position(at)
            } else {
                Small(image: image, size: small).accessibilityHidden(true).position(at)
            }
        }
    }

    // 絵の上の文字。待っている間は打ち込まれる名前、描いている間と触れたときは素材の題名
    @ViewBuilder private func caption(in size: CGSize) -> some View {
        if let tag = studio.tag {
            let art = studio.frame(in: size)
            Plate(text: lang == .ja ? "\(tag.ja)のイラスト" : "Illustration of \(tag.en)", small: true)
                .frame(maxWidth: 320).position(x: min(size.width - 88, max(88, art.minX + CGFloat(tag.x) * art.width)), y: min(size.height - 144, max(128, art.minY + CGFloat(tag.y) * art.height)))
        } else if studio.checking {
            Plate(text: words.checking)
        } else if studio.mode == .work {
            // 小さい札は重ねて置き、消えたときに大きい文字が動かないようにする
            Typed(names: studio.names, lang: lang).overlay(alignment: .bottom) {
                Group {
                    if let p = studio.loading { Plate(text: "\(words.prepare) \(Int(p * 100))%", small: true) } else if studio.looking { Plate(text: words.looking, small: true) }
                }
                .fixedSize().offset(y: 44)
            }
            .padding(.horizontal, 24)
        }
    }

    private var message: (String, [(String, () -> Void)])? {
        if let trouble = studio.trouble {
            let text = trouble == .busy ? words.busy : trouble == .photo ? words.photo : trouble == .unfit ? words.unfit : words.broken
            if trouble == .unfit { return (text, [(words.back, back)]) }
            return (text, [(words.redo, { studio.again() }), (words.back, back)])
        }
        if agreed, studio.mode == .live, studio.locked { return (words.locked, []) }
        if agreed, studio.mode == .live, camera.denied {
            return (words.denied, [(words.settings, { if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) } })])
        }
        return nil
    }

    private func shoot(_ size: CGSize) {
        Task {
            guard let image = await camera.shoot(aspect: size.width / size.height) else { return }
            studio.shoot(image, lang: lang)
            await camera.stop()
        }
    }

    private func back() { studio.leave(); Task { await camera.start() } }

    private func save() {
        saving = true
        Task {
            var ok = false
            if let p = await studio.pictures() { ok = await Saver.save(art: p.art, photo: p.photo, words: words) }
            saving = false
            withAnimation { note = ok ? words.saved : words.saveDenied }
            try? await Task.sleep(for: .seconds(2))
            withAnimation { note = nil }
        }
    }
}
