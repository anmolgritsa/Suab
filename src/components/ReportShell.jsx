import BrandLogo from './BrandLogo.jsx'
import LanguageDropdown from './LanguageDropdown.jsx'
import { ArrowLeftIcon } from './icons.jsx'
import { useI18n } from '../i18n.jsx'

/** Header + colour theme (amber | blue | green) around a ReportForm.
 *
 * The shell also renders the app's shared back chip (`.back-button
 * .home__back` pill — icon + label, left-aligned under the top bar),
 * exactly like the supervisor screens that share this `.home` shell.
 * It sits here rather than inside ReportForm so it is present in BOTH
 * of the form's states (filling-in and post-submit confirmation), and
 * so the old absolutely-positioned `.report__topbar` chip — hidden by
 * the `rtheme` rules once the logo + language header landed — could be
 * removed for good. */
export default function ReportShell({ theme, children, onBack }) {
  const { t } = useI18n()

  return (
    <div className={`home rtheme rtheme--${theme}`}>
      <header className="home__topbar">
        <BrandLogo />
        <LanguageDropdown />
      </header>

      <button
        type="button"
        className="back-button home__back"
        aria-label={t('backToHome')}
        onClick={onBack}
      >
        <ArrowLeftIcon size={18} aria-hidden="true" />
        <span>{t('backToHome')}</span>
      </button>

      {children}
    </div>
  )
}
