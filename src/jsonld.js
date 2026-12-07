// Translation and localization of JSON-LD (schema.org) blocks.
//
// For each <script type="application/ld+json"> of a translated page:
// - readable texts (descriptions, FAQ answers, page names...) go through the
//   same translator and cache as the rest of the page;
// - internal URLs (url, item, @id) are prefixed with the language, so the
//   schema of /fr/about.html describes /fr/about.html, like its canonical;
// - inLanguage equal to the source language becomes the target locale.
// Names of the business, its brands and its services stay in the original
// language: only page-like nodes get their name translated.
// Site-wide entities (@id on the home page with a fragment, e.g. "/#business",
// "/#website") keep their @id so every language points to the same entity.

const TEXT_KEYS = ['description', 'text', 'slogan', 'serviceType', 'caption', 'headline', 'alternativeHeadline', 'abstract', 'knowsAbout'];
const URL_KEYS = ['url', 'item', '@id'];
const PAGE_LEVEL_FRAGMENTS = ['webpage', 'breadcrumb'];
const NAMED_PAGE_TYPES = [
    'WebPage', 'AboutPage', 'ContactPage', 'CollectionPage', 'FAQPage', 'ItemPage',
    'CheckoutPage', 'ProfilePage', 'SearchResultsPage', 'QAPage', 'MedicalWebPage', 'RealEstateListing',
    'ListItem', 'Question', 'Article', 'BlogPosting', 'NewsArticle', 'ImageObject'
];

function typesOf(node) {
    const t = node['@type'];
    return Array.isArray(t) ? t : (t ? [t] : []);
}

// Splits an internal URL into { origin, path, fragment }; null when external.
function splitInternal(value, baseUrl) {
    if (typeof value !== 'string') return null;
    let origin;
    let rest;
    if (baseUrl && (value === baseUrl || value.startsWith(baseUrl + '/') || value.startsWith(baseUrl + '#'))) {
        origin = baseUrl;
        rest = value.slice(baseUrl.length) || '/';
    } else if (value.startsWith('/') && !value.startsWith('//')) {
        origin = '';
        rest = value;
    } else {
        return null;
    }
    if (rest.startsWith('#')) rest = '/' + rest;
    const hashIndex = rest.indexOf('#');
    return {
        origin,
        rest,
        path: hashIndex >= 0 ? rest.slice(0, hashIndex) : rest,
        fragment: hashIndex >= 0 ? rest.slice(hashIndex + 1) : ''
    };
}

// A site-wide entity (e.g. https://site.com/#business) is the same thing in
// every language: its @id and its own url stay untouched.
function isSiteWideId(value, baseUrl) {
    const u = splitInternal(value, baseUrl);
    return !!u && u.path === '/' && !!u.fragment && !PAGE_LEVEL_FRAGMENTS.includes(u.fragment);
}

function localizeUrl(value, key, { targetLang, baseUrl }) {
    const u = splitInternal(value, baseUrl);
    if (!u) return value; // external URL, or anything else
    if (u.path === `/${targetLang}` || u.path.startsWith(`/${targetLang}/`)) return value; // already localized
    if (key === '@id' && isSiteWideId(value, baseUrl)) return value;
    return `${u.origin}/${targetLang}${u.rest}`;
}

// Walks a parsed JSON-LD value, localizes URLs and inLanguage in place, and
// returns the translatable string slots as { holder, key, text }.
export function collectJsonLd(value, ctx, slots = [], parent = null) {
    if (Array.isArray(value)) {
        value.forEach(item => collectJsonLd(item, ctx, slots, parent));
        return slots;
    }
    if (!value || typeof value !== 'object') return slots;

    const isNamedPage = typesOf(value).some(t => NAMED_PAGE_TYPES.includes(t));
    const isSiteWide = isSiteWideId(value['@id'], ctx.baseUrl);

    for (const key of Object.keys(value)) {
        const v = value[key];

        if (URL_KEYS.includes(key) && typeof v === 'string') {
            if (!isSiteWide) value[key] = localizeUrl(v, key, ctx);
            continue;
        }
        if (key === 'inLanguage' && typeof v === 'string' && ctx.sourceCodes.includes(v.toLowerCase())) {
            value[key] = ctx.targetLocale;
            continue;
        }
        if (TEXT_KEYS.includes(key) || (key === 'name' && isNamedPage)) {
            if (typeof v === 'string' && v.trim().length > 1) {
                slots.push({ holder: value, key, text: v });
            } else if (Array.isArray(v)) {
                v.forEach((item, i) => {
                    if (typeof item === 'string' && item.trim().length > 1) slots.push({ holder: v, key: i, text: item });
                });
            }
            continue;
        }
        if (v && typeof v === 'object') collectJsonLd(v, ctx, slots, value);
    }
    return slots;
}

// Finds the JSON-LD scripts of a cheerio document. Returns blocks that parsed,
// each with its translatable slots; blocks that do not parse are left as is.
export function extractJsonLdBlocks($, ctx) {
    const blocks = [];
    $('script[type="application/ld+json"]').each((i, el) => {
        const raw = $(el).html();
        if (!raw || !raw.trim()) return;
        let data;
        try {
            data = JSON.parse(raw);
        } catch (e) {
            console.warn(`   ⚠️  JSON-LD block ${i + 1} is not valid JSON, left untranslated`);
            return;
        }
        const slots = collectJsonLd(data, ctx);
        blocks.push({ el, data, slots });
    });
    return blocks;
}

export function writeJsonLdBlocks($, blocks) {
    blocks.forEach(({ el, data }) => {
        // Escape "</" so a translated string can never close the script tag
        const json = JSON.stringify(data).replace(/<\//g, '<\\/');
        $(el).text(json);
    });
}
