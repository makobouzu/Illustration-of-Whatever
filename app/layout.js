import './globals.css';
export const metadata = {
  title: 'Illustration of Whatever — makobouzu',
  description: 'A camera that redraws whatever is in front of it with the nearest stock illustrations. / 目の前のものを、いちばん近いイラストで描き直すカメラ。',
};
export const viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#ffffff', maximumScale: 1 };
export default function Layout({ children }) { return <html lang="en"><body>{children}</body></html>; }
