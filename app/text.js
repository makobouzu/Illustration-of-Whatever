export const TEXT = {
  en: {
    title: 'Illustration of Whatever', open: 'Open camera', pick: 'Choose a photo', shoot: 'Take photo', flip: 'Switch camera', again: 'Again', save: 'Save', stop: 'Stop',
    intro: 'Point the camera at whatever.', live: 'This will be an illustration of whatever.',
    load: (p) => `Getting ready ${p}%`, look: 'Looking at whatever', match: (a, b) => `${a} / ${b}`,
    denied: 'The camera is not available. Allow access in your browser settings, or choose a photo.',
    fail: 'It stopped partway. Check your connection and try again.', privacy: 'Your picture stays on this device.', lang: '日本語',
  },
  ja: {
    title: 'それのイラスト', open: 'カメラをひらく', pick: '写真を選ぶ', shoot: '撮る', flip: 'カメラを切り替える', again: 'もう一度', save: '保存', stop: 'やめる',
    intro: 'それにカメラを向けてください。', live: 'それがイラストになります。',
    load: (p) => `準備しています ${p}%`, look: 'それを見ています', match: (a, b) => `${a} / ${b}`,
    denied: 'カメラを使えません。ブラウザの設定で許可するか、写真を選んでください。',
    fail: '途中で止まりました。通信を確認して、もう一度お試しください。', privacy: '写真は端末の外に送られません。', lang: 'English',
  },
};
export function nameOf(it, lang) {
  if (!it) return TEXT[lang].title;
  if (lang === 'ja') return it.ja ?? it.en ?? TEXT.ja.title;
  return it.en ? `Illustration of ${it.en}` : it.ja ?? TEXT.en.title;
}
