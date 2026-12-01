/**
 * ProductDimensionsScreen.jsx — "Product Dimensions".
 *
 * Redesigned 2026-12-01 — the screen is now built around the product
 * dimension diagram graphic (src/assets/product-dimensions-diagram.png).
 * The layout uses the FULL screen: the title sits at the top and the
 * diagram stage stretches over every remaining pixel of the viewport;
 * inside it the graphic is contain-fitted at its natural 923×478 aspect
 * ratio (the .pd-diagram__canvas), as large as the stage allows. The
 * values fetched from the Assignments API (shared App state, fetched
 * after check-in) are overlaid in the graphic's empty spaces:
 *   - top-right white space  → legend: finished product name + grade
 *   - left-middle lavender box  → Width
 *   - right-middle lavender box → Thickness
 *   - bottom-right lavender box → Coil weight
 * The overlay geometry is percentages of the 923×478 artwork (the boxes
 * were measured off the asset), so the text stays glued to the empty
 * boxes at any card width. Missing API values fall back to an em dash —
 * the screen always shows the diagram, never a blank panel.
 *
 * Styles live in the .pd block of src/styles/screens.css.
 */

import BrandLogo from '../components/BrandLogo.jsx'
import LanguageDropdown from '../components/LanguageDropdown.jsx'
import { ChevronLeftIcon } from '../components/icons.jsx'
import { useI18n } from '../i18n.jsx'
import diagramUrl from '../assets/product-dimensions-diagram.png'

/** "1250 mm" from { dimension_value: 1250, unit: 'mm' }; '—' when missing. */
function formatDimension(dimension) {
  if (!dimension || dimension.dimension_value == null) return '—'
  return `${dimension.dimension_value} ${dimension.unit ?? ''}`.trim()
}

export default function ProductDimensionsScreen({ assignment, onBack }) {
  const { t } = useI18n()

  // The finished product record from the Assignments API (first entry).
  const product = assignment?.finished_products?.[0] ?? null
  const dimensions = product?.dimensions ?? []
  const findDimension = (name) =>
    dimensions.find((dimension) => dimension.dimension_name === name)

  // The three empty label boxes baked into the diagram artwork, as
  // percentages of its 923×478 canvas (measured pixel bounds of each
  // box's fill): left-middle, right-middle, bottom-right.
  const callouts = [
    {
      key: 'width',
      modifier: 'width',
      label: t('widthLabel'),
      value: formatDimension(findDimension('width')),
    },
    {
      key: 'thickness',
      modifier: 'thickness',
      label: t('thicknessLabel'),
      value: formatDimension(findDimension('thickness')),
    },
    {
      key: 'weight',
      modifier: 'weight',
      label: t('coilWeightLabel'),
      value: formatDimension(findDimension('coil_weight')),
    },
  ]

  return (
    <div className="home detail pd-screen">
      <header className="home__topbar">
        <BrandLogo height={30} />
        <LanguageDropdown />
      </header>

      <div className="detail__main">
        <button
          type="button"
          className="pd-back"
          aria-label={t('backToAllotment')}
          onClick={onBack}
        >
          <ChevronLeftIcon size={22} />
        </button>

        {/* Centred content block */}
        <div className="detail__body pd">
          <h1 className="pd__title">{t('productDimensionsTitle')}</h1>
          <p className="pd__subtitle">{t('productDimensionsSub')}</p>

          {/* Dimension diagram — the stage fills every pixel of the screen
              below the title; the canvas inside contain-fits the graphic
              at its natural aspect ratio and carries the API-fetched text
              in the artwork's empty spaces. */}
          <section
            className="pd-diagram"
            aria-label={t('allotFinishedProduct')}
          >
            <div className="pd-diagram__stage">
              <div
                className="pd-diagram__canvas"
                style={{ backgroundImage: `url(${diagramUrl})` }}
              >
              {/* Legend in the graphic's empty top-right white space */}
              <div className="pd-diagram__legend">
                <span className="pd-diagram__legend-label">
                  {t('allotFinishedProduct')}
                </span>
                <span className="pd-diagram__legend-name">
                  {product?.product_name ?? '—'}
                </span>
                <span className="pd-diagram__legend-grade">
                  <span className="pd-diagram__legend-grade-label">
                    {t('gradeLabel')}
                  </span>
                  <span className="pd-diagram__legend-grade-value">
                    {product?.grade ?? '—'}
                  </span>
                </span>
              </div>

              {/* Dimension callouts in the graphic's empty lavender boxes */}
              {callouts.map(({ key, modifier, label, value }) => (
                <div
                  key={key}
                  className={`pd-diagram__callout pd-diagram__callout--${modifier}`}
                >
                  <span className="pd-diagram__callout-label">{label}</span>
                  <span className="pd-diagram__callout-value">{value}</span>
                </div>
              ))}
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
