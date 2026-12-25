import { Apple, BookOpen, CalendarDays, NotebookPen, ShoppingBasket } from 'lucide-react';
import Link from 'next/link';

const TABS = [
  { href: '/', label: 'This week', Icon: CalendarDays },
  { href: '/recipes', label: 'Recipes', Icon: BookOpen },
  { href: '/shopping', label: 'Shopping', Icon: ShoppingBasket },
  { href: '/nutrition', label: 'Nutrition', Icon: Apple },
  { href: '/cooks', label: 'Cook log', Icon: NotebookPen },
] as const;

export function Tabs({ current }: { current: (typeof TABS)[number]['href'] }) {
  return (
    <nav className="tabs" aria-label="Main">
      {TABS.map(({ href, label, Icon }) => <Link key={href} href={href} aria-current={href === current ? 'page' : undefined}><Icon aria-hidden />{label}</Link>)}
    </nav>
  );
}
