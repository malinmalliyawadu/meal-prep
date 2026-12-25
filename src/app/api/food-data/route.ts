import { revalidatePath } from 'next/cache';
import { isSignedIn } from '@/lib/auth';
import { ServiceError } from '@/services/errors';
import { importFoodData, MAX_PACK_BYTES } from '@/services/foods';

/** A route, not an action, because actions accept at most 1 MB. */
export async function POST(request: Request) {
  if (!(await isSignedIn())) return Response.json({ error: 'Sign in again, then upload the file.' }, { status: 401 });
  if (Number(request.headers.get('content-length')) > MAX_PACK_BYTES) return Response.json({ error: 'That file is too big to be food data.' }, { status: 413 });
  try {
    const sources = await importFoodData(new Uint8Array(await request.arrayBuffer()));
    revalidatePath('/', 'layout');
    return Response.json({ foods: sources.reduce((sum, source) => sum + source.foods, 0) });
  } catch (error) {
    if (error instanceof ServiceError) return Response.json({ error: error.message }, { status: 400 });
    console.error(error);
    return Response.json({ error: 'That did not load because of a problem on the server, so nothing was changed. Try again.' }, { status: 500 });
  }
}
