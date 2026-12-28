(function (root) {
  const { topicLink } = typeof module !== 'undefined' ? require('./logic.js') : root.GPC;
  const types = {
    PS: 'problem solving', DS: 'data sufficiency', CR: 'critical reasoning',
    RC: 'reading comprehension', MSR: 'multi source reasoning',
    TPA: 'two part analysis', GT: 'graphs and tables',
  };
  const categories = {
    DS: 'Data Sufficiency', CR: 'Critical Reasoning', RC: 'Reading Comprehension',
    MSR: 'MSRs', TPA: 'Two-Part Analysis', GT: 'Graphs and Tables',
  };
  const listType = (pathname, heading) => {
    for (const value of [pathname, heading]) {
      const words = ' ' + (value || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ') + ' ';
      for (const [type, name] of Object.entries(types)) {
        if (words.includes(' ' + name + ' ')) return type;
      }
    }
    return null;
  };

  const bands = ['sub505', '505-555', '555-605', '605-655', '655-705', '705-805', '805+'];
  const bandFromTags = (tags) => {
    for (const tag of tags) {
      const label = tag.trim().toLowerCase().replace(/^sub[-\s]+/, 'sub').split(/[\s(]/)[0];
      const index = bands.indexOf(label);
      if (index >= 0) return index + 1;
    }
    return null;
  };

  const counting = 'Counting/Sets/Series/Prob/Stats';
  const rates = 'Rates/Ratio/Percent';
  const algebra = 'Equal/Unequal/ALG';
  const value = 'Value/Order/Factors';
  const rules = [
    [counting, 'Probability and counting', /\b(probability|permutations?|(?<!\brate )combinations?)\b/],
    [counting, 'Overlapping sets', /\b(overlapping sets|venn)\b/],
    [counting, 'Sequences and series', /\b(sequences?|series|arithmetic progressions?|geometric progressions?)\b/],
    [counting, 'Statistics', /\b(statistics|mean|median|mode|standard deviation|variance)\b/],
    [rates, 'Rates and work', /\b(distance and speed|rates & work|rate combinations?|work rates?|work and rate|mixtures?)\b/],
    [rates, 'Ratios and proportions', /\b(ratios?|proportions?)\b/],
    [rates, 'Percent', /\b(percent(?:age)?s?|interest|profits?|discounts?)\b/],
    [algebra, 'Inequalities', /\binequalit/],
    [algebra, 'Equations', /\b(equations?|linear|quadratics?)\b/],
    [algebra, 'Algebra', /\b(algebra|absolute value|coordinate geometry|functions and custom characters)\b/],
    [value, 'Factors and multiples', /\b(factors?|multiples?|lcm|gcd|prime factorization)\b/],
    [value, 'Number properties', /\b(number properties|remainders?|odd|even|exponents?|roots?|arithmetic)\b/],
    [value, 'Order and estimation', /\b(order|estimation|rounding|number line|sorting|min-max|must or could be true)\b/],
    [rates, 'Word problems', /\bword problems?\b/],
  ];
  const quantCategory = (tags) => {
    const text = tags.join(' ').toLowerCase().replace(/\s+/g, ' ');
    for (const [category, subtopic, pattern] of rules) {
      if (pattern.test(text)) return { category, subtopic };
    }
    return { category: '', subtopic: '' };
  };

  const toQuestion = (type, href, tags) => {
    const link = Object.hasOwn(types, type) && topicLink(href);
    const band = bandFromTags(tags);
    const guide = tags.some((tag) => /^guides & resources$/i.test(tag.trim()));
    if (!link || !band || guide) return null;
    const details = type === 'PS' ? quantCategory(tags) : { category: categories[type], subtopic: '' };
    return { ...link, band, ...details };
  };

  // Tags GMAT Club gives to questions from the exam's own makers. "GMAT Prep Now" is a separate company.
  const official = /^(OG \d|Official Guide\b|(Quant|Verbal|Data Insights|DI) (Review|OG)\b|GMAT Prep\b(?! Now)|GMAT Paper Tests$|EA$|Executive Assessment\b)/i;
  const isOfficial = (tag) => official.test(tag.trim());

  // Numbers of the official source filters and of "Not Attempted". They differ from list to list,
  // so they come from the filter data that every list page carries in its scripts.
  const officialFilters = (data) => {
    const sources = new Set();
    let unseen = null;
    for (const [, id, quoted] of data.matchAll(/"tag_id"\s*:\s*"?(\d+)"?\s*,\s*"tag_name"\s*:\s*("(?:[^"\\]|\\.)*")/g)) {
      const name = JSON.parse(quoted);
      if (name === 'Not Attempted') unseen = id;
      else if (name.startsWith('Source: ') && isOfficial(name.slice(8))) sources.add(id);
    }
    return { sources: [...sources], unseen };
  };

  // The same numbers, read from the lists on 24 December 2026. GMAT Club has since stopped listing its sources,
  // on list pages and in its question bank, but still filters by these numbers.
  const knownFilters = {
    unseen: '50000001',
    PS: '218 186 1549 1422 190 1326 2067 1984 1461 1423 1342 1253 1254 1255 1256 1257 1258 1259 1260 1327 2068 1462 1433 1343 1311 1312 1313 1314 1295 1266 2111',
    CR: '1429 204 169 1546 170 1329 2061 1988 1468 1438 1346 1267 1268 1269 1270 1271 1272 1273 1274 1340 1337 1332 1328 512 2077 2014 1469 1434 1347 1275 1276 1277 1278 1279 1280 2112',
    RC: '1443 205 165 1547 164 1331 520 2062 1987 1471 1440 1348 1281 1282 1283 1284 1285 1286 1287 1288 1336 1335 1330 2110 1470 1435 1349 1289 1290 1291 1292 1293 1294 2113',
    DS: '224 178 1548 1424 179 1324 2063 1985 1642 1459 1437 1344 1237 1238 1239 1240 1241 1338 1334 1325 1243 1244 1245 2069 1992 1460 1432 1345 1246 1247 1248 1249 1250 1252 2114',
    GT: '1564 1559 1560 1555 2064 1989 2070 1991 2115',
    TPA: '1575 1577 1578 1583 2071 2118 2012 2065 1986 2117',
    MSR: '1595 1597 1598 1603 2011 2066 1990 2116',
  };

  const api = { listType, bandFromTags, quantCategory, toQuestion, isOfficial, officialFilters, knownFilters };
  if (typeof module !== 'undefined') module.exports = api;
  else root.GPC_TAGS = api;
})(globalThis);
