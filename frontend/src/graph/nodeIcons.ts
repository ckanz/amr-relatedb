import type { NodeLabel } from '../types/amr'

/**
 * Inline SVG markup for each graph label, copied from the matching NDL icon
 * (`@neo4j-ndl/react/icons`). Kept as plain strings so serializing icons does not pull
 * `react-dom/server` into the client bundle.
 *
 * Chosen to read at small node sizes: a bug for pathogens, a shield for resistance
 * genes, a beaker for drug classes, and a cog for mechanisms. Stroke is pinned to black
 * because NVL inverts the icon to white when the node background is dark.
 */
const ICON_MARKUP: Record<NodeLabel, string> = {
  Pathogen:
    '<svg viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" stroke-width="1.5"><path d="M5.75 4.75V4C5.75 3.40326 5.98705 2.83097 6.40901 2.40901C6.83097 1.98705 7.40326 1.75 8 1.75C8.59674 1.75 9.16903 1.98705 9.59099 2.40901C10.0129 2.83097 10.25 3.40326 10.25 4V4.75M1.75 2L2.95 4.7L4.5 5.85M0.5 7.75H4.5M4.5 10.4L3.1 11.4L1.75 13.75M14.25 2L13.05 4.7L11.5 5.85M15.5 7.75H11.5M11.5 10.4L12.9 11.4L14.25 13.75M4.5 9.75V5.75C4.5 5.48478 4.60536 5.23043 4.79289 5.04289C4.98043 4.85536 5.23478 4.75 5.5 4.75H10.5C10.7652 4.75 11.0196 4.85536 11.2071 5.04289C11.3946 5.23043 11.5 5.48478 11.5 5.75V9.75C11.5 10.6783 11.1313 11.5685 10.4749 12.2249C9.8185 12.8813 8.92826 13.25 8 13.25C7.07174 13.25 6.1815 12.8813 5.52513 12.2249C4.86875 11.5685 4.5 10.6783 4.5 9.75Z" stroke-width="1.5" stroke-linejoin="round" stroke="#000"></path></svg>',
  ResistanceGene:
    '<svg viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" stroke-width="1.5"><path d="M5 7.40042L7.17 9.56042L11.5 5.20042M8 0.759995L2.4 2.53999C1.96667 2.74666 1.75 3.06666 1.75 3.49999V7.19999C1.75 11.23 4.5 13.63 8 14.99C11.5 13.63 14.25 11.23 14.25 7.19999V3.49999C14.25 3.06666 14.0333 2.74666 13.6 2.53999L8 0.759995Z" stroke-width="1.5" stroke-linejoin="round" stroke="#000"></path></svg>',
  DrugClass:
    '<svg viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" stroke-width="1.5"><path d="M4.74999 1.75H5.74999M5.74999 1.75H10.25M5.74999 1.75V6L1.96699 11.945C1.39999 12.8 1.89999 14.25 3.23299 14.25H12.767C14.1 14.25 14.6 12.8 14.033 11.945L10.25 6V1.75M10.25 1.75H11.25M3.39999 9.75H12.6" stroke-width="1.5" stroke-linejoin="round" stroke="#000"></path></svg>',
  Mechanism:
    '<svg viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" stroke-width="1.5"><path d="M6.21994 2.17L6.36994 0.940002H9.62994L9.77994 2.17L10.8599 2.61L11.8399 1.85L14.1499 4.16L13.3899 5.14L13.8299 6.22L15.0599 6.37V9.63L13.8299 9.78L13.3899 10.86L14.1499 11.84L11.8399 14.15L10.8599 13.39L9.77994 13.83L9.62994 15.06H6.36994L6.21994 13.83L5.13994 13.39L4.15994 14.15L1.84994 11.84L2.60994 10.86L2.16994 9.78L0.939941 9.63V6.37L2.16994 6.22L2.60994 5.14L1.84994 4.16L4.15994 1.85L5.13994 2.61L6.21994 2.17ZM10.2499 8.00006C10.2499 9.2427 9.24258 10.2501 7.99994 10.2501C6.7573 10.2501 5.74994 9.2427 5.74994 8.00006C5.74994 6.75742 6.7573 5.75006 7.99994 5.75006C9.24258 5.75006 10.2499 6.75742 10.2499 8.00006Z" stroke-width="1.5" stroke-linejoin="round" stroke="#000"></path></svg>',
}

function toIconDataUrl(markup: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`
}

/** Black SVG data-URL icons for NVL nodes, keyed by graph label. */
export const NODE_ICONS: Record<NodeLabel, string> = {
  Pathogen: toIconDataUrl(ICON_MARKUP.Pathogen),
  ResistanceGene: toIconDataUrl(ICON_MARKUP.ResistanceGene),
  DrugClass: toIconDataUrl(ICON_MARKUP.DrugClass),
  Mechanism: toIconDataUrl(ICON_MARKUP.Mechanism),
}
