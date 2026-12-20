const express = require("express");
const router = express.Router({ mergeParams: true }); // used to get access to the parent router(here its app.js)
const wrapAsync = require("../utils/wrapAsync.js");
const { isLoggedIn } = require("../middleware/auth.js");
const { isReviewAuthor } = require("../middleware/ownership.js");
const { validateReview } = require("../middleware/validation.js");
const reviewController = require("../controllers/reviews.controller.js");

// Review Route
router.post(
  "/",
  isLoggedIn,
  validateReview,
  wrapAsync(reviewController.createReview),
);

// Delete review
router.delete(
  "/:reviewId",
  isLoggedIn,
  isReviewAuthor,
  wrapAsync(reviewController.destroyReview),
);

module.exports = router;
