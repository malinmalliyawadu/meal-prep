/** A meal-prep container from above: rice, the dish, and greens. */
export function Container() {
  return (
    <svg className="container" viewBox="0 0 56 74" aria-hidden>
      <rect width="56" height="74" rx="11" fill="var(--dish-ink)" />
      <rect x="6" y="6" width="44" height="29" rx="6" fill="#FFF9EA" />
      <g stroke="#D9CBA6" strokeWidth="1.8" strokeLinecap="round">
        <path d="m13 13 3 1.5M22 11l2.6 2M32 14l3-1.2M41 12l2.4 2.2M16 21l2.8-1.6M26 20l3 1.4M36 22l2.8-1.8M12 28l3-1M22 29l2.8-1.8M32 28l3 1.4M42 21l1.6 2.8M41 29.500l2.800-1.200" />
      </g>
      <rect x="6" y="40" width="20" height="28" rx="6" fill="var(--dish)" />
      <g fill="var(--dish-ink)" opacity=".28">
        <rect x="10" y="45" width="7" height="5" rx="2" transform="rotate(-14 13 47)" /><rect x="15" y="52" width="7" height="5" rx="2" transform="rotate(18 18 54)" /><rect x="9.500" y="59" width="7" height="5" rx="2" transform="rotate(8 13 61)" />
      </g>
      <rect x="31" y="40" width="19" height="28" rx="6" fill="#4E9A3B" />
      <g fill="#9BD36A"><circle cx="37" cy="47" r="3" /><circle cx="44" cy="52" r="3.400" /><circle cx="37" cy="58" r="3.200" /><circle cx="44.500" cy="62" r="2.200" /></g>
    </svg>
  );
}

export function Containers({ count }: { count: number }) {
  return <div className="containers" aria-hidden>{Array.from({ length: count }, (_, i) => <Container key={i} />)}</div>;
}
