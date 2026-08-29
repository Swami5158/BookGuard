const { createClient } = require("redis");

const redisClient = createClient({
  url: process.env.REDIS_URL,
  socket: {
    reconnectStrategy: (retries) => Math.min(retries * 50, 1000),
  },
});

redisClient.on("error", (error) => {
  console.error("Redis Client Error : ", error);
});

async function connectRedis() {
  if (!redisClient.isOpen) {
    await redisClient.connect();
    console.log("Redis connected");
  }
}

async function safeDel(keys) {
  try {
    if (keys.length) await redisClient.del(keys);
  } catch (err) {
    console.error("Redis DEL failed:", err.message);
  }
}

module.exports = { redisClient, connectRedis, safeDel };
