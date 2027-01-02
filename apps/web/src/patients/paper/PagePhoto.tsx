/** The straightened page, with a box over each place something was read from. */
import type { PageRegion } from '@clinickel/contracts';
import { useI18n } from '@clinickel/i18n/react';
import { useEffect, useRef } from 'react';
import { jpegAddress } from './picture.ts';

export interface Mark {
  /** The field it belongs to. */
  key: string;
  label: string;
  region: PageRegion;
  doubtful: boolean;
}

const percent = (part: number) => `${String(part * 100)}%`;

export function PagePhoto({
  image,
  alt,
  width,
  height,
  marks,
  active,
  onPick,
}: {
  image: string;
  alt: string;
  width: number;
  height: number;
  marks: Mark[];
  /** The field being looked at. */
  active: string | undefined;
  onPick: (key: string) => void;
}) {
  const words = useI18n().t.clinical.paper.check;
  const frame = useRef<HTMLDivElement>(null);
  const current = useRef<HTMLButtonElement>(null);
  // Within the picture only, so that the fields below do not move under the doctor's hand.
  useEffect(() => {
    const box = current.current;
    const view = frame.current;
    if (box && view) view.scrollTop = box.offsetTop - (view.clientHeight - box.offsetHeight) / 2;
  }, [active]);

  return (
    <div
      ref={frame}
      role="group"
      aria-label={words.photo}
      tabIndex={0}
      className="sticky top-0 z-10 max-h-[35dvh] self-start overflow-auto rounded-md border border-border bg-surface md:max-h-[75dvh]"
    >
      <div className="relative">
        <img
          src={jpegAddress(image)}
          alt={alt}
          width={width}
          height={height}
          className="h-auto w-full"
        />
        {marks.map((mark, index) => {
          const on = mark.key === active;
          const { left, top, right, bottom } = mark.region;
          return (
            <button
              key={index}
              ref={on ? current : undefined}
              type="button"
              // The fields are reached in their own order; each shows its box when reached.
              tabIndex={-1}
              aria-label={words.showField(mark.label)}
              aria-current={on || undefined}
              onClick={() => onPick(mark.key)}
              style={{
                left: percent(left),
                top: percent(top),
                width: percent(right - left),
                height: percent(bottom - top),
              }}
              className={`absolute rounded-sm ${
                on
                  ? 'z-10 border-4 border-accent'
                  : mark.doubtful
                    ? 'border-2 border-dashed border-warning'
                    : 'border border-transparent'
              }`}
            />
          );
        })}
      </div>
    </div>
  );
}
