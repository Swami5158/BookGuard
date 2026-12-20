const { createClient } = require("redis");

// creates redis client that node can use to communicate with redis
const redisClient = createClient({
  url: process.env.REDIS_URL,
  socket: {
    reconnectStrategy: (retries) => Math.min(retries * 50, 1000),
  },
});

// throws error if connection is failed
let lastErrorLogTime = 0;
let lastErrorMessage = "";
const LOG_COOLDOWN_MS = 30 * 1000; // Log at most once every 30s for the same error

redisClient.on("error", (error) => {
  const now = Date.now();
  const messageChanged = error.message !== lastErrorMessage;
  const cooldownElapsed = now - lastErrorLogTime >= LOG_COOLDOWN_MS;

  if (messageChanged || cooldownElapsed) {
    lastErrorLogTime = now;
    lastErrorMessage = error.message;
    console.error("Redis Client Error:", error.message);
  }
});


// connects with redis with help of client , if already not connected
async function connectRedis() {
  try {
    if (!redisClient.isOpen) {
    await redisClient.connect();
    console.log("Redis connected");
  }
  }
  catch (error) {
    console.error("Not able to connect Redis client:", error.message);
  }
}

// handles deletion of keys in redis and also handles the error
async function safeDel(keys) {
  try {
    if (!redisClient.isOpen) return;
    if (Array.isArray(keys) && keys.length) await redisClient.del(keys);
  } catch (err) {
    console.error("Redis DEL failed:", err.message);
  }
}

module.exports = { redisClient, connectRedis, safeDel };
