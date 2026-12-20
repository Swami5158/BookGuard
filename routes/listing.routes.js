  const express = require("express");
  const router = express.Router();
  const wrapAsync = require("../utils/wrapAsync.js");
  const { isLoggedIn } = require("../middleware/auth.js");
  const { isOwner } = require("../middleware/ownership.js");
  const { validateListing , validateBooking } = require("../middleware/validation.js");
  const listingController = require("../controllers/listings.controller.js");
const bookingController = require("../controllers/bookings.controller.js");

  const multer = require("multer");
  const { storage } = require("../cloudConfig.js");
  const upload = multer({ storage });

  router
    .route("/")
    .get(wrapAsync(listingController.index))
    .post(
      isLoggedIn,
      upload.single("listing[image]"),
      validateListing,
      wrapAsync(listingController.createListing),
    );

  // New Route
  router.get("/new", isLoggedIn, listingController.renderNewForm);

  router
    .route("/:id")
    .get(wrapAsync(listingController.showListing))
    .put(
      isLoggedIn,
      isOwner,
      upload.single("listing[image]"),
      validateListing,
      wrapAsync(listingController.updateListing),
    )
    .delete(isLoggedIn, isOwner, wrapAsync(listingController.destroyListing));

  // edit route
  router.get(
    "/:id/edit",
    isLoggedIn,
    isOwner,
    wrapAsync(listingController.renderEditForm),
);
  
// booking listing
router
  .route("/:id/book")
  .get(isLoggedIn, wrapAsync(bookingController.renderBookingForm))
  .post(
    isLoggedIn,
    validateBooking,
    wrapAsync(bookingController.confirmBooking),
);

  module.exports = router;
