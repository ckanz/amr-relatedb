import { activePrevalence, isPlasmidBorne } from '../db/filters'
import {
  EXPLORER_QUERY_FILTERS,
  LABEL_COLORS,
  type GraphNode,
  type GraphRel,
  type QueryFilters,
} from '../types/amr'
import type { PinPosition } from './pathogenAnchors'
import { PLASMID_HARBORS_COLOR, toHarborsPrevalence } from './nvlStyling'

/** One signature resistance gene and its prevalence under the active filters. */
export interface BackdropSignatureGene {
  /** ResistanceGene node id. */
  id: string
  /** Short gene name painted on the backdrop. */
  name: string
  /** Active perfect-match or strict-variant prevalence percentage. */
  prevalence: number
}

/** Pure CARD resistome metadata derived from one pathogen's visible incident subgraph. */
export interface BackdropResistome {
  /** Whether any CARD totals or visible relationships support a detailed label. */
  hasResistomeData: boolean
  /** Whether CARD marks the pathogen as a WHO priority pathogen. */
  isPriority: boolean
  /** Display label for priority pathogens; `null` for non-priority pathogens. */
  priorityLabel: 'WHO Priority' | null
  /** Distinct resistance genes connected by visible HARBORS relationships. */
  visibleGeneCount: number
  /** Total CARD resistome size, using the pathogen's `geneCount` when available. */
  totalGeneCount: number
  /** Distinct DrugClasses resisted by genes in the visible incident subgraph. */
  visibleDrugClassCount: number
  /** Total distinct resisted DrugClasses, using `drugClassCount` when available. */
  totalDrugClassCount: number
  /** Visible incident HARBORS relationship count. */
  visibleHarborsCount: number
  /** Visible incident HARBORS relationships with a positive active plasmid measurement. */
  visiblePlasmidCount: number
  /** Total plasmid-borne genes, using `plasmidGeneCount` when available. */
  totalPlasmidGeneCount: number
  /** Plasmid share (0–100), based on visible HARBORS links or total genes as a fallback. */
  plasmidPercentage: number
  /** Up to three visible genes ranked by active prevalence, then name and id. */
  signatureGenes: BackdropSignatureGene[]
}

/** Mural landmark: a pinned pathogen whose name and resistome are painted on the backdrop. */
export interface BackdropLandmark {
  /** Node id of the pinned pathogen. */
  id: string
  /** Name painted on the backdrop; falls back to the node id when no name exists. */
  name: string
  /** Pinned layout-space x coordinate. */
  x: number
  /** Pinned layout-space y coordinate. */
  y: number
  /** CARD resistome details; optional for legacy callers that only place a name. */
  resistome?: BackdropResistome
}

/** Viewport snapshot used to project layout space onto backdrop CSS pixels. */
export interface BackdropViewport {
  /** NVL zoom from `NVL.getScale()` (device-pixel scale). */
  zoom: number
  /** Layout-space x coordinate shown at the container center (`NVL.getPan().x`). */
  panX: number
  /** Layout-space y coordinate shown at the container center (`NVL.getPan().y`). */
  panY: number
  /** Backdrop width in CSS pixels. */
  width: number
  /** Backdrop height in CSS pixels. */
  height: number
  /** Device pixel ratio that converts NVL's device-pixel zoom into CSS pixels. */
  devicePixelRatio: number
}

/** Mural font size in layout units, so names scale with the graph like map labels. */
export const BACKDROP_WORLD_FONT_SIZE = 64
/** Mural ink opacity applied on top of the theme color. */
export const BACKDROP_INK_OPACITY = 0.55
/** Fallback mural ink when no theme color can be resolved. */
export const BACKDROP_DEFAULT_INK = '#78828c'
/** CSS zoom below which names start fading, keeping far-out overviews clean. */
export const BACKDROP_FADE_START_ZOOM = 0.12
/** CSS zoom at which names are fully faded out. */
export const BACKDROP_FADE_END_ZOOM = 0.05
/** Estimated average glyph width as a fraction of the font size for the sans-serif mural. */
export const BACKDROP_GLYPH_WIDTH_RATIO = 0.55
/** Label box height as a multiple of the font size. */
export const BACKDROP_LABEL_HEIGHT_RATIO = 1.15
/** CSS zoom at or below which even sparse maps use compact title/subtitle labels. */
export const BACKDROP_OVERVIEW_ZOOM = 0.45
/** CSS zoom at which a field card is allowed even when its angular sector is tight. */
export const BACKDROP_FIELD_CARD_ZOOM = 0.85
/** Maximum pinned-pathogen count for angular-space-based field cards. */
export const BACKDROP_FIELD_CARD_PATHOGEN_LIMIT = 6
/** World-space width of a Resistome Field Card. */
export const BACKDROP_CARD_WORLD_WIDTH = 420
/** World-space title font size inside a Resistome Field Card. */
export const BACKDROP_CARD_TITLE_FONT_SIZE = 26
/** World-space body font size inside a Resistome Field Card. */
export const BACKDROP_CARD_BODY_FONT_SIZE = 16
/** World-space subtitle font size for compact landmark labels at the base title size. */
export const BACKDROP_SUBTITLE_FONT_SIZE = 28
/** Maximum world-space width of the one-line compact subtitle at the base title size. */
export const BACKDROP_COMPACT_SUBTITLE_MAX_WIDTH = 900
/** Largest title scale used when only a handful of pathogens share the map. */
export const BACKDROP_MAX_FONT_SCALE = 3
/** Pathogen count at or above which titles use the base {@link BACKDROP_WORLD_FONT_SIZE}. */
export const BACKDROP_FONT_SCALE_PATHOGEN_COUNT = 12

/**
 * World-space title font size for a map with `pathogenCount` pinned pathogens. Sparse
 * maps have plenty of room, so titles grow up to {@link BACKDROP_MAX_FONT_SCALE}× the base
 * size; the scale shrinks with the square root of the count and reaches the base size at
 * {@link BACKDROP_FONT_SCALE_PATHOGEN_COUNT} pathogens.
 */
export function backdropFontSizeForPathogenCount(pathogenCount: number): number {
  const count = Math.max(1, pathogenCount)
  const scale = Math.min(
    BACKDROP_MAX_FONT_SCALE,
    Math.max(1, Math.sqrt(BACKDROP_FONT_SCALE_PATHOGEN_COUNT / count)),
  )
  return BACKDROP_WORLD_FONT_SIZE * scale
}

const CARD_PADDING = 16
const CARD_TITLE_LINE_HEIGHT = 32
const CARD_BODY_LINE_HEIGHT = 24
const CARD_SECTION_GAP = 8
const CARD_TITLE_MAX_LINES = 2
const CARD_SIGNATURE_MAX_LINES = 2
const COMPACT_SUBTITLE_GAP = 4
const EMPTY_RELATIONSHIPS: ReadonlyMap<string, GraphRel> = new Map()

function finiteCount(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(fallback, Math.floor(value))
    : fallback
}

function nodeName(node: GraphNode): string {
  const shortName = node.properties.shortName
  if (typeof shortName === 'string' && shortName.trim() !== '') {
    return shortName
  }
  const name = node.properties.name
  return typeof name === 'string' && name.trim() !== '' ? name : node.id
}

function deriveResistome(
  pathogen: GraphNode,
  harbors: ReadonlyArray<GraphRel>,
  confersByGene: ReadonlyMap<string, ReadonlySet<string>>,
  visibleNodes: ReadonlyMap<string, GraphNode>,
  filters: QueryFilters,
): BackdropResistome {
  const geneIds = new Set<string>()
  const plasmidGeneIds = new Set<string>()
  const signatures = new Map<string, BackdropSignatureGene>()
  let visiblePlasmidCount = 0

  for (const relationship of harbors) {
    const geneId = relationship.from === pathogen.id ? relationship.to : relationship.from
    const gene = visibleNodes.get(geneId)
    if (gene?.label !== 'ResistanceGene') {
      continue
    }
    geneIds.add(geneId)
    const prevalence = toHarborsPrevalence(relationship)
    if (isPlasmidBorne(prevalence, filters)) {
      visiblePlasmidCount += 1
      plasmidGeneIds.add(geneId)
    }
    const activeValue = activePrevalence(prevalence, filters)
    if (activeValue === null || !Number.isFinite(activeValue) || activeValue < filters.minPrevalence) {
      continue
    }
    const existing = signatures.get(geneId)
    if (existing === undefined || activeValue > existing.prevalence) {
      signatures.set(geneId, { id: geneId, name: nodeName(gene), prevalence: activeValue })
    }
  }

  const drugClassIds = new Set<string>()
  for (const geneId of geneIds) {
    for (const drugClassId of confersByGene.get(geneId) ?? []) {
      drugClassIds.add(drugClassId)
    }
  }

  const visibleGeneCount = geneIds.size
  const visibleDrugClassCount = drugClassIds.size
  const totalGeneCount = finiteCount(pathogen.properties.geneCount, visibleGeneCount)
  const totalDrugClassCount = finiteCount(
    pathogen.properties.drugClassCount,
    visibleDrugClassCount,
  )
  const totalPlasmidGeneCount = finiteCount(
    pathogen.properties.plasmidGeneCount,
    plasmidGeneIds.size,
  )
  const plasmidPercentage = harbors.length > 0
    ? (visiblePlasmidCount / harbors.length) * 100
    : totalGeneCount > 0
      ? (totalPlasmidGeneCount / totalGeneCount) * 100
      : 0
  const signatureGenes = [...signatures.values()]
    .sort(
      (a, b) =>
        b.prevalence - a.prevalence ||
        a.name.localeCompare(b.name) ||
        a.id.localeCompare(b.id),
    )
    .slice(0, 3)
  const isPriority = pathogen.properties.isPriority === true
  const hasResistomeData = harbors.length > 0 ||
    drugClassIds.size > 0 ||
    ['geneCount', 'drugClassCount', 'plasmidGeneCount'].some((property) => {
      const value = pathogen.properties[property]
      return typeof value === 'number' && Number.isFinite(value)
    })

  return {
    hasResistomeData,
    isPriority,
    priorityLabel: isPriority ? 'WHO Priority' : null,
    visibleGeneCount,
    totalGeneCount,
    visibleDrugClassCount,
    totalDrugClassCount,
    visibleHarborsCount: harbors.length,
    visiblePlasmidCount,
    totalPlasmidGeneCount,
    plasmidPercentage: Math.min(100, Math.max(0, plasmidPercentage)),
    signatureGenes,
  }
}

/**
 * Collects landmarks for every visible pinned pathogen and derives its pure CARD
 * resistome metadata from node properties and the visible incident subgraph. Visible
 * HARBORS links determine gene breadth, plasmid share, and active-prevalence signatures;
 * visible CONFERS_RESISTANCE_TO links determine distinct resisted DrugClasses. The pin
 * map's deterministic order is preserved and no input is mutated.
 */
export function collectBackdropLandmarks(
  visibleNodes: ReadonlyMap<string, GraphNode>,
  pinMap: ReadonlyMap<string, PinPosition>,
  visibleRelationships: ReadonlyMap<string, GraphRel> = EMPTY_RELATIONSHIPS,
  filters: QueryFilters = EXPLORER_QUERY_FILTERS,
): BackdropLandmark[] {
  const pinnedIds = new Set(pinMap.keys())
  const harborsByPathogen = new Map<string, GraphRel[]>()
  const confersByGene = new Map<string, Set<string>>()

  for (const relationship of visibleRelationships.values()) {
    if (relationship.type === 'HARBORS') {
      const from = visibleNodes.get(relationship.from)
      const to = visibleNodes.get(relationship.to)
      const pathogenId = from?.label === 'Pathogen' && pinnedIds.has(relationship.from)
        ? relationship.from
        : to?.label === 'Pathogen' && pinnedIds.has(relationship.to)
          ? relationship.to
          : null
      const geneId = pathogenId === relationship.from ? relationship.to : relationship.from
      if (pathogenId !== null && visibleNodes.get(geneId)?.label === 'ResistanceGene') {
        const list = harborsByPathogen.get(pathogenId) ?? []
        list.push(relationship)
        harborsByPathogen.set(pathogenId, list)
      }
    } else if (relationship.type === 'CONFERS_RESISTANCE_TO') {
      const from = visibleNodes.get(relationship.from)
      const to = visibleNodes.get(relationship.to)
      const geneId = from?.label === 'ResistanceGene'
        ? relationship.from
        : to?.label === 'ResistanceGene'
          ? relationship.to
          : null
      const drugClassId = from?.label === 'DrugClass'
        ? relationship.from
        : to?.label === 'DrugClass'
          ? relationship.to
          : null
      if (geneId !== null && drugClassId !== null && geneId !== drugClassId) {
        const set = confersByGene.get(geneId) ?? new Set<string>()
        set.add(drugClassId)
        confersByGene.set(geneId, set)
      }
    }
  }

  const landmarks: BackdropLandmark[] = []
  for (const [id, position] of pinMap) {
    const node = visibleNodes.get(id)
    if (node === undefined || node.label !== 'Pathogen') {
      continue
    }
    const harbors = harborsByPathogen.get(id) ?? []
    landmarks.push({
      id,
      name: typeof node.properties.name === 'string' ? node.properties.name : node.id,
      x: position.x,
      y: position.y,
      resistome: deriveResistome(node, harbors, confersByGene, visibleNodes, filters),
    })
  }

  return landmarks
}

/** Formats a visible/total count, omitting the total when it is identical. */
function breadthCount(visible: number, total: number, singular: string, plural: string): string {
  const count = total === visible ? `${visible}` : `${visible}/${total}`
  return `${count} ${visible === 1 && total === 1 ? singular : plural}`
}

/** Separator between compact subtitle segments. */
export const BACKDROP_SUBTITLE_SEPARATOR = ' · '

/** One coloured segment of the compact resistome subtitle. */
export interface BackdropSubtitleSegment {
  /** Segment text, without separators. */
  text: string
  /** Graph-key colour for the segment's node or relationship role. */
  color: string
}

/**
 * Splits the compact resistome subtitle into segments coloured like the graph key:
 * priority in the pathogen colour, genes and drug classes in their node colours, and
 * the plasmid share in the plasmid-borne HARBORS colour.
 */
export function formatResistomeSubtitleSegments(
  resistome: BackdropResistome | undefined,
): BackdropSubtitleSegment[] {
  if (resistome === undefined) {
    return []
  }
  const segments: BackdropSubtitleSegment[] = resistome.priorityLabel === null
    ? []
    : [{ text: resistome.priorityLabel, color: LABEL_COLORS.Pathogen }]
  segments.push(
    {
      text: breadthCount(resistome.visibleGeneCount, resistome.totalGeneCount, 'gene', 'genes'),
      color: LABEL_COLORS.ResistanceGene,
    },
    {
      text: breadthCount(
        resistome.visibleDrugClassCount,
        resistome.totalDrugClassCount,
        'drug class',
        'drug classes',
      ),
      color: LABEL_COLORS.DrugClass,
    },
    { text: `${Math.round(resistome.plasmidPercentage)}% plasmid`, color: PLASMID_HARBORS_COLOR },
  )
  return segments
}

/** Formats the compact one-line resistome subtitle used beside overview landmark titles. */
export function formatResistomeSubtitle(resistome: BackdropResistome | undefined): string {
  return formatResistomeSubtitleSegments(resistome)
    .map((segment) => segment.text)
    .join(BACKDROP_SUBTITLE_SEPARATOR)
}

/** Formats the field-card plasmid line, including its visible-link or total-gene basis. */
function formatPlasmidLine(resistome: BackdropResistome | undefined): string {
  if (resistome === undefined) {
    return 'Plasmid: no CARD measurements'
  }
  const percentage = `${Math.round(resistome.plasmidPercentage)}%`
  if (resistome.visibleHarborsCount > 0) {
    return `Plasmid: ${percentage} · ${resistome.visiblePlasmidCount}/${resistome.visibleHarborsCount} HARBORS`
  }
  if (resistome.totalGeneCount > 0) {
    return `Plasmid: ${percentage} · ${resistome.totalPlasmidGeneCount}/${resistome.totalGeneCount} genes`
  }
  return 'Plasmid: 0% · no visible HARBORS'
}

/** Formats up to three signature genes with one-decimal active prevalence percentages. */
export function formatSignatureGenes(resistome: BackdropResistome | undefined): string {
  if (resistome === undefined || resistome.signatureGenes.length === 0) {
    return 'Signature: none in active view'
  }
  return `Signature: ${resistome.signatureGenes
    .map((gene) => `${gene.name} (${gene.prevalence.toFixed(1)}%)`)
    .join(', ')}`
}

/**
 * Projects a layout-space point onto backdrop CSS pixels using NVL's documented
 * layout-to-screen formula: `client = ((x, y) - pan) * zoom / devicePixelRatio + size / 2`.
 */
export function layoutToClientPosition(
  x: number,
  y: number,
  viewport: BackdropViewport,
): { x: number; y: number } {
  const cssZoom = viewport.zoom / viewport.devicePixelRatio

  return {
    x: (x - viewport.panX) * cssZoom + viewport.width / 2,
    y: (y - viewport.panY) * cssZoom + viewport.height / 2,
  }
}

/** Estimated label width in CSS pixels, used for collision boxes when measuring is unavailable. */
export function estimateLabelWidth(name: string, fontSize: number): number {
  return name.length * fontSize * BACKDROP_GLYPH_WIDTH_RATIO
}

/**
 * Mural ink opacity for the current viewport: names fade out between
 * `BACKDROP_FADE_START_ZOOM` and `BACKDROP_FADE_END_ZOOM` CSS zoom so a far-out
 * overview of a large comparison stays clean.
 */
export function backdropInkAlpha(viewport: BackdropViewport): number {
  const cssZoom = viewport.zoom / viewport.devicePixelRatio

  return Math.min(
    1,
    Math.max(
      0,
      (cssZoom - BACKDROP_FADE_END_ZOOM) / (BACKDROP_FADE_START_ZOOM - BACKDROP_FADE_END_ZOOM),
    ),
  )
}

/** Semantic level of detail for pathogen landmarks at the current viewport. */
export type BackdropSemanticMode = 'compact' | 'field-card'

/**
 * Chooses compact labels for far-out overviews and crowded rings, and Resistome Field
 * Cards when zoomed in or when one to six pathogens have ample angular sector space.
 */
export function backdropSemanticMode(
  viewport: BackdropViewport,
  pathogenCount: number,
  ampleAngularSpace: boolean,
): BackdropSemanticMode {
  const cssZoom = viewport.zoom / viewport.devicePixelRatio
  if (cssZoom <= BACKDROP_OVERVIEW_ZOOM || pathogenCount > BACKDROP_FIELD_CARD_PATHOGEN_LIMIT) {
    return 'compact'
  }
  if (
    cssZoom >= BACKDROP_FIELD_CARD_ZOOM ||
    (pathogenCount >= 1 &&
      pathogenCount <= BACKDROP_FIELD_CARD_PATHOGEN_LIMIT &&
      ampleAngularSpace)
  ) {
    return 'field-card'
  }
  return 'compact'
}

/** Fully measured text layout for one Resistome Field Card, in world units. */
export interface BackdropCardLayout {
  /** Outer card width. */
  width: number
  /** Outer card height, with fixed two-line title and signature slots. */
  height: number
  /** Inner padding on every side. */
  padding: number
  /** One- or two-line, ellipsized pathogen name. */
  titleLines: string[]
  /** Ellipsized priority and gene/drug-class breadth line. */
  breadthLine: string
  /** Ellipsized plasmid spreadability line. */
  plasmidLine: string
  /** Up to two lines containing at most three signature genes. */
  signatureLines: string[]
}

/** Measured decoration and conservative collision bounds for one landmark. */
export interface BackdropLandmarkDecoration {
  /** Compact title/subtitle and field-card union width in world units. */
  width: number
  /** Compact title/subtitle and field-card union height in world units. */
  height: number
  /** Ellipsized one-line compact subtitle. */
  subtitle: string
  /** Subtitle font size in world units, proportional to the title font size. */
  subtitleFontSize: number
  /**
   * Graph-key-coloured subtitle pieces (segments and separators) with widths measured in
   * world units once at placement, so pan and zoom frames paint without measuring text.
   * Empty when the subtitle was truncated, which paints it in plain ink instead.
   */
  subtitleParts: ReadonlyArray<BackdropSubtitlePart>
  /** Title centre offset from the landmark label centre, in world units. */
  compactTitleY: number
  /** Subtitle centre offset from the landmark label centre, in world units. */
  compactSubtitleY: number
  /** Measured field-card layout. */
  card: BackdropCardLayout
}

/** One measured piece of the coloured subtitle. */
export interface BackdropSubtitlePart {
  /** Text painted for this piece. */
  text: string
  /** Fill colour; `null` uses the theme ink (separators). */
  color: string | null
  /** Width in world units at the decoration's subtitle font size. */
  width: number
}

function truncateText(
  text: string,
  maxWidth: number,
  fontSize: number,
  measure: (text: string, fontSize: number) => number,
): string {
  if (measure(text, fontSize) <= maxWidth) {
    return text
  }
  const ellipsis = '…'
  let low = 0
  let high = text.length
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    const candidate = `${text.slice(0, middle).trimEnd()}${ellipsis}`
    if (measure(candidate, fontSize) <= maxWidth) {
      low = middle
    } else {
      high = middle - 1
    }
  }
  return low === 0 ? ellipsis : `${text.slice(0, low).trimEnd()}${ellipsis}`
}

function wrapText(
  text: string,
  maxWidth: number,
  maxLines: number,
  fontSize: number,
  measure: (text: string, fontSize: number) => number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) {
    return ['']
  }
  const lines: string[] = []
  let line = ''
  let index = 0
  while (index < words.length && lines.length < maxLines) {
    const word = words[index]
    const candidate = line === '' ? word : `${line} ${word}`
    if (measure(candidate, fontSize) <= maxWidth) {
      line = candidate
      index += 1
      continue
    }
    if (line !== '') {
      lines.push(line)
      line = ''
      continue
    }
    line = truncateText(word, maxWidth, fontSize, measure)
    index += 1
  }
  if (line !== '' && lines.length < maxLines) {
    lines.push(line)
  }
  if (index < words.length && lines.length > 0) {
    const last = lines.length - 1
    const remaining = [lines[last], ...words.slice(index)].join(' ')
    lines[last] = truncateText(remaining, maxWidth, fontSize, measure)
  }
  return lines.slice(0, maxLines)
}

/**
 * Measures a structured Resistome Field Card. Names wrap to at most two lines, signature
 * genes wrap to at most two lines, and all other lines are ellipsized to the inner width.
 * Fixed title/signature slots keep collision bounds stable when filters change the text.
 */
export function layoutResistomeFieldCard(
  landmark: Pick<BackdropLandmark, 'name' | 'resistome'>,
  measure: (text: string, fontSize: number) => number = estimateLabelWidth,
): BackdropCardLayout {
  const innerWidth = BACKDROP_CARD_WORLD_WIDTH - CARD_PADDING * 2
  const subtitle = formatResistomeSubtitle(landmark.resistome)
  const breadthLine = subtitle.split(' · ').slice(0, -1).join(' · ')
  return {
    width: BACKDROP_CARD_WORLD_WIDTH,
    height:
      CARD_PADDING * 2 +
      CARD_TITLE_MAX_LINES * CARD_TITLE_LINE_HEIGHT +
      CARD_SECTION_GAP +
      CARD_BODY_LINE_HEIGHT +
      CARD_SECTION_GAP +
      CARD_BODY_LINE_HEIGHT +
      CARD_SECTION_GAP +
      CARD_SIGNATURE_MAX_LINES * CARD_BODY_LINE_HEIGHT,
    padding: CARD_PADDING,
    titleLines: wrapText(
      landmark.name,
      innerWidth,
      CARD_TITLE_MAX_LINES,
      BACKDROP_CARD_TITLE_FONT_SIZE,
      measure,
    ),
    breadthLine: truncateText(
      breadthLine || 'CARD resistome',
      innerWidth,
      BACKDROP_CARD_BODY_FONT_SIZE,
      measure,
    ),
    plasmidLine: truncateText(
      formatPlasmidLine(landmark.resistome),
      innerWidth,
      BACKDROP_CARD_BODY_FONT_SIZE,
      measure,
    ),
    signatureLines: wrapText(
      formatSignatureGenes(landmark.resistome),
      innerWidth,
      CARD_SIGNATURE_MAX_LINES,
      BACKDROP_CARD_BODY_FONT_SIZE,
      measure,
    ),
  }
}

/**
 * Measures both semantic representations of a landmark and returns their conservative
 * union for radial collision avoidance. The same decoration is used by the canvas painter,
 * keeping the measured card and compact label in registration with their collision box.
 */
export function decorateBackdropLandmark(
  landmark: BackdropLandmark,
  measure: (text: string, fontSize: number) => number,
  fontSize: number = BACKDROP_WORLD_FONT_SIZE,
): BackdropLandmarkDecoration {
  // The subtitle keeps its proportion to the title when sparse maps enlarge the title.
  const subtitleScale = fontSize / BACKDROP_WORLD_FONT_SIZE
  const subtitleFontSize = BACKDROP_SUBTITLE_FONT_SIZE * subtitleScale
  const titleHeight = fontSize * BACKDROP_LABEL_HEIGHT_RATIO
  const subtitleHeight = subtitleFontSize * BACKDROP_LABEL_HEIGHT_RATIO
  const compactHeight = titleHeight + COMPACT_SUBTITLE_GAP * subtitleScale + subtitleHeight
  const subtitle = truncateText(
    formatResistomeSubtitle(landmark.resistome),
    BACKDROP_COMPACT_SUBTITLE_MAX_WIDTH * subtitleScale,
    subtitleFontSize,
    measure,
  )
  const compactWidth = Math.max(
    measure(landmark.name, fontSize),
    measure(subtitle, subtitleFontSize),
  )
  const card = layoutResistomeFieldCard(landmark, measure)
  const width = Math.max(compactWidth, card.width)
  const height = Math.max(compactHeight, card.height)
  const segments = formatResistomeSubtitleSegments(landmark.resistome)
  const subtitleParts: BackdropSubtitlePart[] = []
  // A truncated subtitle no longer matches its segments; it is painted in plain ink.
  if (segments.length > 0 && subtitle === formatResistomeSubtitle(landmark.resistome)) {
    segments.forEach((segment, index) => {
      if (index > 0) {
        subtitleParts.push({
          text: BACKDROP_SUBTITLE_SEPARATOR,
          color: null,
          width: measure(BACKDROP_SUBTITLE_SEPARATOR, subtitleFontSize),
        })
      }
      subtitleParts.push({
        text: segment.text,
        color: segment.color,
        width: measure(segment.text, subtitleFontSize),
      })
    })
  }
  return {
    width,
    height,
    subtitle,
    subtitleFontSize,
    subtitleParts,
    compactTitleY: -compactHeight / 2 + titleHeight / 2,
    compactSubtitleY: compactHeight / 2 - subtitleHeight / 2,
    card,
  }
}

/** A placed pathogen name with optional measured resistome decoration. */
export interface BackdropPaintName {
  /** Landmark node id. */
  id: string
  /** Legacy title text (normally the landmark name). */
  text: string
  /** Label centre in world units. */
  x: number
  /** Label centre in world units. */
  y: number
  /** Mural title font size in world units. */
  fontSize: number
  /** Legibility alpha fixed during placement. */
  alpha: number
  /** Latest landmark metadata, when resistome rendering is enabled. */
  landmark?: BackdropLandmark
  /** Measured semantic-zoom decoration. */
  decoration?: BackdropLandmarkDecoration
  /** Whether the pinned ring leaves enough angular space for a field card. */
  ampleAngularSpace?: boolean
}

/** Canvas values required by {@link paintPathogenBackdrop}. */
export interface PathogenBackdropPaintContext {
  /** Backdrop 2D context, already scaled by device pixel ratio. */
  ctx: CanvasRenderingContext2D
  /** Current viewport and canvas dimensions. */
  viewport: BackdropViewport
  /** Theme-aware foreground ink. */
  ink: string
  /** Theme-aware canvas background used for halos and translucent cards. */
  background: string
  /** Placed pathogen labels. */
  names: ReadonlyArray<BackdropPaintName>
  /** Fade-in multiplier shared by newly placed labels. */
  namesOpacity: number
}

function paintHaloedText(
  context: PathogenBackdropPaintContext,
  text: string,
  x: number,
  y: number,
  fontSize: number,
  alpha: number,
): void {
  const { ctx } = context
  ctx.font = `600 ${fontSize}px sans-serif`
  ctx.globalAlpha = alpha
  ctx.strokeStyle = context.background
  ctx.lineWidth = Math.max(3, fontSize * 0.18)
  ctx.strokeText(text, x, y)
  ctx.fillStyle = context.ink
  ctx.fillText(text, x, y)
}

/**
 * Paints the subtitle as graph-key-coloured segments separated by ink separators,
 * centred on `x`. Uses the widths measured at placement scaled to screen pixels, so no
 * text is measured during pan and zoom. Falls back to plain ink when there are no parts.
 */
function paintSubtitle(
  context: PathogenBackdropPaintContext,
  decoration: BackdropLandmarkDecoration,
  x: number,
  y: number,
  cssZoom: number,
  alpha: number,
): void {
  const fontSize = decoration.subtitleFontSize * cssZoom
  const parts = decoration.subtitleParts
  // Subtitles are painted at full colour strength once settled: cancel the title's ink
  // opacity so graph-key colours read as brightly as the nodes, while keeping the
  // fade-in and far-zoom fade multipliers intact.
  const paintAlpha = Math.min(1, alpha / BACKDROP_INK_OPACITY)
  if (parts.length === 0) {
    paintHaloedText(context, decoration.subtitle, x, y, fontSize, paintAlpha)
    return
  }

  const { ctx } = context
  const total = parts.reduce((sum, part) => sum + part.width, 0) * cssZoom
  ctx.font = `600 ${fontSize}px sans-serif`
  ctx.textAlign = 'left'
  ctx.globalAlpha = paintAlpha
  ctx.strokeStyle = context.background
  ctx.lineWidth = Math.max(3, fontSize * 0.18)
  // Halos first, so a later piece's halo never covers an earlier piece's fill.
  let left = x - total / 2
  for (const part of parts) {
    ctx.strokeText(part.text, left, y)
    left += part.width * cssZoom
  }
  left = x - total / 2
  for (const part of parts) {
    ctx.fillStyle = part.color ?? context.ink
    ctx.fillText(part.text, left, y)
    left += part.width * cssZoom
  }
  ctx.textAlign = 'center'
}

/**
 * Paints every pathogen landmark as a haloed title and, when CARD resistome data is
 * available, a crisp one-line subtitle. The compact label style is kept at every zoom
 * level so names never switch into a larger field card.
 * This is the compatibility entry point used by the ordered `graph/backdrop` layer pipeline.
 */
export function paintPathogenBackdrop(context: PathogenBackdropPaintContext): void {
  const { ctx, viewport, names, namesOpacity } = context
  const baseAlpha = backdropInkAlpha(viewport) * BACKDROP_INK_OPACITY * namesOpacity
  if (names.length === 0 || baseAlpha <= 0) {
    return
  }

  const cssZoom = viewport.zoom / viewport.devicePixelRatio
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  for (const name of names) {
    const titleFontSize = name.fontSize * cssZoom
    if (titleFontSize < 4) {
      continue
    }
    const alpha = baseAlpha * name.alpha
    const landmark = name.landmark
    if (landmark?.resistome?.hasResistomeData !== true) {
      const centre = layoutToClientPosition(name.x, name.y, viewport)
      paintHaloedText(context, name.text, centre.x, centre.y, titleFontSize, alpha)
      continue
    }
    const decoration =
      name.decoration ?? decorateBackdropLandmark(landmark, estimateLabelWidth, name.fontSize)

    const title = layoutToClientPosition(
      name.x,
      name.y + decoration.compactTitleY,
      viewport,
    )
    paintHaloedText(context, landmark.name, title.x, title.y, titleFontSize, alpha)
    const subtitle = layoutToClientPosition(
      name.x,
      name.y + decoration.compactSubtitleY,
      viewport,
    )
    paintSubtitle(context, decoration, subtitle.x, subtitle.y, cssZoom, alpha)
  }
  ctx.globalAlpha = 1
}
