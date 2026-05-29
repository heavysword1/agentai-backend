const express = require('express');
const axios = require('axios');
const NodeCache = require('node-cache');
const router = express.Router();

const trendingCache = new NodeCache({ stdTTL: 1800 });
const searchCache = new NodeCache({ stdTTL: 3600 });

function yesterday() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return d.toISOString().split('T')[0];
}

function mapPaper(item) {
  // Trending response: { paper: { id, title, upvotes, authors }, publishedAt }
  // Search response: { id, title, upvotes, authors, publishedAt }
  const p = item.paper || item;
  const id = p.id || p.arxiv_id || '';
  const authors = (p.authors || []).slice(0, 3).map(a => a.name || a);
  return {
    id,
    title: p.title || '',
    arxiv_id: id,
    upvotes: p.upvotes || 0,
    published_at: item.publishedAt || p.publishedAt || p.submittedOnDailyAt || null,
    authors,
    url: `https://huggingface.co/papers/${id}`
  };
}

router.get('/', async (req, res) => {
  try {
    const type = req.query.type || 'trending';
    const q = req.query.q || '';
    const limit = Math.min(parseInt(req.query.limit) || 10, 25);
    const date = req.query.date || yesterday();

    if (type === 'search' || q) {
      const cacheKey = `search:${q}:${limit}`;
      const cached = searchCache.get(cacheKey);
      if (cached) return res.json(cached);

      const { data } = await axios.get('https://huggingface.co/api/papers', {
        params: { search: q, limit },
        timeout: 15000
      });

      const papers = (Array.isArray(data) ? data : []).map(mapPaper);
      const result = {
        success: true,
        type: 'search',
        date_or_query: q,
        count: papers.length,
        papers,
        source: 'HuggingFace Papers'
      };
      searchCache.set(cacheKey, result);
      return res.json(result);
    } else {
      const cacheKey = `trending:${date}`;
      const cached = trendingCache.get(cacheKey);
      if (cached) return res.json(cached);

      const { data } = await axios.get('https://huggingface.co/api/daily_papers', {
        params: { date },
        timeout: 15000
      });

      const raw = Array.isArray(data) ? data : [];
      const papers = raw.slice(0, limit).map(mapPaper);
      const result = {
        success: true,
        type: 'trending',
        date_or_query: date,
        count: papers.length,
        papers,
        source: 'HuggingFace Papers'
      };
      trendingCache.set(cacheKey, result);
      return res.json(result);
    }
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
