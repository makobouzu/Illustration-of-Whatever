import SwiftUI

// ボタンの絵。Web版(app/Whatever.js)と同じ線を、24×24の枠に描く
enum Mark { case shut, save, info, flip, flag }

struct Sign: Shape {
    let mark: Mark
    func path(in rect: CGRect) -> Path {
        var p = Path()
        func line(_ points: [(CGFloat, CGFloat)]) { p.addLines(points.map { CGPoint(x: $0.0, y: $0.1) }) }
        func turn(_ from: Double, _ to: Double) {
            let c = CGPoint(x: 12, y: 12), r: CGFloat = 7.4, a = Angle.degrees(from)
            p.move(to: CGPoint(x: c.x + r * CGFloat(cos(a.radians)), y: c.y + r * CGFloat(sin(a.radians))))
            p.addArc(center: c, radius: r, startAngle: a, endAngle: .degrees(to), clockwise: false)
        }
        switch mark {
        case .shut: line([(7, 7), (17, 17)]); line([(17, 7), (7, 17)])
        case .save: line([(12, 4), (12, 15)]); line([(7.5, 10.5), (12, 15), (16.5, 10.5)]); line([(5, 19.5), (19, 19.5)])
        case .flag: line([(7, 20), (7, 4.5)]); line([(7, 5), (18, 5), (15, 9), (18, 13), (7, 13)])
        case .info: line([(12, 10.5), (12, 17.5)]); line([(12, 6.5), (12, 6.51)])
        case .flip: turn(196, 328); turn(16, 148); line([(19.2, 3.8), (19.2, 8.4), (14.6, 8.4)]); line([(4.8, 20.2), (4.8, 15.6), (9.4, 15.6)])
        }
        return p.applying(CGAffineTransform(scaleX: rect.width / 24, y: rect.height / 24))
    }
}

// 左下の小さな写真。大きさは、画面の幅の24%か高さの32%に収まる方。白い枠はその外側に付ける
struct Small: View {
    let image: UIImage
    let size: CGSize
    static func fit(_ image: UIImage, _ room: CGSize) -> CGSize {
        let ratio = max(0.1, image.size.width / max(1, image.size.height)), width = max(24, min(room.width * 0.24, room.height * 0.32 * ratio))
        return CGSize(width: width, height: width / ratio)
    }
    var body: some View {
        Image(uiImage: image).resizable().frame(width: size.width, height: size.height)
            .clipShape(RoundedRectangle(cornerRadius: 5)).padding(3).background(Color.white, in: RoundedRectangle(cornerRadius: 8))
    }
}

struct Round: View {
    let icon: Mark
    let label: String
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            Sign(mark: icon).stroke(Color.ink, style: StrokeStyle(lineWidth: 2.2, lineCap: .round, lineJoin: .round)).frame(width: 24, height: 24).frame(width: 48, height: 48).background(.white, in: Circle()).contentShape(Circle())
        }
        .buttonStyle(Press()).accessibilityLabel(label)
    }
}

struct Press: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.scaleEffect(configuration.isPressed ? 0.92 : 1).animation(.easeOut(duration: 0.1), value: configuration.isPressed)
    }
}

struct Ring: View {
    let progress: Double?
    var wait = false
    @Environment(\.accessibilityReduceMotion) private var still
    var body: some View {
        ZStack {
            Circle().stroke(Color.line, lineWidth: 4)
            if wait {
                // どれだけかかるか分からない間は、短い線を回す
                TimelineView(.animation(paused: still)) { time in
                    let turn = still ? 0 : time.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 1.2) / 1.2
                    Circle().trim(from: 0, to: 0.25).stroke(Color.ink, style: StrokeStyle(lineWidth: 4, lineCap: .round)).rotationEffect(.degrees(turn * 360 - 90))
                }
            } else if let progress { Circle().trim(from: 0, to: min(1, max(0, progress))).stroke(Color.ink, style: StrokeStyle(lineWidth: 4, lineCap: .round)).rotationEffect(.degrees(-90)).animation(.linear(duration: 0.2), value: progress) }
        }
        .padding(2)
        .accessibilityElement().accessibilityValue(Text(progress ?? 0, format: .percent.precision(.fractionLength(0))))
    }
}

struct Shutter: View {
    let progress: Double?
    let enabled: Bool
    let label: String
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            ZStack {
                Circle().fill(.white)
                Ring(progress: progress)
                Circle().stroke(Color.ink.opacity(enabled ? 1 : 0.3), lineWidth: 2).frame(width: 60, height: 60)
            }
            .frame(width: 80, height: 80).contentShape(Circle())
        }
        .buttonStyle(Press()).disabled(!enabled).accessibilityLabel(label)
    }
}

// 白い札に載せた文字
struct Plate: View {
    let text: String
    var small = false
    var styled: AttributedString?
    var body: some View {
        Text(styled ?? AttributedString(text)).font(.system(size: small ? 15 : 24, weight: .bold)).multilineTextAlignment(.center)
            .padding(.horizontal, 12).padding(.vertical, 4).background(.white, in: RoundedRectangle(cornerRadius: 8))
    }
}

// 「それ」のところに、見つけた物の名前を1文字ずつ入れては消す
struct Typed: View {
    let names: [Found]
    let lang: Lang
    @State private var text = ""
    @State private var latest: [Found] = []
    @State private var caret = true
    @Environment(\.accessibilityReduceMotion) private var still

    var body: some View {
        Plate(text: "", styled: line)
            .accessibilityHidden(true)
            .onChange(of: names, initial: true) { _, now in latest = now }
            .task { while !Task.isCancelled { try? await Task.sleep(for: .milliseconds(500)); caret.toggle() } }
            .task(id: lang) { await spell() }
    }

    // 棒は文字より低く見えるので少し上げる。消えている間も幅は残し、文字を動かさない
    private var line: AttributedString {
        var bar = AttributedString("|")
        bar.swiftUI.baselineOffset = 2
        if !caret { bar.swiftUI.foregroundColor = Color.clear }
        return AttributedString((lang == .en ? "Illustration of " : "") + text) + bar + AttributedString(lang == .ja ? "のイラスト" : "")
    }

    private func spell() async {
        text = lang == .ja ? "それ" : "whatever"
        var at = 0
        func wait(_ ms: Int) async -> Bool { (try? await Task.sleep(for: .milliseconds(ms))) != nil }
        while !Task.isCancelled {
            guard !latest.isEmpty else { guard await wait(120) else { return }; continue }
            let item = latest[at % latest.count], next = lang == .ja ? item.ja : item.en
            at += 1
            if still { text = next; guard await wait(900) else { return }; continue }
            while !text.isEmpty { text.removeLast(); guard await wait(16) else { return } }
            for c in next { text.append(c); guard await wait(lang == .ja ? 62 : 34) else { return } }
            guard await wait(420) else { return }
        }
    }
}

struct Wide: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.system(size: 16, weight: .bold)).frame(maxWidth: .infinity, minHeight: 48)
            .overlay(Capsule().strokeBorder(Color.ink, lineWidth: 2)).contentShape(Capsule()).opacity(configuration.isPressed ? 0.6 : 1)
    }
}

struct MessageCard: View {
    let text: String
    let buttons: [(String, () -> Void)]
    var body: some View {
        VStack(spacing: 16) {
            Text(text).font(.system(size: 16)).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
            ForEach(buttons.indices, id: \.self) { i in Button(buttons[i].0, action: buttons[i].1).buttonStyle(Wide()) }
        }
        .padding(24).frame(maxWidth: 320).background(.white, in: RoundedRectangle(cornerRadius: 16)).padding(24)
    }
}

struct Languages: View {
    @Binding var lang: String
    var body: some View {
        HStack(spacing: 8) {
            ForEach(["en", "ja"], id: \.self) { id in
                Button { lang = id } label: {
                    Text(id == "ja" ? "日本語" : "English").font(.system(size: 14, weight: lang == id ? .bold : .regular)).frame(maxWidth: .infinity, minHeight: 48)
                        .overlay(Capsule().strokeBorder(lang == id ? Color.ink : Color.line, lineWidth: 2)).contentShape(Capsule())
                }
                .buttonStyle(.plain).accessibilityAddTraits(lang == id ? .isSelected : [])
            }
        }
    }
}

// カメラを始める前に重ねる窓。写真をAIに送ることにチェックを入れると始められる
struct Consent: View {
    let words: Words
    @Binding var lang: String
    let agree: () -> Void
    @State private var checked = false
    var body: some View {
        ZStack {
            Color.black.opacity(0.4).ignoresSafeArea()
            ViewThatFits(in: .vertical) { card; ScrollView { card } }
        }
        .accessibilityAddTraits(.isModal)
    }
    private var card: some View {
        VStack(alignment: .leading, spacing: 16) {
            Languages(lang: $lang)
            Text(words.consent).font(.system(size: 16)).lineSpacing(6).fixedSize(horizontal: false, vertical: true)
            Link(destination: URL(string: "https://illustration-of-whatever.vercel.app/privacy.html#\(lang)")!) { Text(words.policy).font(.system(size: 14)).underline().frame(minHeight: 32) }
            Button { checked.toggle() } label: {
                HStack(spacing: 8) {
                    Image(systemName: checked ? "checkmark.square.fill" : "square").font(.system(size: 24))
                    Text(words.consentCheck).font(.system(size: 16, weight: .bold)).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading).contentShape(Rectangle())
            }
            .buttonStyle(.plain).accessibilityAddTraits(checked ? [.isToggle, .isSelected] : .isToggle)
            Button(words.start, action: agree).buttonStyle(Wide()).disabled(!checked).opacity(checked ? 1 : 0.3)
        }
        .padding(24).frame(maxWidth: 360).background(.white, in: RoundedRectangle(cornerRadius: 16)).padding(24)
    }
}

// できた絵を報告する窓
struct Report: View {
    let words: Words
    let studio: Studio
    let lang: Lang
    @State private var why: String?
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                HStack {
                    Text(words.report).font(.system(size: 20, weight: .bold))
                    Spacer()
                    Round(icon: .shut, label: words.close) { dismiss() }
                }
                if studio.report == .sent {
                    Text(words.sent)
                    Button(words.close) { dismiss() }.buttonStyle(Wide())
                } else {
                    Text(words.reportWhy)
                    ForEach([("sexual", words.sexual), ("violence", words.violence), ("hateful", words.hateful), ("other", words.other)], id: \.0) { id, text in
                        Button { why = id } label: {
                            HStack(spacing: 8) { Image(systemName: why == id ? "largecircle.fill.circle" : "circle").font(.system(size: 24)); Text(text); Spacer() }
                                .frame(minHeight: 48).contentShape(Rectangle())
                        }
                        .buttonStyle(.plain).accessibilityAddTraits(why == id ? .isSelected : [])
                    }
                    Text(words.reportNote).font(.system(size: 14)).lineSpacing(4)
                    if studio.report == .unsent {
                        Text(words.unsent)
                        Link(destination: URL(string: "https://illustration-of-whatever.vercel.app/privacy.html#contact-\(lang.rawValue)")!) { Text(words.contact).underline().frame(minHeight: 32) }
                    }
                    Button(words.send) { if let why { studio.send(why) } }.buttonStyle(Wide())
                        .disabled(why == nil || studio.report == .sending).opacity(why == nil || studio.report == .sending ? 0.3 : 1)
                }
            }
            .font(.system(size: 16)).padding(24)
        }
        .foregroundStyle(Color.ink).background(.white).presentationDetents([.large]).preferredColorScheme(.light)
        .onAppear { studio.report = .ready }
    }
}

struct About: View {
    let words: Words
    @Binding var lang: String
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                HStack {
                    Text(words.title).font(.system(size: 20, weight: .bold))
                    Spacer()
                    Round(icon: .shut, label: words.close) { dismiss() }
                }
                Languages(lang: $lang)
                Text(words.concept).lineSpacing(6)
                Text(words.privacy).lineSpacing(6)
                link(words.policy, "https://illustration-of-whatever.vercel.app/privacy.html#\(lang)")
                Text(words.credit).bold()
                link("makobouzu (Makoto Amano)", "https://www.mako-bouzu.com")
                HStack(spacing: 4) { Text("\(words.by):"); link(words.irasutoya, "https://www.irasutoya.com") }
                Text("\(words.ai): \(words.models)").lineSpacing(4)
                link(words.contact, "https://illustration-of-whatever.vercel.app/privacy.html#contact-\(lang)")
                link(words.code, "https://github.com/makobouzu/Illustration-of-Whatever")
            }
            .font(.system(size: 14)).padding(24)
        }
        .foregroundStyle(Color.ink).background(.white).presentationDetents([.large]).preferredColorScheme(.light)
    }
    private func link(_ title: String, _ url: String) -> some View { Link(destination: URL(string: url)!) { Text(title).underline().frame(minHeight: 32) } }
}
