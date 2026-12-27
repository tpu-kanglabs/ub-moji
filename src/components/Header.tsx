import { faCheck, faLanguage } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import logoSrc from "@/assets/logo.png";
import { Button } from "@/components/ui/button";
import { type Locale, resolveLocale, t } from "@/lib/i18n";
import { buildLocalePath, buildSectionIndexPath } from "@/lib/routes";

type HeaderProps = {
  basePath?: string;
  locale: Locale;
  pathname: string;
};

// Each language is always shown in its own language so visitors can find it.
const languageNames: { locale: Locale; label: string }[] = [
  { locale: "en", label: "English" },
  { locale: "ja", label: "日本語" },
];

export default function Header({
  basePath = "/",
  locale,
  pathname,
}: HeaderProps) {
  const currentLocale = resolveLocale(locale);
  const homeHref = buildLocalePath("/", currentLocale, basePath);
  const newsHref = buildSectionIndexPath("news", currentLocale, basePath);
  const papersHref = buildSectionIndexPath("papers", currentLocale, basePath);

  return (
    <header
      data-testid="site-header"
      className="sticky top-0 z-50 border-b border-border/60 bg-background/80 backdrop-blur motion-reduce:transition-none"
    >
      <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-3 px-4 py-3">
        <a
          href={homeHref}
          aria-label={t(currentLocale, "siteName")}
          className="flex items-center gap-2 text-sm font-semibold"
        >
          <img
            src={logoSrc.src}
            alt=""
            aria-hidden="true"
            className="size-8 object-contain"
          />
          <span>{t(currentLocale, "siteName")}</span>
        </a>

        <nav
          className="order-3 flex w-full flex-wrap items-center gap-1 text-sm text-foreground/80 md:order-none md:ml-6 md:w-auto"
          aria-label="Primary"
        >
          <a
            className="rounded px-2 py-1 hover:text-foreground"
            href={homeHref}
          >
            {t(currentLocale, "navHome")}
          </a>
          <a
            className="rounded px-2 py-1 hover:text-foreground"
            href={newsHref}
          >
            {t(currentLocale, "navNews")}
          </a>
          <a
            className="rounded px-2 py-1 hover:text-foreground"
            href={papersHref}
          >
            {t(currentLocale, "navPapers")}
          </a>
        </nav>

        <div className="order-2 ml-auto md:order-none">
          <Button
            variant="outline"
            size="icon"
            aria-label={t(currentLocale, "languageLabel")}
            popoverTarget="language-menu"
          >
            <FontAwesomeIcon icon={faLanguage} aria-hidden="true" />
          </Button>
          {/* A native popover, so that the links are always in the HTML and
              open without JavaScript. It sits below the button. */}
          <nav
            id="language-menu"
            popover="auto"
            aria-label={t(currentLocale, "languageLabel")}
            className="fixed inset-auto top-12 right-[max(1rem,calc(50%-31rem))] w-32 rounded-lg bg-popover p-1 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10"
          >
            {languageNames.map(({ locale: language, label }) => (
              <a
                key={language}
                href={buildLocalePath(pathname, language, basePath)}
                hrefLang={language}
                lang={language}
                aria-current={language === currentLocale ? "true" : undefined}
                className="flex items-center justify-between rounded-md px-2 py-1.5 outline-none hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 aria-[current=true]:font-semibold"
              >
                {label}
                {language === currentLocale && (
                  <FontAwesomeIcon
                    icon={faCheck}
                    aria-hidden="true"
                    className="size-3"
                  />
                )}
              </a>
            ))}
          </nav>
        </div>
      </div>
    </header>
  );
}
