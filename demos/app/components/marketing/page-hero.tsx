import { Ribbons } from '@/components/brand/ribbons';

/** Compact navy band that opens public subpages (About, Charter, …). */
export function PageHero({
  id,
  eyebrow,
  title,
  children,
}: {
  id: string;
  eyebrow?: string;
  title: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <section aria-labelledby={`${id}-title`} className="relative isolate overflow-hidden bg-night text-white">
      <div className="absolute inset-0 -z-10 opacity-45 [mask-image:linear-gradient(90deg,transparent,#000_45%)]">
        <Ribbons idPrefix={id} animated={false} />
      </div>
      <div className="container max-w-4xl py-14 sm:py-20">
        {eyebrow && <p className="text-xs font-semibold uppercase tracking-[0.2em] text-white/75">{eyebrow}</p>}
        <h1 id={`${id}-title`} className="mt-3 font-display text-display-lg text-white">
          {title}
        </h1>
        {children && <div className="mt-4 max-w-2xl text-lg leading-relaxed text-white/80">{children}</div>}
      </div>
    </section>
  );
}
