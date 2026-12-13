import { NextResponse } from 'next/server';
import { API_URL, getInternalStorageUrl, readBackendError, serverAuthHeaders, upstreamUnavailable } from '@/lib/server-session';

type RouteContext = { params: Promise<{ id: string }> };

function contentDisposition(filename: string, inline: boolean): string {
  const fallback = filename.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 180) || 'sluice-output';
  return `${inline ? 'inline' : 'attachment'}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    return await download(request, context);
  } catch {
    // An aborted request has no one left to answer; anything else means the API or storage did not respond.
    return request.signal.aborted ? new NextResponse(null, { status: 499 }) : upstreamUnavailable();
  }
}

async function download(request: Request, context: RouteContext) {
  const { signal } = request;
  const { id } = await context.params;
  const auth = await serverAuthHeaders();
  const [assetResponse, linkResponse] = await Promise.all([
    fetch(`${API_URL}/assets/${encodeURIComponent(id)}`, { headers: auth, cache: 'no-store', signal }),
    fetch(`${API_URL}/assets/${encodeURIComponent(id)}/download`, { headers: auth, cache: 'no-store', signal }),
  ]);
  if (!assetResponse.ok) return NextResponse.json(await readBackendError(assetResponse), { status: assetResponse.status });
  if (!linkResponse.ok) return NextResponse.json(await readBackendError(linkResponse), { status: linkResponse.status });

  const asset = await assetResponse.json() as { filename?: unknown; contentType?: unknown };
  const link = await linkResponse.json() as { downloadUrl?: unknown };
  if (typeof asset.filename !== 'string' || typeof link.downloadUrl !== 'string') {
    return NextResponse.json({ detail: 'The output download response was incomplete.' }, { status: 502 });
  }

  const downloadResponse = await fetch(getInternalStorageUrl(link.downloadUrl), { cache: 'no-store', signal });
  if (!downloadResponse.ok || !downloadResponse.body) {
    return NextResponse.json({ detail: 'The output could not be downloaded from storage.' }, { status: 502 });
  }
  const inline = new URL(request.url).searchParams.get('inline') === '1'
    && typeof asset.contentType === 'string' && asset.contentType.toLowerCase().startsWith('image/');
  return new NextResponse(downloadResponse.body, {
    status: 200,
    headers: {
      'cache-control': 'private, no-store',
      'content-disposition': contentDisposition(asset.filename, inline),
      'content-type': typeof asset.contentType === 'string'
        ? asset.contentType
        : downloadResponse.headers.get('content-type') || 'application/octet-stream',
    },
  });
}
