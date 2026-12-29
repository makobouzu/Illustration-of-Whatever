export default function manifest() {
  const icon = (n, purpose) => ({ src: `/icon-${n}.png`, sizes: `${n}x${n}`, type: 'image/png', purpose });
  return { name: 'Illustration of Whatever', short_name: 'Illustration of Whatever', start_url: '/', display: 'standalone', background_color: '#ffffff', theme_color: '#ffffff', icons: [icon(192, 'any'), icon(512, 'any'), { ...icon(512, 'maskable'), src: '/icon-maskable.png' }] };
}
