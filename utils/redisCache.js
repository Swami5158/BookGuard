const { redisClient, safeDel } = require("./redisClient.js");

async function getCache(key) {
      try {
        if (!redisClient.isOpen) return null;
        const cached = await redisClient.get(key);
        return cached ? JSON.parse(cached) : null;
      } catch (err) {
          console.error("Redis GET failed", err.message);
          return null;
      }
}

async function setCache(key, data, ttl = 60) {
    try {
      if (!redisClient.isOpen) return;
      await redisClient.set(key, JSON.stringify(data), { EX: ttl });
    } catch (err) {
      console.error("Redis SET failed:", err.message);
    }
}

async function invalidateByPattern(pattern) {
  try {
    if (!redisClient.isOpen) return;
    const keys = [];
    for await (const key of redisClient.scanIterator({ MATCH: pattern, COUNT: 100 })) {
      keys.push(key);
    }
    if (keys.length) {
      await safeDel(keys);
    }
  } catch (err) {
    console.error("Redis pattern invalidation failed:", err.message);
  }
}

module.exports = { getCache, setCache, invalidateByPattern };