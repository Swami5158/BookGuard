const rateLimit = require("express-rate-limit");
const { RedisStore } = require("rate-limit-redis");
const { redisClient } = require("../utils/redisClient");

const limiterLogin = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  handler: (req, res) => {
    req.flash("error", "Too many requests. Please try again later.");
    res.redirect("/listings");
  },
  store: new RedisStore({
    prefix: "rl:login",
    sendCommand: (...args) => redisClient.sendCommand(args),
  }),
});

const limiterSignup = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  handler: (req, res) => {
    req.flash("error", "Too many requests. Please try again later.");
    res.redirect("/listings");
  },
  store: new RedisStore({
    prefix: "rl:signup",
    sendCommand: (...args) => redisClient.sendCommand(args),
  }),
});

module.exports = { limiterLogin, limiterSignup };
