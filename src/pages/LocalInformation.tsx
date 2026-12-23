import { Link, Navigate, useParams } from "react-router-dom";
import { publicContact, publicInformation } from "../lib/publicInformation";

export function LocalInformation() {
  const { pageId } = useParams();
  const page = publicInformation.find((item) => item.path === `/${pageId}`);
  if (!page) return <Navigate to="/local/settings" replace />;

  return (
    <main className="local-demo-page local-information">
      <Link className="local-information-back" to="/local/settings">
        ← You
      </Link>
      <header className="local-demo-section-heading">
        <p className="eyebrow">INFORMATION &amp; SUPPORT</p>
        <h1>{page.title}</h1>
      </header>
      <aside
        className="local-demo-panel local-information-draft"
        aria-label="Draft status"
      >
        <strong>Draft information</strong>
        <p>
          Contact and policy details still need verification before release.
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
      <p>
        <a href={`mailto:${publicContact.email}`}>{publicContact.email}</a>
      </p>
    </main>
  );
}
