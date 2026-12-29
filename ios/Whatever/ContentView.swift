import SwiftUI

struct ContentView: View {
    let studio: Studio
    let camera: Camera
    @AppStorage("lang") private var stored = Lang.en.rawValue
    // 写真をAIに送ることへの同意。最初の1回だけ聞く
    @AppStorage("agreedAI") private var agreed = false
    @Environment(\.scenePhase) private var phase
    @State private var about = false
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
                    Finder(session: camera.session).background(.white).accessibilityHidden(true)
                } else {
                    Color.clear.contentShape(Rectangle())
                        .onTapGesture(coordinateSpace: .local) { if studio.mode == .done, !studio.photo { studio.touch($0) } }
                        .accessibilityHidden(true)
                }
                if studio.mode != .live, !studio.photo, studio.trouble == nil { caption(in: box.size) }
                #if DEBUG
                if studio.mode != .live { pip(box.size).modifier(Mount(name: "V4 zstack-func")).position(x: 80, y: 300) }
                if studio.mode != .live, let p = studio.tiny { Small(image: p, room: box.size).modifier(Mount(name: "V5 zstack-tiny")).position(x: 200, y: 300) }
                #endif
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
        .sheet(isPresented: $about) { About(words: words, lang: $stored) { withdraw() } }
        .task(id: agreed) {
            #if DEBUG
            // カメラのないシミュレータで確かめるときだけ、用意した写真を描く
            if let path = ProcessInfo.processInfo.environment["TRY_PHOTO"], let image = UIImage(contentsOfFile: path) { studio.shoot(image, lang: lang); return }
            #endif
            if agreed { await camera.start() }
        }
        .onChange(of: phase) { _, now in
            guard agreed, studio.mode == .live else { return }
            Task { if now == .active { await camera.start() } else if now == .background { await camera.stop() } }
        }
        .onChange(of: studio.mode) { _, now in UIApplication.shared.isIdleTimerDisabled = now == .work }
    }

    // 上の列、下の列、小さな写真
    private func controls(_ size: CGSize) -> some View {
        let safe = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow?.safeAreaInsets }.first ?? .zero
        return ZStack {
            VStack {
                HStack(spacing: 8) {
                    if studio.mode != .live {
                        Round(icon: .shut, label: studio.mode == .work ? words.stop : words.back) { back() }
                        if studio.mode == .done { Round(icon: .save, label: words.save) { save() }.disabled(saving) }
                    }
                    Spacer()
                    Round(icon: .info, label: words.about) { about = true }
                }
                Spacer()
                ZStack {
                    if studio.mode == .live {
                        Shutter(progress: studio.loading, enabled: camera.on, label: words.shoot) { shoot(size) }
                        Round(icon: .flip, label: words.flip) { Task { await camera.flip() } }.offset(x: 112).disabled(!camera.on)
                    } else if studio.mode == .work {
                        Ring(progress: studio.loading ?? studio.step).frame(width: 64, height: 64)
                            .overlay { if let now = studio.now { Image(uiImage: now).resizable().scaledToFit().frame(width: 40, height: 40).accessibilityHidden(true) } }
                            .background(.white, in: Circle())
                    }
                }
                .frame(height: 80)
            }
            .padding(.horizontal, 16)
            .padding(.top, safe.top + 8)
            .padding(.bottom, max(24, safe.bottom + 8))
            #if DEBUG
            .overlay(alignment: .leading) { if studio.mode != .live { Text("V1").modifier(Mount(name: "V1 overlay-text")) } }
            .overlay(alignment: .trailing) { if let p = studio.thumbs.photo { Small(image: p, room: size).modifier(Mount(name: "V2 overlay-tuple")) } }
            .overlay(alignment: .bottomTrailing) { if let p = studio.tiny { Image(uiImage: p).resizable().frame(width: 60, height: 120).modifier(Mount(name: "V3 overlay-tiny")) } }
            #endif
            .overlay(alignment: .bottomLeading) { if studio.mode != .live { pip(size).padding(.leading, 16).padding(.bottom, max(24, safe.bottom + 8)) } }
        }
    }

    @ViewBuilder private func pip(_ size: CGSize) -> some View {
        #if DEBUG
        let _ = NSLog("PIP pip mode=\(studio.mode) photo=\(String(describing: studio.thumbs.photo?.size)) art=\(String(describing: studio.thumbs.art?.size)) size=\(size)")
        #endif
        let image = studio.mode == .done && studio.photo ? studio.thumbs.art : studio.thumbs.photo
        #if DEBUG
        let _ = NSLog("PIP image=\(String(describing: image?.size))")
        #endif
        if let image {
            // 描いている間は見せるだけ、できあがったら押して切り替えられる(Web版と同じ)
            if studio.mode == .done {
                Button { studio.turn(!studio.photo) } label: { Small(image: image, room: size) }
                    .buttonStyle(Press()).accessibilityLabel(studio.photo ? words.showArt : words.showPhoto)
            } else {
                Small(image: image, room: size).accessibilityHidden(true)
            }
        }
    }

    // 絵の上の文字。待っている間は打ち込まれる名前、描いている間と触れたときは素材の題名
    @ViewBuilder private func caption(in size: CGSize) -> some View {
        if let tag = studio.tag {
            Plate(text: lang == .ja ? "\(tag.ja)のイラスト" : "Illustration of \(tag.en)", small: true)
                .frame(maxWidth: 320).position(x: min(size.width - 88, max(88, CGFloat(tag.x) * size.width)), y: min(size.height - 144, max(128, CGFloat(tag.y) * size.height)))
        } else if studio.checking {
            Plate(text: words.checking)
        } else if studio.mode == .work {
            VStack(spacing: 16) {
                Typed(names: studio.names, lang: lang)
                if let p = studio.loading { Plate(text: "\(words.prepare) \(Int(p * 100))%", small: true) }
            }
            .padding(.horizontal, 24)
        }
    }

    private var message: (String, [(String, () -> Void)])? {
        if let trouble = studio.trouble {
            let text = trouble == .busy ? words.busy : trouble == .photo ? words.photo : words.broken
            return (text, [(words.redo, { studio.again() }), (words.back, back)])
        }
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

    // 描いている途中でも止め、カメラも切って、同意の窓に戻る
    private func withdraw() { studio.leave(); agreed = false; Task { await camera.stop() } }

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
