import Foundation

// 画面の言葉。英語が基本で、日本語に切り替えられる(app/text.js と同じ内容)
enum Lang: String { case en, ja }

struct Words {
    let title, shoot, flip, back, stop, save, saved, showPhoto, showArt, about, close, prepare, checking: String
    let denied, settings, broken, busy, photo, redo, saveDenied: String
    let concept, privacy, credit, by, irasutoya, ai, models, code: String
    let consentTitle, consent, agree: String
    let fileTitle, fileArt, filePhoto: String

    static func of(_ lang: Lang) -> Words { lang == .ja ? ja : en }

    static let en = Words(
        title: "Illustration of Whatever", shoot: "Take photo", flip: "Switch camera", back: "Back to camera", stop: "Stop", save: "Save both pictures", saved: "Saved to Photos", showPhoto: "Show the photo", showArt: "Show the illustration", about: "About and language", close: "Close", prepare: "Preparing", checking: "Comparing with the photo",
        denied: "Allow the camera to use this.", settings: "Open Settings", broken: "It stopped partway.", busy: "Too many pictures right now. Please try again later.", photo: "This picture could not be opened.", redo: "Draw it again", saveDenied: "Allow access to Photos to save.",
        concept: "Every image on Irasutoya, a Japanese stock illustration site, is titled “Illustration of ___”. This work redraws whatever the camera sees using only illustrations from Irasutoya.\nThe picture is divided into regions, and each is replaced by the single nearest illustration. The machine does not understand what is in front of it; it merely picks something similar from pictures that have already been named. The title leaves that blank filled with nothing more than “whatever”. People and things alike are pointed at in this way, and viewers meet the slight mismatch that arises there through their own likeness.",
        privacy: "Pictures are not stored or used for training. Everything else happens on this device.", credit: "Credits", by: "Illustrations", irasutoya: "Irasutoya", ai: "AI", models: "Google Gemini (reads the picture and picks materials); YOLOX, MobileSAM, OpenCLIP and YuNet (on this device)", code: "Source code",
        consentTitle: "Before you take a photo", consent: "To find what is in it, a reduced copy of each photo you take, and the picture made from it, are sent to an AI (Google Gemini). They are not stored or used for training.\n\nPlease ask people before photographing them.", agree: "Agree and start",
        fileTitle: "Illustration-of-Whatever", fileArt: "illustration", filePhoto: "photo")

    static let ja = Words(
        title: "それのイラスト", shoot: "撮る", flip: "カメラを切り替え", back: "カメラに戻る", stop: "やめる", save: "イラストと写真を保存", saved: "写真に保存しました", showPhoto: "元の写真を見る", showArt: "イラストを見る", about: "概要と言語", close: "閉じる", prepare: "準備中", checking: "写真と見比べています",
        denied: "カメラの使用を許可してください。", settings: "設定を開く", broken: "途中で止まりました。", busy: "いまは混み合っています。時間をおいて、もう一度試してください。", photo: "この写真は開けませんでした。", redo: "もう一度描く", saveDenied: "保存するには、写真への追加を許可してください。",
        concept: "いらすとやの素材には、一枚ずつ「〇〇のイラスト」という名前が付けられている。本作は、カメラに映った光景を、同サイトの素材のみで描き直す作品である。\n画像はいくつもの領域に分割され、それぞれが最も近い一枚に置き換えられていく。しかし機械は、目の前のものを理解しているのではなく、既に名付けられた絵の中から似たものを選んでいるにすぎない。題名は、名前が入るはずの「〇〇」に「それ」とだけ置いたものである。人も物も等しく「それ」と指し示されるとき、そこに生じるわずかなズレを、鑑賞者は自身の姿を通して体験する。",
        privacy: "写真は保存されず、学習にも使われません。それ以外の処理は端末の中で行います。", credit: "クレジット", by: "イラスト", irasutoya: "いらすとや", ai: "AI", models: "Google Gemini(写真の読み取りと素材選び)、YOLOX、MobileSAM、OpenCLIP、YuNet(端末の中での見分け)", code: "ソースコード",
        consentTitle: "撮る前に", consent: "写っている物を見分けるために、撮った写真を縮めたものと、できあがった絵を、AI(Google Gemini)に送ります。どちらも保存されず、学習にも使われません。\n\n人を撮るときは、相手に確かめてから撮ってください。", agree: "同意して始める",
        fileTitle: "それのイラスト", fileArt: "イラスト", filePhoto: "写真")
}
