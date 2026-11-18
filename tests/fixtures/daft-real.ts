/**
 * HTML RECONSTRUÍDO a partir das páginas reais do Daft lidas em 14/11/2026
 * (busca de Dún Laoghaire e o anúncio 6719769). Textos, URLs, IDs e formato das imagens
 * (JSON em base64 no caminho de media.daft.ie) seguem o que foi observado; a marcação exata
 * de tags é aproximada. A prova final é `npm run validate:daft` contra o site.
 */
const media = (key: string, fit: "cover" | "inside", w?: number, h?: number) =>
  "https://media.daft.ie/" +
  Buffer.from(JSON.stringify({ bucket: "mediamaster-s3eu", edits: { resize: { fit, ...(w ? { width: w } : {}), ...(h ? { height: h } : {}) } }, outputFormat: "jpeg", key })).toString("base64") +
  "?signature=abc123";

export const PHOTO_A = media("d/5/a.JPEG", "cover", 360, 240);
export const PHOTO_A_BIG = media("d/5/a.JPEG", "cover", 1440, 960);
export const PHOTO_B = media("4/e/b.JPEG", "cover", 360, 240);
export const AGENT_LOGO = media("9/b/logo.png", "inside", undefined, 80);

export const SEARCH_HTML = `<!doctype html><html><head><title>Property to Rent in Dun Laoghaire, Dublin | Daft.ie</title></head><body>
<h1>39 Properties to Rent in Dun Laoghaire, Dublin</h1>
<ul data-testid="results">
<li>
  <a href="/for-rent/occu-hayfield-churchview-road-killiney-co-dublin/5899684">
    <img alt="Logo" src="${AGENT_LOGO}"><div>Occu Leasing Team</div><img alt="Negotiator Image" src="${AGENT_LOGO}">
    <div><img src="${PHOTO_B}" alt="Occu Hayfield"></div>
    <p>Occu Hayfield, Churchview Road, Killiney, Co. Dublin</p>
    <div><p>Occu Hayfield, Churchview Road, Killiney, Co. Dublin</p><p>Better Renting. That's different.</p></div>
    <span>ber_A1_large</span>
  </a>
  <a href="/for-rent/1-bed-apartment-occu-hayfield-churchview-road-killiney-co-dublin/5899685"><div>Rent</div><div><span>€2,150 per month</span></div><div><span>1 Bed</span><span>1 Bath</span><span>Apartment</span></div></a>
  <a href="/for-rent/2-bedroom-apartment-occu-hayfield-churchview-road-killiney-co-dublin/5900743"><div>Rent</div><div><span>€2,750 per month</span></div><div><span>2 Bed</span><span>2 Bath</span><span>Apartment</span></div></a>
  <div>1 more Property Type in this Development</div>
</li>
<li>
  <a href="/for-rent/13-glandore-court-glandore-park-monkstown-co-dublin/6719769">
    <div><img src="${PHOTO_A}" alt="13 Glandore Court"></div>
    <p>13 Glandore Court, Glandore Park, Monkstown, Co. Dublin</p>
    <div>Daniel Maher at Daft.ie</div>
    <p>13 Glandore Court, Glandore Park, Monkstown, Co. Dublin</p>
    <div><span>€2,000 per month</span></div><div><span>1 Bed</span><span>1 Bath</span><span>Apartment</span></div>
    <span>B E R exempt</span>
  </a>
</li>
<li>
  <a href="/for-rent/adelaide-street-dun-laoghaire-co-dublin/6686394">
    <p>Adelaide Street, Dun Laoghaire, Co. Dublin</p><div>Adam Tew at Daft.ie</div><p>Adelaide Street, Dun Laoghaire, Co. Dublin</p>
    <div>€1,850 per month</div><div><span>1 Bed</span><span>Studio</span></div>
  </a>
</li>
<li>
  <a href="/for-rent/26-brickfield-drive-honey-park-dun-laoghaire-co-dublin/6677801">
    <img alt="Logo" src="${AGENT_LOGO}"><div>Edwin Dempsey</div><div>Ed Dempsey &amp; Associates</div>
    <p>26 Brickfield Drive, Honey Park, Dun Laoghaire, Co Dublin</p><p>26 Brickfield Drive, Honey Park, Dun Laoghaire, Co Dublin</p>
    <div>€4,950 per month</div><div><span>4 Bed</span><span>3 Bath</span><span>House</span></div>
  </a>
</li>
</ul>
<nav><a href="/property-for-rent/dun-laoghaire-dublin">1</a><a href="/property-for-rent/dun-laoghaire-dublin?page=2">2</a></nav>
<p>1 - 20 of 39 total results</p>
<section><h3>Properties similar</h3></section>
</body></html>`;

export const DETAIL_HTML = `<!doctype html><html><head>
<link rel="canonical" href="https://www.daft.ie/for-rent/13-glandore-court-glandore-park-monkstown-co-dublin/6719769">
<meta property="og:title" content="13 Glandore Court, Glandore Park, Monkstown, Co. Dublin is for rent on Daft.ie">
<meta name="description" content="13 Glandore Court, Glandore Park, Monkstown, Co. Dublin a 1 Bed Apartment is now for rent by Daniel Maher on Daft.ie with an asking price of €2,000 per month">
<meta property="og:image" content="${PHOTO_A_BIG}">
</head><body>
<div><img src="${PHOTO_A_BIG}" alt="13 Glandore Court, Glandore Park, Monkstown, Co. Dublin"><img src="${PHOTO_B}" alt="Property header"><span>+11</span></div>
<h1>13 Glandore Court, Glandore Park, Monkstown, Co. Dublin</h1>
<h2>€2,000 per month</h2>
<div><span>1 Bed</span><span>1 Bath</span><span>Apartment</span></div>
<ul><li>Double Bedroom:1</li><li>Bathroom:1</li><li>Available From:Immediately</li><li>Furnished:Yes</li><li>Lease:No Minimum</li></ul>
<h2>About 13 Glandore Court, Glandore Park, Monkstown, Co. Dublin</h2>
<h3>Description</h3>
<p>Casey Kennedy Estate Agents are delighted to present No. 13 Glandore Court, a well-presented top-floor apartment situated within a private, gated development.</p>
<p>This property also features a private electric garage located beneath the apartment.</p>
<h3>Standard features</h3>
<ul><li>Alarm</li><li>Central Heating</li><li>Dishwasher</li><li>Microwave</li><li>Parking</li><li>Washing Machine</li></ul>
<h2>The local area of 13 Glandore Court</h2>
<a href="https://www.google.com/maps?t=k&amp;q=53.287531,-6.148143">Satellite View</a>
<h2>BER Details</h2>
<h2>Ad performance</h2><ul><li>Date listed11/11/2026</li><li>Views701</li></ul>
<p>Daft ID: 26719769</p>
<img src="${AGENT_LOGO}" alt="Daniel Maher's logo">
<a href="tel:01 288 3688">CALL</a>
</body></html>`;

/** O Daft redireciona anúncio expirado para a busca da área (observado com o 6686394). */
export const DELISTED_HTML = `<html><head><link rel="canonical" href="https://www.daft.ie/property-for-rent/dun-laoghaire-dublin"></head><body><h1>39 Properties to Rent in Dun Laoghaire, Dublin</h1></body></html>`;
