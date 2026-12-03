
/**
 * ProductDimensionsScreen.jsx — "Product Dimensions".
 *
 * Displays the finished product diagram, dimensions and live date/time.
 */

import { useEffect, useState } from 'react'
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

/** Split dimension into number and unit. */
function formatDimension(dimension) {
  if (!dimension || dimension.dimension_value == null) {
    return { num: '—', unit: '' }
  }

  return {
    num: String(dimension.dimension_value),
    unit: dimension.unit ?? '',
  }
}

const normalize = (value) =>
  (value ?? '').toString().trim().toLowerCase()

const DIMENSIONS = [
  {
    key: 'length',
    labelKey: 'lengthLabel',
    names: ['length'],
    x: 20.47,
    y: 62.46,
  },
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
 * Find dimension by exact name first, then partial match.
 */
function findDimension(dimensions, names) {
  for (const name of names) {
    const exact = dimensions.find(
      (d) => normalize(d.dimension_name) === name
    )

    if (exact) return exact
  }

  for (const name of names) {
    const partial = dimensions.find((d) => {
      const candidate = normalize(d.dimension_name)

      return (
        candidate !== '' &&
        (candidate.includes(name) || name.includes(candidate))
      )
    })

    if (partial) return partial
  }

  return null
}

export default function ProductDimensionsScreen({
  assignment,
  onBack,
}) {
  const { lang, t } = useI18n()

  // Live date and time — same as AttendanceScreen
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const id = setInterval(() => {
      setNow(new Date())
    }, 15000)

    return () => clearInterval(id)
  }, [])

  const dateLabel = now.toLocaleDateString(lang, {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
  })

  const timeLabel = now.toLocaleTimeString(lang, {
    hour: 'numeric',
    minute: '2-digit',
  })

  // Finished product from Assignments API
  const product = assignment?.finished_products?.[0] ?? null
  const dimensions = product?.dimensions ?? []

  // Resolve dimension readouts
  const readouts = DIMENSIONS.map(
    ({ key, labelKey, names, x, y }) => ({
      key,
      x,
      y,
      label: t(labelKey),
      Icon: DIMENSION_ICONS[key],
      ...formatDimension(findDimension(dimensions, names)),
    })
  )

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
          <h1 className="pd__title">
            {t('productDimensionsTitle')}
          </h1>

          <p className="pd__subtitle">
            {t('productDimensionsSub')}
          </p>

          {/* Live date and time */}
          <p className="att__distance">
            {dateLabel} · {timeLabel}
          </p>

          {/* Dimension diagram */}
          <section
            className="pd-diagram"
            aria-label={t('allotFinishedProduct')}
          >
            <div className="pd-diagram__stage">
              <div
                className="pd-diagram__canvas"
                style={{
                  backgroundImage: `url(${diagramUrl})`,
                }}
              >
                {readouts.map(
                  ({ key, x, y, num, unit }) => (
                    <span
                      key={key}
                      className="pd-callout"
                      style={{
                        left: `${x}%`,
                        top: `${y}%`,
                      }}
                    >
                      {num}
                      {unit ? (
                        <span className="pd-callout__unit">
                          {' '}{unit}
                        </span>
                      ) : null}
                    </span>
                  )
                )}
              </div>
            </div>
          </section>

          {/* Dimension list */}
          <section
            className="pd-dims"
            aria-label={t('productDimensionsTitle')}
          >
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
              {readouts.map(
                ({ key, label, Icon, num, unit }) => (
                  <div
                    key={key}
                    className="pd-dims__item"
                  >
                    <span
                      className="pd-dims__icon"
                      aria-hidden="true"
                    >
                      <Icon size={17} />
                    </span>

                    <dt className="pd-dims__label">
                      {label}
                    </dt>

                    <dd className="pd-dims__value">
                      <span className="pd-dims__num">
                        {num}
                      </span>

                      {unit ? (
                        <span className="pd-dims__unit">
                          {' '}{unit}
                        </span>
                      ) : null}
                    </dd>
                  </div>
                )
              )}
            </dl>
          </section>
        </div>
      </div>
    </div>
  )
}
