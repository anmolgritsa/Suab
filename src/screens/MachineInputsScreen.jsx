import BrandLogo from '../components/BrandLogo.jsx'
import LanguageDropdown from '../components/LanguageDropdown.jsx'

import {
  ArrowLeftIcon,
  BadgeIcon,
  ClipboardIcon,
  FactoryIcon,
  PackageIcon,
  WrenchIcon,
} from '../components/icons.jsx'

import { useI18n } from '../i18n.jsx'
import '../styles/machineInputsScreen.css'

// Each material gets its own colour so workers can tell cards apart at a glance
const ROW_STYLES = [
  { Icon: PackageIcon, color: 'raw' },
  { Icon: FactoryIcon, color: 'machine' },
  { Icon: WrenchIcon, color: 'job' },
]

export default function MachineInputsScreen({ assignment, onBack }) {
  const { t } = useI18n()

  const materials = (assignment?.raw_materials ?? []).map(
    (material, index) => ({
      id: material.id ?? index,
      ...ROW_STYLES[index % ROW_STYLES.length],
      name: material.material_name,
      grade: material.grade,
      spec: material.specification,
    }),
  )

  return (
    <div className="home detail">
      <header className="home__topbar">
        <BrandLogo />
        <LanguageDropdown />
      </header>

      <div className="detail__main">
        <button
          type="button"
          className="back-button detail__back"
          aria-label={t('backToAllotment')}
          onClick={onBack}
        >
          <ArrowLeftIcon size={24} />
        </button>

        <div className="detail__body inputs__body">
          <h1 className="screen__title inputs__title">
            {t('machineInputsTitle')}
          </h1>

          <p className="screen__subtitle inputs__subtitle">
            {t('machineInputsSub')}
          </p>

          {materials.length === 0 ? (
            <p className="inputs__empty">{t('inputsEmpty')}</p>
          ) : (
            <div className="inputs__list">
              {materials.map(
                ({ id, Icon, name, grade, spec, color }, index) => (
                  <article
                    className={`inputs__card inputs__card--${color}`}
                    key={id}
                  >
                    {/* Top: big icon + material name */}
                    <div className="inputs__card-heading">
                      <span className="inputs__icon" aria-hidden="true">
                        <Icon size={32} />
                      </span>

                      <div className="inputs__card-title">
                        <span className="inputs__number">
                          {t('materialLabel')} {index + 1}
                        </span>
                        <h2>{name || '—'}</h2>
                      </div>
                    </div>

                    {/* Bottom: the two values that matter, shown big */}
                    <div className="inputs__details">
                      <div className="inputs__detail">
                        <span className="inputs__label">
                          <BadgeIcon size={20} />
                          {t('gradeLabel')}
                        </span>
                        <strong className="inputs__value">
                          {grade || '—'}
                        </strong>
                      </div>

                      <div className="inputs__detail">
                        <span className="inputs__label">
                          <ClipboardIcon size={20} />
                          {t('specLabel')}
                        </span>
                        <strong className="inputs__value">
                          {spec || '—'}
                        </strong>
                      </div>
                    </div>
                  </article>
                ),
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
