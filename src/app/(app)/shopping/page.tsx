import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { listShoppingLists } from '@/services/shopping';

/** Opens the list you are using, so the tab is one tap in the supermarket. */
export default async function ShoppingPage() {
  await requireUser();
  const [newest] = await listShoppingLists();
  redirect(newest ? `/shopping/${newest.id}` : '/shopping/new');
}
