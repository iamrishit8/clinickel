import type { ReactNode } from 'react';

/** A named part of the gallery. The visual tests photograph each one by its `data-gallery` id. */
export function GallerySection({
  id,
  title,
  className = 'flex flex-col gap-4',
  children,
}: {
  id: string;
  title: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    // Padded with the page colour, so a photograph does not cut focus rings or shadows.
    <section data-gallery={id} aria-labelledby={id} className="min-w-0 bg-page p-1">
      <h2 id={id} className="mb-4 text-title">
        {title}
      </h2>
      <div className={className}>{children}</div>
    </section>
  );
}
