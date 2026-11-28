export function ArrowLabel({ children }: { children: string }) {
  const match = children.match(/^(.*?)(\s*)([→↗←])$/u);
  if (!match) return children;

  const [, label, spacing, arrow] = match;
  const direction = arrow === "↗" ? "out" : arrow === "←" ? "left" : "right";

  return <>{label}{spacing}<span aria-hidden="true" className={`motion-arrow motion-arrow--${direction}`}>{arrow}</span></>;
}
