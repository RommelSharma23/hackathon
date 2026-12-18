import { downloadLateRelease } from '@/server/exceptions';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const path = new URL(req.url).searchParams.get('path') ?? '';
  const file = path ? await downloadLateRelease(path) : null;
  if (!file) return new Response('No such late-release file.', { status: 404 });
  return new Response(file.bytes, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${file.name.replace(/[^A-Za-z0-9._-]/g, '_')}"`,
      'cache-control': 'no-store',
    },
  });
}
