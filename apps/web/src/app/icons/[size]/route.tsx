import { ImageResponse } from 'next/og';

const SIZES = new Set([96, 180, 192, 512]);

/** Biểu tượng app (PWA, iOS) vẽ bằng code — không cần file ảnh. */
export async function GET(req: Request, { params }: { params: Promise<{ size: string }> }) {
  const size = Number((await params).size);
  if (!SIZES.has(size)) return new Response('Not found', { status: 404 });
  const maskable = new URL(req.url).searchParams.has('maskable');
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#0f766e', borderRadius: maskable ? 0 : size * 0.22 }}>
        <div style={{ fontSize: size * (maskable ? 0.42 : 0.56), fontWeight: 800, color: 'white', fontFamily: 'sans-serif' }}>L</div>
      </div>
    ),
    { width: size, height: size, headers: { 'Cache-Control': 'public, max-age=604800, immutable' } },
  );
}
