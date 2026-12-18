import { downloadPack } from '@/server/workflow';

export const dynamic = 'force-dynamic';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const pack = await downloadPack(id);
  if (!pack) return new Response('No output pack for this job.', { status: 404 });
  return new Response(pack.bytes, {
    headers: {
      'content-type': 'application/zip',
      'content-disposition': `attachment; filename="${pack.name}"`,
      'cache-control': 'no-store',
    },
  });
}
