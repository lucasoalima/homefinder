/**
 * FIXTURES SINTÉTICAS — reproduzem a estrutura __NEXT_DATA__ esperada do Daft (cards com
 * seoFriendlyPath, price, numBedrooms, seller, media, point, prs.subUnits). Não são dados reais.
 * A validação contra o site real é feita por `npm run probe daft` na máquina do usuário.
 */
export function daftCard(id: number, over: Record<string, unknown> = {}) {
  return {
    listing: {
      id,
      title: `${id} Test Road, Dun Laoghaire, Co. Dublin`,
      seoFriendlyPath: `/for-rent/${id}-test-road-dun-laoghaire-co-dublin/${id}`,
      price: "€1,950 per month",
      numBedrooms: "1 Bed",
      numBathrooms: "1 Bath",
      propertyType: "Apartment",
      publishDate: 1762000000000,
      seller: { name: "Test Lettings", branch: "Test Lettings Dún Laoghaire", phone: "01 000 0000" },
      media: { images: [{ size720x480: `https://media.example/${id}/a.jpg` }, { size720x480: `https://media.example/${id}/b.jpg` }] },
      point: { type: "Point", coordinates: [-6.135, 53.29] },
      ...over,
    },
  };
}

/**
 * `total` = paging.totalResults, que no Daft real é o TOTAL da busca (ex.: 39 com 20 por página — ver
 * tests/fixtures/daft-snapshots-2026-11-14), não o número de cards da página. Omitido = total desconhecido.
 */
export function daftSearchHtml(cards: unknown[], total?: number) {
  const data = { props: { pageProps: { listings: cards, ...(total !== undefined ? { paging: { totalResults: total, pageSize: 20 } } : {}) } } };
  return `<html><head><title>Property to Rent</title></head><body><div id="__next"></div><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script></body></html>`;
}

export function daftDetailHtml(id: number, description: string, features: string[] = []) {
  const data = { props: { pageProps: { listing: { id, description, features, media: { images: [] } } } } };
  return `<html><head><meta property="og:description" content="fallback"></head><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script></body></html>`;
}

export const PRS_CARD = daftCard(9000, {
  title: "Harbour Studios, Eblana Avenue, Dun Laoghaire, Co. Dublin",
  price: "From €1,995 per month",
  prs: {
    subUnits: [
      { id: 1, price: "€1,995 per month", numBedrooms: "Studio", propertyType: "Studio", seoFriendlyPath: "/for-rent/harbour-studios-studio/9001" },
      { id: 2, price: "€2,450 per month", numBedrooms: "1 Bed", numBathrooms: "1 Bath", propertyType: "Apartment" },
    ],
  },
});
