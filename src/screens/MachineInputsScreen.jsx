/**
 * MachineInputsScreen.jsx — "Machine Inputs".
 *
 * Opens when the worker taps the Machine No. card on the Machine
 * Allotment screen. Lists the raw materials loaded into the allotted
 * machine as a clean read-only table — one row per material with its
 * grade and specification under clear column headings (soft header row,
 * hairline dividers, zebra striping) — deliberately text-light for the
 * shop floor.
 *
 * The materials come from the live Assignments API record shared by App
 * state (assignment.raw_materials) — no static demo data. Reuses the
 * app's header (logo + language) and back-button pattern; the table is
 * styled by the scoped .inputs__table* rules in screens.css.
 */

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

// Row badges cycle through the allotment palette (icon + colour per row).
const ROW_STYLES = [
  { Icon: PackageIcon, color: 'raw' },
  { Icon: FactoryIcon, color: 'machine' },
  { Icon: WrenchIcon, color: 'job' },
]

export default function MachineInputsScreen({ assignment, onBack }) {
  const { t } = useI18n()

  // The allotted machine's raw materials, straight from the API record.
  const materials = (assignment?.raw_materials ?? []).map((material, index) => ({
    id: material.id ?? index,
    ...ROW_STYLES[index % ROW_STYLES.length],
    name: material.material_name,
    grade: material.grade,
    spec: material.specification,
  }))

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
          <ArrowLeftIcon size={20} />
        </button>

        {/* inputs__body: scoped positioning — see screens.css (.inputs__body). */}
        <div className="detail__body inputs__body">
          <h1 className="screen__title">{t('machineInputsTitle')}</h1>
          <p className="screen__subtitle">{t('machineInputsSub')}</p>

          {/* One row per material: badge + name, then grade and spec.
              A real <table> keeps the columns aligned and screen-reader
              friendly; styling is scoped to .inputs__table*. */}
          {materials.length === 0 ? (
            <p className="screen__subtitle">{t('inputsEmpty')}</p>
          ) : (
            <table className="inputs__table">
              <thead>
                <tr>
                  <th scope="col">
                    <span className="inputs__th">
                      <PackageIcon size={13} />
                      {t('materialLabel')}
                    </span>
                  </th>
                  <th scope="col">
                    <span className="inputs__th">
                      <BadgeIcon size={13} />
                      {t('gradeLabel')}
                    </span>
                  </th>
                  <th scope="col">
                    <span className="inputs__th">
                      <ClipboardIcon size={13} />
                      {t('specLabel')}
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {materials.map(({ id, Icon, name, grade, spec, color }) => (
                  <tr key={id}>
                    <th scope="row" className="inputs__material">
                      <span className="inputs__material-inner">
                        <span
                          className={`inputs__icon inputs__icon--${color}`}
                          aria-hidden="true"
                        >
                          <Icon size={15} />
                        </span>
                        {name}
                      </span>
                    </th>
                    <td>{grade}</td>
                    <td>{spec}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  )
}
