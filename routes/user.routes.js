const express = require("express");
const router = express.Router();
const wrapAsync = require("../utils/wrapAsync.js");
const passport = require("passport");
const { saveRedirectUrl } = require("../middleware/auth.js");
const userController = require("../controllers/users.controllers.js");

const noopLimiter = (req, res, next) => next();

module.exports = function createUserRouter({
  limiterLogin = noopLimiter,
  limiterSignup = noopLimiter,
} = {}) {
  router
    .route("/signup")
    .get(userController.renderSignupForm)
    .post(limiterSignup, wrapAsync(userController.signup));

  router
    .route("/login")
    .get(userController.renderLoginForm)
    .post(
      limiterLogin,
      saveRedirectUrl,
      passport.authenticate("local", {
        failureRedirect: "/login",
        failureFlash: true,
      }),
      wrapAsync(userController.login),
    );

  router.get("/logout", userController.logout);

  return router;
};
