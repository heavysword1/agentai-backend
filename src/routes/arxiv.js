const express = require('express');
const axios = require('axios');
const NodeCache = require('node-cache');
const router = express.Router();

const cache = new NodeCache({ stdTTL: 1800 });

const VALID_CATEGORIES = ['cs.AI', 'cs.LG', 'cs.CL', 'cs.CV', 'cs.RO', 'stat.ML'];

function parseEntries(xml) {
  const entries = [];
  const entryRegex = /<entry>([\s\S]*?)<\/entry>/g;
  let match;
  while ((match = entryRegex.exec(xml)) !== null) {
    const block = match[1];

    const idMatch = block.match(/<id>([\s\S]*?)<\/id>/);
    const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/);
    const summaryMatch = block.match(/<summary>([\s\S]*?)<\/summary>/);
    const publishedMatch = block.match(/<published>([\s\S]*?)<\/published>/);

    const authorMatches = [...block.matchAll(/<author>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/g)];
    const authors = authorMatches.slice(0, 3).map(m => m[1].trim());

    const rawId = (idMatch ? idMatch[1].trim() : '');
    const arxivId = rawId.replace('http://arxiv.org/abs/', '').replace('https://arxiv.org/abs/', '').trim();

    let summary = (summaryMatch ? summaryMatch[1].trim() : '');
    summary = summary.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (summary.length > 300) summary = summary.substring(0, 297) + '...';

    entries.push({
      id: rawId,
      arxiv_id: arxivId,
      title: (titleMatch ? titleMatch[1].trim().replace(/\s+/g, ' ') : ''),
      summary,
      published: (publishedMatch ? publishedMatch[1].trim() : ''),
      authors,
      url: `https://arxiv.org/abs/${arxivId}`
    });
  }
  return entries;
}

/**
 * GET /x402/ai/arxiv?arxiv_id=2301.07041
 * Fetch full metadata for a single arXiv paper by ID (extended mode)
 */
router.get('/paper', async (req, res) => {
  try {
    const arxiv_id = req.query.arxiv_id;
    if (!arxiv_id || !/^\d{4}\.\d{4,5}(v\d+)?$/.test(arxiv_id.trim())) {
      return res.status(400).json({ error: 'Valid arxiv_id required (e.g. 2301.07041)' });
    }

    const cacheKey = `arxiv:paper:${arxiv_id}`;
    const cached = cache.get(cacheKey);
    if (cached) return res.json(cached);

    const { data } = await axios.get('https://export.arxiv.org/api/query', {
      params: { id_list: arxiv_id, max_results: 1 },
      timeout: 12000
    });

    const entries = parseEntries(data);
    if (!entries.length) return res.status(404).json({ error: 'arXiv paper not found' });

    const p = entries[0];

    // Extract full author list (not capped at 3) and categories
    const authorFull = [...data.matchAll(/<name>([\s\S]*?)<\/name>/g)].map(m => m[1].trim());
    const categories = [...data.matchAll(/term="([^"]+)"/g)].map(m => m[1]).filter(c => c.includes('.'));
    const doiMatch = data.match(/<arxiv:doi[^>]*>([\s\S]*?)<\/arxiv:doi>/);
    const journalMatch = data.match(/<arxiv:journal_ref[^>]*>([\s\S]*?)<\/arxiv:journal_ref>/);

    // Full untruncated summary
    const fullSummary = (data.match(/<summary>([\s\S]*?)<\/summary>/) || [])[1]
      ?.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() || p.summary;

    const result = {
      success: true,
      arxiv_id,
      title: p.title,
      abstract: fullSummary,
      published: p.published,
      authors: authorFull,
      categories,
      doi: doiMatch ? doiMatch[1].trim() : null,
      journal_ref: journalMatch ? journalMatch[1].trim() : null,
      url: p.url,
      pdf_url: `https://arxiv.org/pdf/${arxiv_id}`,
      source: 'arXiv.org'
    };
    cache.set(cacheKey, result);
    return res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/', async (req, res) => {
  try {
    const q = req.query.q || 'large language model';
    const category = VALID_CATEGORIES.includes(req.query.category) ? req.query.category : 'cs.LG';
    const limit = Math.min(parseInt(req.query.limit) || 10, 20);

    const cacheKey = `arxiv:${category}:${q}:${limit}`;
    const cached = cache.get(cacheKey);
    if (cached) return res.json(cached);

    const searchQuery = q ? `cat:${category}+AND+all:${encodeURIComponent(q)}` : `cat:${category}`;

    const { data } = await axios.get('https://export.arxiv.org/api/query', {
      params: {
        search_query: searchQuery,
        start: 0,
        max_results: limit,
        sortBy: 'submittedDate',
        sortOrder: 'descending'
      },
      timeout: 15000
    });

    const papers = parseEntries(data);
    const result = {
      success: true,
      query: q,
      category,
      count: papers.length,
      papers,
      source: 'arXiv.org'
    };
    cache.set(cacheKey, result);
    return res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
