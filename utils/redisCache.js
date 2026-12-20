const { redisClient } = require("./redisClient.js");

async function getCache(key) {
      try {
        const cached = await redisClient.get(key);
        return cached ? JSON.parse(cached) : null;
      } catch (err) {
          console.error("Redis GET failed", err.message);
          return null;
      }
}

async function setCache(key, data, ttl = 60) {
    try {
      await redisClient.set(key, JSON.stringify(data), { EX: ttl });
    } catch (err) {
      console.error("Redis SET failed:", err.message);
    }
}

module.exports = { getCache, setCache };