/** Photos of paper, straightened on the device and kept with what the device's checks said. */
import { z } from 'zod';

/** How the corners of the page were set: found by the device, moved by a person, or neither. */
export const EDGE_RESULTS = ['found', 'moved', 'not_found'] as const;
export const SHARPNESS_RESULTS = ['sharp', 'blurred', 'unchecked'] as const;
export const GLARE_RESULTS = ['none', 'found', 'unchecked'] as const;

/** The longer side of a kept page, in pixels: enough to read handwriting. */
export const PAGE_SIDE = 1800;
/** The kept picture, as base64 text. */
export const MAX_PAGE_IMAGE = 600_000;
export const MAX_PAGE_BODY = MAX_PAGE_IMAGE + 4 * 1024;

export const keepPageInput = z.strictObject({
  patientId: z.uuid(),
  /** The clinic's date on which it was photographed. */
  date: z.iso.date(),
  /** A JPEG. */
  image: z
    .string()
    .max(MAX_PAGE_IMAGE)
    .regex(/^\/9j\/[A-Za-z0-9+/]+={0,2}$/, 'That is not a photo.'),
  width: z.int().min(1).max(PAGE_SIDE),
  height: z.int().min(1).max(PAGE_SIDE),
  edges: z.enum(EDGE_RESULTS),
  sharpness: z.enum(SHARPNESS_RESULTS),
  glare: z.enum(GLARE_RESULTS),
});
export type KeepPage = z.infer<typeof keepPageInput>;

export const readPageInput = z.strictObject({ id: z.uuid() });

export type PaperPageFacts = Pick<KeepPage, 'date' | 'width' | 'height' | 'sharpness' | 'glare'>;

export interface PaperPage extends PaperPageFacts {
  id: string;
  doctor: string | null;
}

export interface PaperPages {
  /** Latest first, without their pictures. */
  pages: PaperPage[];
}
