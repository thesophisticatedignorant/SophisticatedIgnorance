// Shareable per-colour product links: /shop/<product>/<colour>, e.g. /shop/the-statesman/dark-sea-blue.
// seo_pages.mjs writes a page for each so a shared link previews with that colour's photo.

export const colourSlug = (colour) => colour.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

export const colourFromSlug = (colours, slug) =>
    (slug && colours && colours.find(c => colourSlug(c) === slug.toLowerCase())) || undefined

// Colours picked during this visit, so the address keeps a product's colour when the shop
// rewrites it while scrolling back to that product.
export const chosenColours = new Map()

export const productPath = (id) =>
    chosenColours.has(id) ? `/shop/${id}/${colourSlug(chosenColours.get(id))}` : `/shop/${id}`
