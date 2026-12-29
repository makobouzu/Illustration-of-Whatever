// iPhone版に、素材の置き場所を教える。Web版では画面のコードに同じ住所が入っている
export const dynamic = 'force-dynamic';
export function GET() {
  const url = process.env.NEXT_PUBLIC_MATERIALS_URL || '';
  return Response.json({ url }, { status: url ? 200 : 404, headers: { 'Cache-Control': 'public, max-age=300' } });
}
