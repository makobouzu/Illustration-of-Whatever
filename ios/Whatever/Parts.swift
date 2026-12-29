import SwiftUI

struct Round: View {
    let icon, label: String
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            Image(systemName: icon).font(.system(size: 18, weight: .semibold)).frame(width: 48, height: 48).background(.white, in: Circle()).contentShape(Circle())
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
    var body: some View {
        ZStack {
            Circle().stroke(Color.line, lineWidth: 4)
            if let progress { Circle().trim(from: 0, to: min(1, max(0, progress))).stroke(Color.ink, style: StrokeStyle(lineWidth: 4, lineCap: .round)).rotationEffect(.degrees(-90)).animation(.linear(duration: 0.2), value: progress) }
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
                    Round(icon: "xmark", label: words.close) { dismiss() }
                }
                Languages(lang: $lang)
                Text(words.concept).lineSpacing(6)
                Text(words.privacy).lineSpacing(6)
                Text(words.credit).bold()
                link("makobouzu (Makoto Amano)", "https://www.mako-bouzu.com")
                HStack(spacing: 4) { Text("\(words.by):"); link(words.irasutoya, "https://www.irasutoya.com") }
                Text("\(words.ai): \(words.models)").lineSpacing(4)
                link(words.code, "https://github.com/makobouzu/Illustration-of-Whatever")
            }
            .font(.system(size: 14)).padding(24)
        }
        .foregroundStyle(Color.ink).background(.white).presentationDetents([.large]).preferredColorScheme(.light)
    }
    private func link(_ title: String, _ url: String) -> some View { Link(destination: URL(string: url)!) { Text(title).underline().frame(minHeight: 32) } }
}
