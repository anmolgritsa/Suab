/**
 * ProductDimensionsScreen.jsx — "Product Dimensions".
 *
 * Redesigned 2026-12-01 (v2) around the pipe-section diagram graphic
 * (src/assets/product-dimensions-diagram.png, 337×321). The layout uses
 * the FULL screen: the title sits at the top, the diagram stage stretches
 * over the space in between, and the graphic is contain-fitted at its
 * natural aspect ratio inside it (the .pd-diagram__canvas), as large as
 * the stage allows and centred — the artwork itself is never altered.
 *
 * The values fetched from the Assignments API (shared App state, fetched
 * after check-in) appear in TWO places. (1) On the diagram itself: the
 * artwork's three blank label boxes are filled with ONLY the dimension
 * value (e.g. "6000 mm" — no labels; the labelled list carries the
 * names). Each box's centre was measured from the PNG and the box↔value
 * mapping follows the artwork's leader lines: the top-right box points at
 * the end face (diameter), the mid-left box sits in the axis-parallel
 * dimension line (length), the bottom-right box points at the wall rim at
 * the end face's bottom (thickness). (2) As a VERTICAL LIST under the
 * diagram — Length, Diameter and Thickness, one row each with an icon,
 * the label and the value from the assignment's
 * finished_products[0].dimensions[] (dimension names are free-form
 * supervisor input, so matching is exact-first then substring-based,
 * case-insensitive). The list header repeats the product name + grade so
 * the numbers always carry their context. The whole content group (title
 * + diagram + list) is centred vertically in the screen. Missing API
 * values fall back to an em dash — the screen always shows the diagram
 * and the list, never a blank panel.
 *
 * Styles live in the .pd block of src/styles/screens.css.
 */

import BrandLogo from '../components/BrandLogo.jsx'
import LanguageDropdown from '../components/LanguageDropdown.jsx'
import {
  ArrowLeftIcon,
  DiameterIcon,
  LengthIcon,
  ThicknessIcon,
} from '../components/icons.jsx'
import { useI18n } from '../i18n.jsx'
import diagramUrl from '../assets/product-dimensions-diagram.png'

/** Split "6000 mm" into { num: '6000', unit: 'mm' }; '—' when missing. */
function formatDimension(dimension) {
  if (!dimension || dimension.dimension_value == null) {
    return { num: '—', unit: '' }
  }
  return {
    num: String(dimension.dimension_value),
    unit: dimension.unit ?? '',
  }
}

const normalize = (value) => (value ?? '').toString().trim().toLowerCase()

/**
 * The three dimensions: every accepted spelling plus WHERE the artwork's
 * blank label box sits — the box centre as a percentage of the 337×321
 * canvas, measured from the PNG (box0 x228..328 y20..47, box1 x20..118
 * y187..214, box2 x192..301 y275..303). The box↔dimension mapping follows
 * the artwork's leader lines: the top-right box's leader drops onto the
 * end face (diameter), the mid-left box is embedded in the long
 * axis-parallel dimension line (length), and the bottom-right box's
 * leader points at the wall rim at the end face's bottom (thickness).
 */
const DIMENSIONS = [
  { key: 'length', labelKey: 'lengthLabel', names: ['length'], x: 20.47, y: 62.46 },
  {
    key: 'diameter',
    labelKey: 'diameterLabel',
    names: ['diameter', 'outer diameter', 'outer_diameter', 'dia', 'od'],
    x: 82.49,
    y: 10.44,
  },
  {
    key: 'thickness',
    labelKey: 'thicknessLabel',
    names: ['thickness', 'wall thickness', 'wall_thickness', 'thk'],
    x: 73.15,
    y: 90.03,
  },
]

const DIMENSION_ICONS = {
  length: LengthIcon,
  diameter: DiameterIcon,
  thickness: ThicknessIcon,
}

/**
 * Find a dimension by any of its accepted names. Dimension names are
 * typed free-form by the supervisor, so an exact match is tried first
 * and a substring match (either direction) second — "Wall thickness"
 * still resolves to the thickness readout.
 */
function findDimension(dimensions, names) {
  for (const name of names) {
    const exact = dimensions.find((d) => normalize(d.dimension_name) === name)
    if (exact) return exact
  }
  for (const name of names) {
    const partial = dimensions.find((d) => {
      const candidate = normalize(d.dimension_name)
      return candidate !== '' && (candidate.includes(name) || name.includes(candidate))
    })
    if (partial) return partial
  }
  return null
}

export default function ProductDimensionsScreen({ assignment, onBack }) {
  const { t } = useI18n()

  // The finished product record from the Assignments API (first entry).
  const product = assignment?.finished_products?.[0] ?? null
  const dimensions = product?.dimensions ?? []

  // The three readouts — resolved from the API once, then used BOTH for
  // the on-diagram callouts (x/y = the artwork's blank box centres) and
  // for the labelled list under the diagram.
  const readouts = DIMENSIONS.map(({ key, labelKey, names, x, y }) => ({
    key,
    x,
    y,
    label: t(labelKey),
    Icon: DIMENSION_ICONS[key],
    ...formatDimension(findDimension(dimensions, names)),
  }))

  return (
    <div className="home detail pd-screen">
      <header className="home__topbar">
        <BrandLogo height={30} />
        <LanguageDropdown />
      </header>

      <div className="detail__main">
        <button
          type="button"
          className="back-button detail__back"
          aria-label={t('backToAllotment')}
          onClick={onBack}
        >
          <ArrowLeftIcon size={20} />
        </button>

        {/* Centred content block */}
        <div className="detail__body pd">
          <h1 className="pd__title">{t('productDimensionsTitle')}</h1>
          <p className="pd__subtitle">{t('productDimensionsSub')}</p>

          {/* Dimension diagram — the stage fills the screen between the
              title and the bottom readout strip; the canvas inside
              contain-fits the graphic at its natural aspect ratio. The
              artwork's blank label boxes are filled with ONLY the API
              dimension values, each chip centred on its measured box. */}
          <section
            className="pd-diagram"
            aria-label={t('allotFinishedProduct')}
          >
            <div className="pd-diagram__stage">
              <div
                className="pd-diagram__canvas"
                style={{ backgroundImage: `url(${diagramUrl})` }}
              >
                {readouts.map(({ key, x, y, num, unit }) => (
                  <span
                    key={key}
                    className="pd-callout"
                    style={{ left: `${x}%`, top: `${y}%` }}
                  >
                    {num}
                    {unit ? (
                      <span className="pd-callout__unit"> {unit}</span>
                    ) : null}
                  </span>
                ))}
              </div>
            </div>
          </section>

          {/* Dimension list — the API-fetched values as a vertical list:
              one row per dimension (icon + label + value), under a header
              line carrying the product name + grade from the API. */}
          <section className="pd-dims" aria-label={t('productDimensionsTitle')}>
            <div className="pd-dims__head">
              <span className="pd-dims__product">
                {product?.product_name ?? '—'}
              </span>
              {product?.grade ? (
                <span className="pd-dims__grade">
                  {t('gradeLabel')} {product.grade}
                </span>
              ) : null}
            </div>
            <dl className="pd-dims__list">
              {readouts.map(({ key, label, Icon, num, unit }) => (
                <div key={key} className="pd-dims__item">
                  <span className="pd-dims__icon" aria-hidden="true">
                    <Icon size={17} />
                  </span>
                  <dt className="pd-dims__label">{label}</dt>
                  <dd className="pd-dims__value">
                    <span className="pd-dims__num">{num}</span>
                    {unit ? (
                      <span className="pd-dims__unit"> {unit}</span>
                    ) : null}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </div>
    </div>
  )
}
