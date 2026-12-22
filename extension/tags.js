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
    for (const [, id, quoted] of data.matchAll(/"tag_id":"(\d+)","tag_name":("(?:[^"\\]|\\.)*")/g)) {
      const name = JSON.parse(quoted);
      if (name === 'Not Attempted') unseen = id;
      else if (name.startsWith('Source: ') && isOfficial(name.slice(8))) sources.add(id);
    }
    return sources.size && unseen ? { sources: [...sources], unseen } : null;
  };

  const api = { listType, bandFromTags, quantCategory, toQuestion, isOfficial, officialFilters };
  if (typeof module !== 'undefined') module.exports = api;
  else root.GPC_TAGS = api;
})(globalThis);
