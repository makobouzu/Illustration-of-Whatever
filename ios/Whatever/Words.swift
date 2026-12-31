import Foundation

// 画面の言葉。英語が基本で、日本語に切り替えられる(app/text.js と同じ内容)
enum Lang: String { case en, ja }

struct Words {
    let title, shoot, flip, back, stop, save, saved, showPhoto, showArt, about, close, looking, prepare, checking: String
    let denied, settings, broken, busy, photo, redo, saveDenied: String
    let concept, privacy, credit, by, irasutoya, ai, models, code: String
    let consent, consentCheck, start, policy: String
    let fileTitle, fileArt, filePhoto: String
    let unfit, locked, report, reportWhy, sexual, violence, hateful, other, reportNote, send, sent, unsent, contact: String

    static func of(_ lang: Lang) -> Words { lang == .ja ? ja : en }

    static let en = Words(
        title: "Illustration of Whatever", shoot: "Take photo", flip: "Switch camera", back: "Back to camera", stop: "Stop", save: "Save both pictures", saved: "Saved to Photos", showPhoto: "Show the photo", showArt: "Show the illustration", about: "About and language", close: "Close", looking: "Looking at the photo…", prepare: "Preparing", checking: "Comparing with the photo",
        denied: "Allow the camera to use this.", settings: "Open Settings", broken: "It stopped partway.", busy: "Too many pictures right now. Please try again later.", photo: "This picture could not be opened.", redo: "Draw it again", saveDenied: "Allow access to Photos to save.",
        concept: "Irasutoya is a collection of stock illustrations used all over Japan, from city newsletters to notices in shop windows. Illustration of Whatever is a work that replaces whatever the camera sees with Irasutoya illustrations.\nThe AI here is given one role: to pick, from illustrations that already have names, one that resembles each thing the camera saw. Even when no name fits, the AI keeps choosing whatever is nearest.\nAI that recognizes images labels the people and things around us in the same way. The funny mix-ups in this work trace the outline of what labels leave out, and show how far apart human and AI perception are.",
        privacy: "Your photo and the finished picture are analyzed by an AI. Neither is stored on the server or used for training.", credit: "Credits", by: "Illustrations", irasutoya: "Irasutoya", ai: "AI", models: "Google Gemini (reads the picture and picks materials); YOLOX, MobileSAM, OpenCLIP and YuNet (on this device)", code: "Source code",
        consent: "To find what is in it, a reduced copy of each photo you take, and the picture made from it, are sent to an AI (Google Gemini). They are not stored or used for training.", consentCheck: "I agree to send them to the AI", start: "Start", policy: "Privacy policy",
        fileTitle: "Illustration-of-Whatever", fileArt: "illustration", filePhoto: "photo",
        unfit: "This photo can’t be drawn. It may contain nudity, violence or other content this work does not handle.", locked: "Several photos could not be drawn, so the camera is paused for 24 hours.", report: "Report this picture", reportWhy: "What is wrong with it?", sexual: "Sexual", violence: "Violent", hateful: "Hateful or insulting", other: "Something else", reportNote: "The reason and the names of the illustrations used are sent to the artist. Your photo is not sent.", send: "Send report", sent: "Report received. The artist will review it.", unsent: "The report could not be sent. Please try again, or contact the artist.", contact: "Contact")

    static let ja = Words(
        title: "いらすとカメラ", shoot: "撮る", flip: "カメラを切り替え", back: "カメラに戻る", stop: "やめる", save: "イラストと写真を保存", saved: "写真に保存しました", showPhoto: "元の写真を見る", showArt: "イラストを見る", about: "概要と言語", close: "閉じる", looking: "写真を見ています…", prepare: "準備中", checking: "写真と見比べています",
        denied: "カメラの使用を許可してください。", settings: "設定を開く", broken: "途中で止まりました。", busy: "いまは混み合っています。時間をおいて、もう一度試してください。", photo: "この写真は開けませんでした。", redo: "もう一度描く", saveDenied: "保存するには、写真への追加を許可してください。",
        concept: "「いらすとや」は、役所の広報から店先の貼り紙まで、日本中で使われているイラスト素材である。「いらすとカメラ」は、写ったものを、いらすとやの素材に置き換える作品である。\nここでAIに与えた役割は、名前の付いた素材の中から、写ったものに似た一枚を選ぶことである。当てはまる名前がなくとも、AIは最も近い何かを選び続ける。\n画像を見分けるAIは、私たちの身の回りでも、同じように人や物へラベルを貼っている。本作が見せる可笑しな取り違えは、ラベルからこぼれ落ちたものの輪郭であり、人とAIの認知の隔たりを表している。",
        privacy: "撮った写真と作成した絵をAIで分析します。どちらもサーバには保存せず、学習にも使われません。", credit: "クレジット", by: "イラスト", irasutoya: "いらすとや", ai: "AI", models: "Google Gemini(写真の読み取りと素材選び)、YOLOX、MobileSAM、OpenCLIP、YuNet(端末の中での見分け)", code: "ソースコード",
        consent: "写っている物を見分けるために、撮った写真を縮めたものと、できあがった絵を、AI(Google Gemini)に送ります。どちらも保存されず、学習にも使われません。", consentCheck: "AIに送ることに同意します", start: "始める", policy: "プライバシーポリシー",
        fileTitle: "いらすとカメラ", fileArt: "イラスト", filePhoto: "写真",
        unfit: "この写真は描けません。裸や暴力など、この作品で扱わない内容が含まれている可能性があります。", locked: "描けない写真が続いたため、カメラを24時間止めています。", report: "この絵を報告する", reportWhy: "どんな問題がありますか？", sexual: "性的", violence: "暴力的", hateful: "差別的・侮辱的", other: "その他", reportNote: "選んだ理由と、使われた素材の名前を作者に送ります。写真は送りません。", send: "報告を送る", sent: "報告を受け取りました。作者が確認します。", unsent: "報告を送れませんでした。もう一度試すか、作者に連絡してください。", contact: "問い合わせ")
}
