const fs = require("fs");
const path = require("path");

const MIN_GCLID_LENGTH = 15;
const ACCOUNT_CODE = "BDANTETA0023";
const DEFAULT_HEAD_TEXT = "Melhores Casinos Online 2026";
const DEFAULT_HEAD_PARAGRAPH = "Ofertas verificadas, levantamentos rápidos.";

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function stripTrailingSlash(value) {
  return String(value || "").replace(/\/+$/, "");
}

function resolveLogoUrl(logo, baseUrl) {
  if (!logo) return "";
  if (logo.startsWith("https://") || logo.startsWith("http://")) return logo;
  if (logo.startsWith("/")) return `${baseUrl}${logo}`;
  return `${baseUrl}/files/brands/${encodeURIComponent(logo)}`;
}

function formatHeadText(text) {
  return String(text || DEFAULT_HEAD_TEXT)
    .split(/(casinos|apostas)/i)
    .map((part, idx) =>
      idx % 2 === 1
        ? `<span class="accent">${escapeHtml(part)}</span>`
        : escapeHtml(part),
    )
    .join("");
}

function buildPartnerHref(rawUrl, gclid) {
  const url = String(rawUrl || "#").replace(/\{AccountCode\}/gi, ACCOUNT_CODE);
  if (!gclid) return url;
  return url.endsWith("=") ? `${url}${encodeURIComponent(gclid)}` : url;
}

async function getJson(url) {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`MTD API returned ${response.status}`);
  }
  return response.json();
}

async function getLandingPage() {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || "https://mtdapi.antetechnologies.com";
  const accountId = process.env.ACCOUNT_ID || "1374";
  if (!apiUrl || !accountId) return null;

  try {
    const baseUrl = stripTrailingSlash(apiUrl);
    const landingPages = await getJson(
      `${baseUrl}/public/landing-pages/account/${encodeURIComponent(accountId)}`,
    );
    const landingPage = Array.isArray(landingPages) ? landingPages[0] : null;
    if (!landingPage) {
      return { headText: "", headParagraph: "", partners: [] };
    }

    const pageBrands = await getJson(
      `${baseUrl}/public/page-brands/landing-page/${encodeURIComponent(landingPage.id)}`,
    );

    const partners = (Array.isArray(pageBrands) ? pageBrands : [])
      .map((pageBrand) => {
        const brand = pageBrand.brand || {};
        const rawLogo =
          brand.lightLogoUrl ||
          brand.darkLogoUrl ||
          brand.lightLogo ||
          brand.darkLogo ||
          "";
        return {
          id: brand.id || pageBrand.id,
          name: brand.name || "",
          logo: resolveLogoUrl(rawLogo, baseUrl),
          bonusText: pageBrand.isBonusTextOverridden
            ? pageBrand.overrideBonusText || ""
            : brand.bonusText || "",
          partnerUrl: pageBrand.overrideLink || brand.link || "#",
          isMobile: Boolean(pageBrand.isMobile),
          order: Number(pageBrand.order ?? 0),
        };
      })
      .sort((a, b) => a.order - b.order);

    return {
      headText: (landingPage.headText || "").trim(),
      headParagraph: (landingPage.headParagraph || "").trim(),
      partners,
    };
  } catch (err) {
    console.error("Unable to load MTD landing-page brands", err);
    return null;
  }
}

function firstParam(val) {
  if (Array.isArray(val)) return typeof val[0] === "string" ? val[0] : "";
  return typeof val === "string" ? val : "";
}

function serveStaticFallback(req, res) {
  const rawPath = firstParam(req.query.path) || "/";
  const cleanPath = rawPath.replace(/^\/+/, "").replace(/\.\./g, "");
  const candidates = [];

  if (!cleanPath || cleanPath === "/") {
    candidates.push(path.join(process.cwd(), "index.html"));
  } else {
    candidates.push(path.join(process.cwd(), `${cleanPath}.html`));
    candidates.push(path.join(process.cwd(), cleanPath, "index.html"));
    candidates.push(path.join(process.cwd(), cleanPath));
    candidates.push(path.join(process.cwd(), "index.html"));
  }

  for (const filePath of candidates) {
    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Cache-Control", "private, no-store");
      return res.status(200).send(fs.readFileSync(filePath, "utf8"));
    }
  }

  return res.status(404).send("Not found");
}

function renderGclidHtml({ partners, headText, headParagraph, gclid }) {
  const cardsHtml = partners
    .map((partner, position) => {
      const score = Math.max(8, 9.9 - position * 0.1);
      const starPct = ((score / 2 / 5) * 100).toFixed(2);
      const href = escapeHtml(buildPartnerHref(partner.partnerUrl, gclid));
      const logoHtml = partner.logo
        ? `<img src="${escapeHtml(partner.logo)}" alt="Logo ${escapeHtml(partner.name)}" loading="eager">`
        : `<span class="fallback-name">${escapeHtml(partner.name)}</span>`;
      const bonusHtml = partner.bonusText
        ? `<span class="bonus-wrap">
            <span class="bonus-kicker">Oferta em destaque</span>
            <span class="bonus-text">${escapeHtml(partner.bonusText)}</span>
          </span>`
        : "";

      return `<a class="card" href="${href}" target="_blank" rel="noopener noreferrer sponsored">
        <span class="left-col">
          <span class="logo-box">${logoHtml}</span>
          <span class="rating-row">
            <span class="stars" aria-label="${score.toFixed(1)} de 10">
              <span class="stars-bg" aria-hidden="true">★★★★★</span>
              <span class="stars-fg" style="width:${starPct}%" aria-hidden="true">★★★★★</span>
            </span>
            <span class="score">${score.toFixed(1)}</span>
          </span>
        </span>
        <span class="right-col">
          ${bonusHtml}
          <span class="cta">Jogar em ${escapeHtml(partner.name)}</span>
        </span>
      </a>`;
    })
    .join("\n");

  const safeGclid = JSON.stringify(String(gclid || ""));

  return `<!DOCTYPE html>
<html lang="pt-PT">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Melhores Casinos Online 2026</title>
  <meta name="robots" content="noindex, nofollow">
  <style>
    *,*::before,*::after{box-sizing:border-box}
    html,body{margin:0;padding:0;min-height:100%;background:#070310;color:#fff;font-family:ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased}
    .hero{position:relative;isolation:isolate;overflow:hidden;border-bottom:1px solid rgba(255,255,255,.06)}
    .hero-bg{position:absolute;inset:0;z-index:-1;background:radial-gradient(circle at 50% -20%,rgba(106,25,180,.35),transparent 58%),linear-gradient(180deg,#10051d 0%,#090311 100%)}
    .hero-inner{max-width:64rem;margin:0 auto;padding:1.75rem 1rem 1.5rem;text-align:center}
    h1{margin:0 auto;max-width:48rem;font-size:1.6rem;font-weight:900;text-transform:uppercase;line-height:1.1;color:#fff}
    h1 .accent{color:#ffd400}
    .sub{margin:.5rem auto 0;max-width:36rem;font-size:.75rem;font-weight:600;color:#ffe9a8;text-shadow:0 0 8px rgba(255,212,0,.6)}
    .badges{margin:1.25rem auto 0;padding:0;list-style:none;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.5rem;max-width:24rem;font-size:.55rem;font-weight:900;text-transform:uppercase;letter-spacing:.08em;line-height:1.2}
    .badge{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.25rem;border-radius:.75rem;border:1px solid transparent;background:rgba(255,255,255,.03);padding:.5rem .375rem}
    .badge-icon{font-size:.75rem}
    .badge-emerald{border-color:rgba(52,211,153,.3);color:#6ee7b7}
    .badge-fuchsia{border-color:rgba(232,121,249,.3);color:#f0abfc}
    .badge-red{border-color:rgba(248,113,113,.3);color:#fca5a5}
    .list-section{position:relative;max-width:64rem;margin:0 auto;padding:1.75rem 1rem}
    .glow{pointer-events:none;position:absolute;left:25%;right:25%;top:0;height:10rem;background:rgba(162,28,175,.08);filter:blur(48px)}
    .grid{position:relative;display:grid;gap:1.25rem}
    .card{display:grid;grid-template-columns:7.5rem 1fr;align-items:center;gap:.75rem 1rem;border-radius:1.75rem;border:1px solid #3b3155;padding:1.25rem;color:#fff;text-decoration:none;box-shadow:inset 0 1px 0 rgba(255,255,255,.04);transition:transform .16s ease,border-color .16s ease}
    .card:hover{transform:translateY(-2px);border-color:rgba(34,211,238,.5)}
    .left-col{display:flex;min-width:0;flex-direction:column;align-items:flex-start;justify-content:center}
    .logo-box{display:flex;height:5rem;width:100%;align-items:center;justify-content:flex-start}
    .logo-box img{max-height:5rem;width:auto;max-width:100%;object-fit:contain}
    .fallback-name{font-size:1.25rem;font-weight:900;color:#fff}
    .rating-row{margin-top:.5rem;display:flex;align-items:center;gap:.5rem}
    .stars{position:relative;display:inline-block;font-size:1rem;line-height:1;letter-spacing:.05em}
    .stars-bg{color:rgba(255,255,255,.2)}
    .stars-fg{position:absolute;inset:0 auto 0 0;overflow:hidden;white-space:nowrap;color:#ffd400}
    .score{font-size:.875rem;font-weight:800;color:#fff}
    .right-col{min-width:0}
    .bonus-wrap{display:block}
    .bonus-kicker{display:block;font-size:.65rem;font-weight:900;text-transform:uppercase;letter-spacing:.2em;color:#67e8f9}
    .bonus-text{margin-top:.25rem;display:block;font-size:1rem;font-weight:900;line-height:1.35;color:#d4af37}
    .cta{margin-top:1rem;display:block;border-radius:1rem;background:linear-gradient(100deg,#26dced 0%,#6f8cff 52%,#b51df0 100%);padding:.875rem 1rem;text-align:center;font-size:.75rem;font-weight:900;text-transform:uppercase;letter-spacing:.16em;color:#fff;box-shadow:0 8px 30px rgba(89,80,255,.25);transition:filter .16s ease}
    .card:hover .cta{filter:brightness(1.1)}
    @media(min-width:640px){
      .hero-inner{padding:2.5rem 1rem 2rem}
      h1{font-size:1.875rem}
      .sub{font-size:.875rem}
      .badges{display:flex;max-width:none;justify-content:center;font-size:.65rem}
      .badge{flex-direction:row;gap:.375rem;border-radius:9999px;padding:.375rem .875rem}
      .badge-icon{font-size:inherit}
      .list-section{padding:2.25rem 1rem}
      .card{grid-template-columns:13rem 1fr;gap:0 2rem;padding:1.75rem}
      .logo-box{height:6rem}
      .logo-box img{max-height:6rem}
      .bonus-text{font-size:1.25rem}
      .cta{font-size:.875rem}
    }
    @media(min-width:768px){
      h1{font-size:2.25rem}
    }
  </style>
</head>
<body>
  <main id="conteudo">
    <section class="hero">
      <div class="hero-bg"></div>
      <div class="hero-inner">
        <h1>${formatHeadText(headText || DEFAULT_HEAD_TEXT)}</h1>
        <p class="sub">${escapeHtml(headParagraph || DEFAULT_HEAD_PARAGRAPH)}</p>
        <ul class="badges">
          <li class="badge badge-emerald"><span class="badge-icon">✓</span>Ofertas verificadas</li>
          <li class="badge badge-fuchsia"><span class="badge-icon">€</span>Bónus exclusivos</li>
          <li class="badge badge-red"><span class="badge-icon">18+</span>Jogo responsável</li>
        </ul>
      </div>
    </section>
    <section class="list-section">
      <div class="glow"></div>
      <div class="grid">
        ${cardsHtml}
      </div>
    </section>
  </main>
  <script>
    (function(){
      var g = ${safeGclid};
      if (g) {
        document.body.setAttribute("data-gclid", g);
        document.cookie = "pbf_gclid=" + encodeURIComponent(g) + ";path=/;SameSite=Lax;Secure";
      }
    })();
  </script>
</body>
</html>`;
}

module.exports = async function handler(req, res) {
  const gclid = firstParam(req.query.gclid).trim();

  if (gclid.length < MIN_GCLID_LENGTH) {
    return res.status(404).send("Not found");
  }

  const landingPage = await getLandingPage();
  if (!landingPage || landingPage.partners.length === 0) {
    return serveStaticFallback(req, res);
  }

  const html = renderGclidHtml({
    partners: landingPage.partners,
    headText: landingPage.headText,
    headParagraph: landingPage.headParagraph,
    gclid,
  });

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  return res.status(200).send(html);
};

module.exports.renderGclidHtml = renderGclidHtml;
