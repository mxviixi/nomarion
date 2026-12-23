import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { BrandMark } from "../components/BrandMark";
import { PublicInformationLinks } from "../components/PublicInformationLinks";
import { ThemeToggle } from "../components/ThemeToggle";
import {
  publicContact,
  type PublicInformation,
} from "../lib/publicInformation";

export function PublicInformationPage({ page }: { page: PublicInformation }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const previousTitle = document.title;
    document.title = `${page.title} · Nomarion`;
    heading.current?.focus();
    return () => {
      document.title = previousTitle;
    };
  }, [page]);
  return (
    <div className="public-information-page">
      <header className="public-information-header">
        <Link to="/" className="public-information-brand">
          <BrandMark />
          <span>Nomarion</span>
        </Link>
        <ThemeToggle />
      </header>
      <PublicInformationLinks />
      <main id="public-information-content">
        <p className="eyebrow">INFORMATION & SUPPORT</p>
        <h1 ref={heading} tabIndex={-1}>
          {page.title}
        </h1>
        <aside className="public-information-draft" aria-label="Draft status">
          <strong>Draft — placeholders awaiting verification</strong>
          <p>
            Operator: {publicContact.operator}. Support/privacy:{" "}
            {publicContact.email}. These are placeholder details. Legal review,
            contact verification, release countries and an effective date are
            pending.
          </p>
        </aside>
        {page.sections.map((section) => (
          <section key={section.title}>
            <h2>{section.title}</h2>
            {section.paragraphs.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
            {section.steps && (
              <ol>
                {section.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            )}
          </section>
        ))}
        <footer>
          <p>
            Support/privacy contact (unverified placeholder):{" "}
            <a href={`mailto:${publicContact.email}`}>{publicContact.email}</a>
          </p>
          <Link to="/account">Open Account & households</Link>
        </footer>
      </main>
    </div>
  );
}
