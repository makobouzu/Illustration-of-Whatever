import './globals.css';
const SITE = process.env.NEXT_PUBLIC_SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'http://localhost:3000');
export const metadata = {
  metadataBase: new URL(SITE),
  openGraph: { title: 'Illustration of Whatever', description: 'A camera that redraws whatever is in front of it with the nearest stock illustrations.', type: 'website' },
  twitter: { card: 'summary_large_image' },
  appleWebApp: { capable: true, title: 'Illustration of Whatever', statusBarStyle: 'default' },
  title: 'Illustration of Whatever — makobouzu',
  description: 'A camera that redraws whatever is in front of it with the nearest stock illustrations. / 目の前のものを、いちばん近いイラストで描き直すカメラ。',
};
export const viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#ffffff', maximumScale: 1 };
export default function Layout({ children }) { return <html lang="en"><body>{children}</body></html>; }
