const { createClient } = require("redis");

// creates redis client that node can use to communicate with redis
const redisClient = createClient({
  url: process.env.REDIS_URL,
  socket: {
    reconnectStrategy: (retries) => Math.min(retries * 50, 1000),
  },
});

// throws error if connection is failed
redisClient.on("error", (error) => {
  console.error("Redis Client Error : ", error);
});

// connects with redis with help of client , if already not connected
async function connectRedis() {
  if (!redisClient.isOpen) {
    await redisClient.connect();
    console.log("Redis connected");
  }
}

// handles deletion of keys in redis and also handles the error
async function safeDel(keys) {
  try {
    if (keys.length) await redisClient.del(keys);
  } catch (err) {
    console.error("Redis DEL failed:", err.message);
  }
}

module.exports = { redisClient, connectRedis, safeDel };
